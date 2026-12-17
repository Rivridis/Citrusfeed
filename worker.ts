import { createHash } from "node:crypto";
import { TOPIC_CATEGORIES } from "@/config/topics";
import { getSessionFromRequest, hasCookie, SESSION_COOKIE_NAME } from "@/lib/auth/session-core";
import { resolveExternalLemmyUrl } from "@/lib/lemmy/client";
import { handleLemmyApiRequest } from "@/lib/worker/api-router";
import {
  handleCdnCgiImageRequest,
  handleImageRequest,
  isCdnCgiImageRequest,
} from "./.open-next/cloudflare/images.js";
import { runWithCloudflareRequestContext } from "./.open-next/cloudflare/init.js";
import { maybeGetSkewProtectionResponse } from "./.open-next/cloudflare/skew-protection.js";

export {
  DOQueueHandler,
  DOShardedTagCache,
  BucketCachePurge,
} from "./.open-next/worker.js";

interface AssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface WorkerEnv {
  ASSETS?: AssetsBinding;
  [key: string]: unknown;
}

interface WorkerCtx {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?: () => void;
}

interface CachedPageAsset {
  html?: string;
  rsc?: string;
  segmentData?: Record<string, string>;
  meta?: {
    status?: number;
    headers?: Record<string, string | string[]>;
  };
}

const VARY_HEADER =
  "RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Next-Url";

const STATIC_ROUTE_HASHES: Record<string, string> = {
  "/": sha256("/page"),
  "/popular": sha256("/popular/page"),
  "/all": sha256("/all/page"),
  "/explore": sha256("/explore/page"),
  "/about": sha256("/about/page"),
  "/search": sha256("/search/page"),
  "/submit": sha256("/submit/page"),
  "/profile": sha256("/profile/page"),
  "/open": sha256("/open/page"),
  "/_not-found": sha256("/_not-found/page"),
};

const TOPIC_HASH = sha256("/t/[topic]/page");
const COMMUNITY_HASH = sha256("/c/[slug]/page");
const POST_HASH = sha256("/post/[id]/page");
const USER_HASH = sha256("/u/[slug]/page");

const VALID_TOPIC_SLUGS = new Set(TOPIC_CATEGORIES.map((t) => t.slug));

const parsedPageCache = new Map<string, CachedPageAsset>();
const MAX_PAGE_CACHE_ENTRIES = 32;

let cachedBuildId: string | null = null;
let envPopulated = false;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function ensureProcessEnv(env: WorkerEnv): void {
  if (envPopulated) return;
  envPopulated = true;
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string" && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

async function getBuildId(assets: AssetsBinding): Promise<string> {
  if (cachedBuildId) return cachedBuildId;
  const fromEnv = process.env.OPEN_NEXT_BUILD_ID?.trim();
  if (fromEnv) {
    cachedBuildId = fromEnv;
    return fromEnv;
  }
  const res = await assets.fetch("http://assets.local/BUILD_ID", {
    redirect: "manual",
  });
  if (res.ok) {
    const text = (await res.text()).trim();
    if (text) {
      cachedBuildId = text;
      return text;
    }
  }
  return "FALLBACK_BUILD_ID";
}

function resolveCacheDescriptor(pathname: string): {
  sourceHash: string;
  normalizedKey: string;
  shellParam?: string;
  statusCode: number;
} | null {
  const clean =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;

  if (Object.hasOwn(STATIC_ROUTE_HASHES, clean)) {
    return {
      sourceHash: STATIC_ROUTE_HASHES[clean],
      normalizedKey: clean === "/" ? "index" : clean.slice(1),
      statusCode: 200,
    };
  }

  if (clean.startsWith("/t/")) {
    const topic = clean.slice(3);
    if (topic && !topic.includes("/") && VALID_TOPIC_SLUGS.has(topic)) {
      return {
        sourceHash: TOPIC_HASH,
        normalizedKey: `t/${topic}`,
        statusCode: 200,
      };
    }
  }

  if (clean.startsWith("/c/")) {
    const rawSlug = clean.slice(3);
    if (rawSlug && !rawSlug.includes("/")) {
      return {
        sourceHash: COMMUNITY_HASH,
        normalizedKey: "c/__shell__",
        shellParam: sanitizeShellParam(rawSlug),
        statusCode: 200,
      };
    }
  }

  if (clean.startsWith("/post/")) {
    const rawId = clean.slice(6);
    if (rawId && !rawId.includes("/")) {
      return {
        sourceHash: POST_HASH,
        normalizedKey: "post/__shell__",
        shellParam: sanitizeShellParam(rawId),
        statusCode: 200,
      };
    }
  }

  if (clean.startsWith("/u/")) {
    const rawSlug = clean.slice(3);
    if (rawSlug && !rawSlug.includes("/")) {
      return {
        sourceHash: USER_HASH,
        normalizedKey: "u/__shell__",
        shellParam: sanitizeShellParam(rawSlug),
        statusCode: 200,
      };
    }
  }

  return null;
}

function sanitizeShellParam(raw: string): string {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  return decoded.replace(/[^A-Za-z0-9._~@-]/g, "");
}

async function loadCachedPageAsset(
  assets: AssetsBinding,
  sourceHash: string,
  normalizedKey: string
): Promise<CachedPageAsset | null> {
  const memKey = `${sourceHash}:${normalizedKey}`;
  const cached = parsedPageCache.get(memKey);
  if (cached) return cached;

  const buildId = await getBuildId(assets);
  const keySegments = normalizedKey.split("/").map(encodeURIComponent).join("/");
  const assetUrl = `http://assets.local/cdn-cgi/_next_cache/${encodeURIComponent(
    buildId
  )}/route-cache/APP_PAGE/${sourceHash}/%24/${keySegments}.cache`;

  const res = await assets.fetch(assetUrl, { redirect: "manual" });
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }

  const parsed = (await res.json()) as CachedPageAsset;
  if (parsedPageCache.size >= MAX_PAGE_CACHE_ENTRIES) {
    const oldest = parsedPageCache.keys().next().value;
    if (oldest) parsedPageCache.delete(oldest);
  }
  parsedPageCache.set(memKey, parsed);
  return parsed;
}

function buildStaticPageResponse(
  request: Request,
  entry: CachedPageAsset,
  statusCode: number,
  cacheTag: string,
  shellParam?: string
): Response | null {
  const segmentHeader = request.headers.get("next-router-segment-prefetch");
  const isRsc = request.headers.get("rsc") === "1";

  let body: string | undefined;
  let contentType = "text/html; charset=utf-8";
  const extraHeaders: Record<string, string> = {};

  if (isRsc && typeof segmentHeader === "string" && entry.segmentData) {
    if (!Object.hasOwn(entry.segmentData, segmentHeader)) {
      return new Response(null, { status: 404 });
    }
    body = entry.segmentData[segmentHeader];
    contentType = "text/x-component";
    extraHeaders["x-nextjs-prerender"] = "1";
    extraHeaders["x-nextjs-postponed"] = "2";
  } else if (isRsc) {
    if (entry.rsc === undefined) return null;
    body = entry.rsc;
    contentType = "text/x-component";
  } else {
    if (entry.html === undefined) return null;
    body = entry.html;
    contentType = "text/html; charset=utf-8";
  }

  if (shellParam && body.includes("__shell__")) {
    body = body.replaceAll("__shell__", shellParam);
  }

  const headers = new Headers();
  headers.set("Content-Type", contentType);
  headers.set("Vary", VARY_HEADER);
  headers.set(
    "Cache-Control",
    statusCode === 404
      ? "private, no-cache, no-store, max-age=0, must-revalidate"
      : "public, max-age=60, s-maxage=300, stale-while-revalidate=86400"
  );
  headers.set("x-opennext-cache", "HIT");
  headers.set("ETag", `"${cacheTag}"`);

  if (entry.meta?.headers) {
    for (const [key, val] of Object.entries(entry.meta.headers)) {
      const lower = key.toLowerCase();
      if (
        lower === "x-middleware-set-cookie" ||
        lower === "x-next-cache-tags" ||
        lower === "content-type" ||
        lower === "cache-control"
      ) {
        continue;
      }
      if (Array.isArray(val)) {
        for (const v of val) headers.append(key, v);
      } else if (val !== undefined) {
        headers.set(key, val);
      }
    }
  }

  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }

  const finalStatus =
    entry.meta?.status && entry.meta.status !== 200
      ? entry.meta.status
      : statusCode;

  return new Response(request.method === "HEAD" ? null : body, {
    status: finalStatus,
    headers,
  });
}

const worker = {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: WorkerCtx
  ): Promise<Response> {
    ensureProcessEnv(env);
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    // 1. Direct Web-standard API handler (bypasses NextNodeServer & middleware)
    if (url.pathname.startsWith("/api/lemmy/")) {
      const apiResponse = await handleLemmyApiRequest(request, url, ctx);
      if (apiResponse) return apiResponse;
    }

    // 2. Fast redirects without booting Next.js SSR
    if (url.pathname === "/communities" && (method === "GET" || method === "HEAD")) {
      return Response.redirect(new URL("/explore", url), 307);
    }

    if (
      url.pathname === "/open" &&
      (method === "GET" || method === "HEAD") &&
      request.headers.get("rsc") !== "1" &&
      url.searchParams.has("url")
    ) {
      const targetUrl = url.searchParams.get("url") ?? "";
      if (targetUrl) {
        try {
          const hasSession = hasCookie(request, SESSION_COOKIE_NAME);
          const session = hasSession ? getSessionFromRequest(request) : null;
          const resolvedPath = await resolveExternalLemmyUrl(
            targetUrl,
            session
              ? { jwt: session.jwt, instanceHost: session.instanceHost }
              : undefined
          );
          if (resolvedPath) {
            return Response.redirect(new URL(resolvedPath, url), 307);
          }
        } catch {
          // Fall through to static /open fallback UI
        }
      }
    }

    // 3. Fast static/SSG & template-shell page serving from ASSETS + isolate cache
    if (
      env.ASSETS &&
      (method === "GET" || method === "HEAD") &&
      !request.headers.has("next-action") &&
      !url.pathname.startsWith("/_next/") &&
      !url.pathname.startsWith("/api/")
    ) {
      const descriptor = resolveCacheDescriptor(url.pathname);
      if (descriptor) {
        const asset = await loadCachedPageAsset(
          env.ASSETS,
          descriptor.sourceHash,
          descriptor.normalizedKey
        );
        if (asset) {
          const res = buildStaticPageResponse(
            request,
            asset,
            descriptor.statusCode,
            `${descriptor.sourceHash}:${descriptor.normalizedKey}:${descriptor.shellParam ?? ""}`,
            descriptor.shellParam
          );
          if (res) return res;
        }
      }

      // Serve static 404 page directly for unknown non-file paths (e.g. bot probes)
      if (!url.pathname.includes(".")) {
        const notFoundAsset = await loadCachedPageAsset(
          env.ASSETS,
          STATIC_ROUTE_HASHES["/_not-found"],
          "_not-found"
        );
        if (notFoundAsset) {
          const res = buildStaticPageResponse(
            request,
            notFoundAsset,
            404,
            "not-found"
          );
          if (res) return res;
        }
      }
    }

    // 4. Fallback to OpenNext (handler.mjs already statically imported at startup)
    return runWithCloudflareRequestContext(request, env, ctx, async () => {
      const skewResp = maybeGetSkewProtectionResponse(request);
      if (skewResp) return skewResp;

      if (isCdnCgiImageRequest(url, request.headers)) {
        return handleCdnCgiImageRequest(url, env);
      }

      if (
        url.pathname ===
        `${globalThis.__NEXT_BASE_PATH__}/_next/image${globalThis.__TRAILING_SLASH__ ? "/" : ""}`
      ) {
        return await handleImageRequest(url, request.headers, env);
      }

      const [{ handler: middlewareHandler }, { handler: openNextHandler }] =
        await Promise.all([
          import("./.open-next/middleware/handler.mjs"),
          import("./.open-next/server-functions/default/handler.mjs"),
        ]);

      const reqOrResp = await middlewareHandler(request, env, ctx);
      if (reqOrResp instanceof Response) {
        return reqOrResp;
      }

      return openNextHandler(reqOrResp, env, ctx, request.signal);
    });
  },
};

export default worker;
