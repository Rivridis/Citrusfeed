import { isAllowedInstanceHost, SIGNUP_INSTANCES } from "@/config/instances";
import type { FediversePlatform } from "@/lib/fediverse/platform";
import {
  buildClearSessionCookieHeaders,
  buildRotationCookieHeader,
  buildSetSessionCookieHeaders,
  decryptPendingSelection,
  encryptPendingSelection,
  getSessionFromRequest,
  hasCookie,
  parseCookieHeader,
  ROTATION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_HINT_COOKIE_NAME,
  type AuthSession,
} from "@/lib/auth/session-core";
import {
  createCommentOnInstance,
  createPostOnInstance,
  deleteCommentOnInstance,
  deletePostOnInstance,
  editCommentOnInstance,
  editPostOnInstance,
  fetchAuthenticatedUserSite,
  followCommunityOnInstance,
  getRotatedSignupConfig,
  invalidateUserSiteCache,
  loginToInstance,
  registerOnInstance,
  updateUserNsfwSettings,
  uploadImageToInstance,
  voteOnInstance,
  type SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import {
  normalizeCustomHost,
  pickPrioritizedLoginFailure,
  resolveLoginTargets,
} from "@/lib/lemmy/auth-shared";
import {
  getCommunityDetail,
  getFeedPosts,
  getOnboardingCommunities,
  getPopularCommunities,
  getPostDetail,
  getTopicFeed,
  getUserProfile,
  invalidateAuthReadCache,
  resolveExternalLemmyUrl,
  searchAll,
  type SearchMode,
} from "@/lib/lemmy/client";
import type {
  CommentSort,
  FeedListing,
  FeedSort,
  TopPeriod,
} from "@/lib/lemmy/types";

interface CachedJsonEntry {
  body: string;
  cacheControl: string;
  expiresAt: number;
  staleUntil: number;
}

const MAX_JSON_CACHE_ENTRIES = 160;
const jsonResponseCache = new Map<string, CachedJsonEntry>();
const inFlightRevalidations = new Set<string>();

function jsonRes(
  data: unknown,
  init?: { status?: number; headers?: Record<string, string>; setCookies?: string[] }
): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init?.setCookies) {
    for (const c of init.setCookies) {
      headers.append("Set-Cookie", c);
    }
  }
  return new Response(JSON.stringify(data), {
    status: init?.status ?? 200,
    headers,
  });
}

function parseFeedSort(val: string | null): FeedSort {
  if (val === "Top" || val === "New" || val === "Hot") return val;
  return "Hot";
}

function parseTopPeriod(val: string | null): TopPeriod {
  if (
    val === "TopDay" ||
    val === "TopWeek" ||
    val === "TopMonth" ||
    val === "TopAll"
  ) {
    return val;
  }
  return "TopDay";
}

function parseCommentSort(val: string | null): CommentSort {
  if (val === "Top" || val === "Hot" || val === "New" || val === "Old") {
    return val;
  }
  return "Top";
}

function resolveIncludeNsfw(
  session: AuthSession | null,
  sp: URLSearchParams
): boolean {
  if (!session) return false;
  const nsfwParam = sp.get("nsfw");
  if (nsfwParam === "1") return true;
  if (nsfwParam === "0") return false;
  return Boolean(session.showNsfw);
}

function cacheControlFor(isPrivate: boolean, sMaxAge = 60, swr = 180): string {
  return isPrivate
    ? "private, no-store"
    : `public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`;
}

function getDefaultEdgeCache(): Cache | undefined {
  try {
    return (globalThis as { caches?: { default?: Cache } }).caches?.default;
  } catch {
    return undefined;
  }
}

async function withPublicJsonCache(
  request: Request,
  isPublic: boolean,
  sMaxAge: number,
  swr: number,
  ctx: { waitUntil?: (p: Promise<unknown>) => void } | undefined,
  producer: () => Promise<unknown>
): Promise<Response> {
  if (!isPublic) {
    const data = await producer();
    return jsonRes(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const cacheKeyUrl = request.url;
  const now = Date.now();
  const mem = jsonResponseCache.get(cacheKeyUrl);
  if (mem && mem.staleUntil > now) {
    if (mem.expiresAt <= now && ctx?.waitUntil && !inFlightRevalidations.has(cacheKeyUrl)) {
      inFlightRevalidations.add(cacheKeyUrl);
      ctx.waitUntil(
        producer()
          .then((freshData) => {
            const freshBody = JSON.stringify(freshData);
            const t = Date.now();
            jsonResponseCache.set(cacheKeyUrl, {
              body: freshBody,
              cacheControl: mem.cacheControl,
              expiresAt: t + sMaxAge * 1000,
              staleUntil: t + (sMaxAge + swr) * 1000,
            });
          })
          .catch(() => {})
          .finally(() => {
            inFlightRevalidations.delete(cacheKeyUrl);
          })
      );
    }
    return new Response(mem.body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": mem.cacheControl,
      },
    });
  }

  const edgeCache = getDefaultEdgeCache();
  const edgeCacheKey = edgeCache
    ? new Request(cacheKeyUrl, { method: "GET" })
    : undefined;

  if (edgeCache && edgeCacheKey) {
    try {
      const hit = await edgeCache.match(edgeCacheKey);
      if (hit) {
        return hit;
      }
    } catch {
      // Ignore cache API failures on unsupported environments
    }
  }

  const data = await producer();
  const body = JSON.stringify(data);
  const cacheControl = cacheControlFor(false, sMaxAge, swr);

  if (jsonResponseCache.size >= MAX_JSON_CACHE_ENTRIES) {
    const oldest = jsonResponseCache.keys().next().value;
    if (oldest) jsonResponseCache.delete(oldest);
  }
  jsonResponseCache.set(cacheKeyUrl, {
    body,
    cacheControl,
    expiresAt: now + sMaxAge * 1000,
    staleUntil: now + (sMaxAge + swr) * 1000,
  });

  const response = new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cacheControl,
    },
  });

  if (edgeCache && edgeCacheKey && ctx?.waitUntil) {
    ctx.waitUntil(edgeCache.put(edgeCacheKey, response.clone()).catch(() => {}));
  }

  return response;
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export async function handleLemmyApiRequest(
  request: Request,
  url: URL,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response | null> {
  const path = url.pathname;
  if (!path.startsWith("/api/lemmy/")) return null;

  const subPath = path.slice("/api/lemmy/".length);
  const sp = url.searchParams;
  const method = request.method.toUpperCase();
  const hasSessionCookie = hasCookie(request, SESSION_COOKIE_NAME);
  const explicitAuthFlag = sp.get("auth") === "1";

  try {
    if (method === "GET") {
      switch (subPath) {
        case "posts": {
          const listingParam = sp.get("listing");
          const listing: FeedListing =
            listingParam === "All"
              ? "All"
              : listingParam === "Subscribed"
                ? "Subscribed"
                : "Popular";
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const includeNsfw = resolveIncludeNsfw(session, sp);
          const isPublic =
            !session &&
            !explicitAuthFlag &&
            listing !== "Subscribed" &&
            !includeNsfw;

          return await withPublicJsonCache(
            request,
            isPublic,
            60,
            180,
            ctx,
            () =>
              getFeedPosts({
                listing:
                  listing === "Subscribed" && !session ? "Popular" : listing,
                sort: parseFeedSort(sp.get("sort")),
                topPeriod: parseTopPeriod(sp.get("topPeriod")),
                communitySlug: sp.get("community") ?? undefined,
                pageCursor: sp.get("cursor") ?? undefined,
                limit: Math.min(30, Number(sp.get("limit") ?? 20) || 20),
                includeNsfw,
                auth: session
                  ? {
                      jwt: session.jwt,
                      instanceHost: session.instanceHost,
                      platform: session.platform,
                    }
                  : undefined,
              })
          );
        }

        case "topic": {
          const topicSlug = sp.get("slug") ?? "";
          if (!topicSlug) {
            return jsonRes({ error: "Missing topic slug" }, { status: 400 });
          }
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const includeNsfw = resolveIncludeNsfw(session, sp);
          const isPublic = !session && !explicitAuthFlag && !includeNsfw;

          return await withPublicJsonCache(
            request,
            isPublic,
            60,
            180,
            ctx,
            () =>
              getTopicFeed({
                topicSlug,
                sort: parseFeedSort(sp.get("sort")),
                topPeriod: parseTopPeriod(sp.get("topPeriod")),
                pageCursor: sp.get("cursor") ?? undefined,
                includeNsfw,
                auth: session
                  ? {
                      jwt: session.jwt,
                      instanceHost: session.instanceHost,
                      platform: session.platform,
                    }
                  : undefined,
              })
          );
        }

        case "post": {
          const postId = Number(sp.get("id"));
          if (!Number.isInteger(postId) || postId <= 0) {
            return jsonRes({ error: "Invalid post id" }, { status: 400 });
          }
          const rawHost = normalizeCustomHost(sp.get("host") ?? undefined);
          const host =
            rawHost && isAllowedInstanceHost(rawHost) ? rawHost : undefined;
          const apId = sp.get("ap")?.trim() || undefined;
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const isPublic = !session && !explicitAuthFlag;

          return await withPublicJsonCache(
            request,
            isPublic,
            45,
            120,
            ctx,
            () =>
              getPostDetail({
                postId,
                commentSort: parseCommentSort(sp.get("sort")),
                host,
                apId,
                auth: session
                  ? {
                      jwt: session.jwt,
                      instanceHost: session.instanceHost,
                      platform: session.platform,
                    }
                  : undefined,
              })
          );
        }

        case "community": {
          const slug = sp.get("slug") ?? "";
          if (!slug) {
            return jsonRes(
              { error: "Missing community slug" },
              { status: 400 }
            );
          }
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const isPublic = !session && !explicitAuthFlag;
          return await withPublicJsonCache(request, isPublic, 120, 300, ctx, () =>
            getCommunityDetail(
              slug,
              session
                ? {
                    jwt: session.jwt,
                    instanceHost: session.instanceHost,
                    platform: session.platform,
                  }
                : undefined
            )
          );
        }

        case "communities/popular": {
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const isPublic = !session && !explicitAuthFlag;
          return await withPublicJsonCache(
            request,
            isPublic,
            300,
            900,
            ctx,
            async () => ({
              communities: await getPopularCommunities(
                12,
                session
                  ? {
                      jwt: session.jwt,
                      instanceHost: session.instanceHost,
                      platform: session.platform,
                    }
                  : undefined
              ),
            })
          );
        }

        case "communities/onboarding": {
          try {
            const topicsParam = sp.get("topics");
            const topicSlugs = topicsParam
              ? topicsParam
                  .split(",")
                  .map((s) => s.trim().toLowerCase())
                  .filter(Boolean)
              : undefined;

            return await withPublicJsonCache(
              request,
              true,
              600,
              3600,
              ctx,
              async () => ({
                topics: await getOnboardingCommunities(topicSlugs),
              })
            );
          } catch {
            return jsonRes(
              { error: "Could not load community recommendations." },
              { status: 502 }
            );
          }
        }

        case "search": {
          const query = sp.get("q") ?? "";
          const rawMode = sp.get("mode");
          const mode: SearchMode =
            rawMode === "communities" || rawMode === "posts" ? rawMode : "all";
          const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const includeNsfw = resolveIncludeNsfw(session, sp);
          const isPublic = !session && !explicitAuthFlag && !includeNsfw;

          return await withPublicJsonCache(
            request,
            isPublic,
            60,
            180,
            ctx,
            () =>
              searchAll({
                query,
                mode,
                sort: parseFeedSort(sp.get("sort")),
                topPeriod: parseTopPeriod(sp.get("topPeriod")),
                page,
                includeNsfw,
                auth: session
                  ? {
                      jwt: session.jwt,
                      instanceHost: session.instanceHost,
                      platform: session.platform,
                    }
                  : undefined,
              })
          );
        }

        case "profile": {
          const slug = sp.get("slug")?.trim() ?? "";
          if (!slug) {
            return jsonRes(
              { error: "Missing user identifier." },
              { status: 400 }
            );
          }
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const nsfwParam = sp.get("nsfw");
          const includeNsfw = session
            ? nsfwParam === "1"
              ? true
              : nsfwParam === "0"
                ? false
                : Boolean(session.showNsfw)
            : false;
          const sort =
            sp.get("sort") === "Top" ||
            sp.get("sort") === "Hot" ||
            sp.get("sort") === "New"
              ? (sp.get("sort") as FeedSort)
              : "New";
          const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
          const isPublic = !session && !explicitAuthFlag && !includeNsfw;

          try {
            return await withPublicJsonCache(
              request,
              isPublic,
              60,
              180,
              ctx,
              () =>
                getUserProfile({
                  slug,
                  sort,
                  page,
                  includeNsfw,
                  auth: session
                    ? {
                        jwt: session.jwt,
                        instanceHost: session.instanceHost,
                        platform: session.platform,
                      }
                    : undefined,
                })
            );
          } catch (error) {
            const message =
              error instanceof Error
                ? error.message
                : "Could not load user profile.";
            return jsonRes({ error: message }, { status: 404 });
          }
        }

        case "open": {
          const rawUrl = sp.get("url") ?? "";
          if (!rawUrl || !isValidHttpUrl(rawUrl)) {
            return jsonRes({ path: null });
          }
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          const resolvedPath = await resolveExternalLemmyUrl(
            rawUrl,
            session
              ? {
                  jwt: session.jwt,
                  instanceHost: session.instanceHost,
                  platform: session.platform,
                }
              : undefined
          );
          return jsonRes(
            { path: resolvedPath },
            {
              headers: {
                "Cache-Control": session
                  ? "private, no-store"
                  : "public, s-maxage=300, stale-while-revalidate=600",
              },
            }
          );
        }

        case "auth/me": {
          const session = hasSessionCookie
            ? getSessionFromRequest(request)
            : null;
          if (!session) {
            return jsonRes({ user: null, subscribedCommunities: [] });
          }
          try {
            const siteData = await fetchAuthenticatedUserSite(
              session.instanceHost,
              session.jwt,
              session.platform
            );
            const nextShowNsfw = Boolean(siteData.user.showNsfw);
            const cookiesMap = parseCookieHeader(request.headers.get("cookie"));
            const missingHint = !cookiesMap[SESSION_HINT_COOKIE_NAME];
            if (missingHint || Boolean(session.showNsfw) !== nextShowNsfw) {
              const { setCookies } = buildSetSessionCookieHeaders({
                jwt: session.jwt,
                instanceHost: session.instanceHost,
                username: siteData.user.username,
                userId: siteData.user.id,
                avatar: siteData.user.avatar,
                showNsfw: nextShowNsfw,
                platform: siteData.user.platform ?? session.platform,
              });
              return jsonRes(siteData, { setCookies });
            }
            return jsonRes(siteData);
          } catch {
            return jsonRes(
              { user: null, subscribedCommunities: [] },
              { setCookies: buildClearSessionCookieHeaders() }
            );
          }
        }

        case "auth/signup-config": {
          const preferredHost = sp.get("host")?.trim() || undefined;
          const afterHost = sp.get("after")?.trim().toLowerCase() || undefined;
          const advance = sp.get("rotate") === "1";

          const cookiesMap = parseCookieHeader(request.headers.get("cookie"));
          const rawRot = cookiesMap[ROTATION_COOKIE_NAME];
          const currentIdx = Number(rawRot ?? "0") || 0;

          let startIndex = currentIdx;
          if (afterHost) {
            const afterIdx = SIGNUP_INSTANCES.findIndex(
              (i) => i.host.toLowerCase() === afterHost
            );
            if (afterIdx >= 0) {
              startIndex = (afterIdx + 1) % SIGNUP_INSTANCES.length;
            }
          } else if (advance && rawRot === undefined) {
            startIndex = 1;
          }

          const config = await getRotatedSignupConfig({
            startIndex,
            preferredHost,
          });

          const chosenIdx = SIGNUP_INSTANCES.findIndex(
            (i) => i.host === config.host
          );
          const nextCookieIdx =
            chosenIdx >= 0 ? (chosenIdx + 1) % SIGNUP_INSTANCES.length : 0;

          return jsonRes(config, {
            setCookies: [buildRotationCookieHeader(nextCookieIdx)],
          });
        }

        default:
          return jsonRes({ error: "Not found" }, { status: 404 });
      }
    }

    // Mutations: POST / PATCH / DELETE
    if (subPath === "auth/logout" && method === "POST") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (session) {
        invalidateUserSiteCache(session.instanceHost, session.jwt);
        invalidateAuthReadCache(session.jwt);
      }
      return jsonRes(
        { ok: true },
        { setCookies: buildClearSessionCookieHeaders() }
      );
    }

    if (subPath === "auth/login" && method === "POST") {
      try {
        const body = (await request.json()) as {
          usernameOrEmail?: string;
          password?: string;
          instanceHost?: string;
          totpToken?: string;
          platform?: FediversePlatform;
        };

        const rawIdentifier = body.usernameOrEmail?.trim() ?? "";
        const password = body.password ?? "";
        if (!rawIdentifier || !password) {
          return jsonRes(
            { error: "Username/email and password are required." },
            { status: 400 }
          );
        }

        const resolved = resolveLoginTargets({
          rawIdentifier,
          customHost: body.instanceHost,
          platform:
            body.platform === "piefed" || body.platform === "lemmy"
              ? body.platform
              : undefined,
        });
        if (!resolved.ok) {
          return jsonRes({ error: resolved.error }, { status: 400 });
        }

        const { loginIdentifier, candidateHosts, platform } = resolved;

        const results = await Promise.all(
          candidateHosts.map(async (host) => {
            try {
              const res = await loginToInstance({
                instanceHost: host,
                usernameOrEmail: loginIdentifier,
                password,
                totpToken: body.totpToken?.trim() || undefined,
                platform,
              });
              return { ok: true as const, host, res };
            } catch (error) {
              const err = error as Error & {
                code?: string;
                status?: number;
                retryAfterSeconds?: number;
              };
              return {
                ok: false as const,
                host,
                message: err.message || "Sign in failed.",
                code: err.code,
                status: err.status,
                retryAfterSeconds: err.retryAfterSeconds,
              };
            }
          })
        );

        const successes = results.filter((r) => r.ok);

        if (successes.length === 1) {
          const winner = successes[0];
          const { setCookies } = buildSetSessionCookieHeaders({
            jwt: winner.res.jwt,
            instanceHost: winner.host,
            username: winner.res.user.username,
            userId: winner.res.user.id,
            avatar: winner.res.user.avatar,
            showNsfw: Boolean(winner.res.user.showNsfw),
            platform: winner.res.user.platform,
          });
          return jsonRes(
            {
              user: winner.res.user,
              subscribedCommunities: winner.res.subscribedCommunities,
            },
            { setCookies }
          );
        }

        if (successes.length > 1) {
          return jsonRes({
            multipleAccounts: true,
            accounts: successes.map((s) => ({
              selectionToken: encryptPendingSelection({
                jwt: s.res.jwt,
                instanceHost: s.host,
                username: s.res.user.username,
                userId: s.res.user.id,
                avatar: s.res.user.avatar,
                showNsfw: Boolean(s.res.user.showNsfw),
                platform: s.res.user.platform,
              }),
              user: s.res.user,
              subscribedCount: s.res.subscribedCommunities.length,
            })),
          });
        }

        const failures = results.filter((r) => !r.ok);
        const prioritized = pickPrioritizedLoginFailure(failures);
        const isRateLimited =
          prioritized?.code === "rate_limit_error" ||
          prioritized?.status === 429;

        return jsonRes(
          {
            error: prioritized?.message || "Sign in failed.",
            code: prioritized?.code,
            detectedHost: prioritized?.host,
            ...(prioritized?.retryAfterSeconds
              ? { retryAfterSeconds: prioritized.retryAfterSeconds }
              : {}),
          },
          { status: isRateLimited ? 429 : 401 }
        );
      } catch (error) {
        const err = error as Error & {
          code?: string;
          status?: number;
          retryAfterSeconds?: number;
        };
        const isRateLimited =
          err.code === "rate_limit_error" || err.status === 429;
        return jsonRes(
          {
            error: err.message || "Sign in failed.",
            code: err.code,
            ...(err.retryAfterSeconds
              ? { retryAfterSeconds: err.retryAfterSeconds }
              : {}),
          },
          { status: isRateLimited ? 429 : 401 }
        );
      }
    }

    if (subPath === "auth/register" && method === "POST") {
      try {
        const body = (await request.json()) as {
          instanceHost?: string;
          username?: string;
          password?: string;
          passwordVerify?: string;
          email?: string;
          answer?: string;
          captchaUuid?: string;
          captchaAnswer?: string;
        };

        const instanceHost = body.instanceHost?.trim().toLowerCase() ?? "";
        const username = body.username?.trim() ?? "";
        const password = body.password ?? "";
        const passwordVerify = body.passwordVerify ?? password;

        if (!isAllowedInstanceHost(instanceHost)) {
          return jsonRes(
            { error: "Please choose a valid server." },
            { status: 400 }
          );
        }
        if (!username || !password) {
          return jsonRes(
            { error: "Username and password are required." },
            { status: 400 }
          );
        }

        const result = await registerOnInstance({
          instanceHost,
          username,
          password,
          passwordVerify,
          email: body.email,
          answer: body.answer,
          captchaUuid: body.captchaUuid,
          captchaAnswer: body.captchaAnswer,
        });

        if (result.jwt) {
          const siteData = await fetchAuthenticatedUserSite(
            instanceHost,
            result.jwt
          );
          const { setCookies } = buildSetSessionCookieHeaders({
            jwt: result.jwt,
            instanceHost,
            username: siteData.user.username,
            userId: siteData.user.id,
            avatar: siteData.user.avatar,
            showNsfw: Boolean(siteData.user.showNsfw),
          });
          return jsonRes(
            {
              authenticated: true,
              user: siteData.user,
              subscribedCommunities: siteData.subscribedCommunities,
            },
            { setCookies }
          );
        }

        return jsonRes({
          authenticated: false,
          pendingApproval: true,
          verifyEmailSent: result.verifyEmailSent,
          fullHandle: `${username}@${instanceHost}`,
          instanceHost,
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Could not create account.";
        return jsonRes({ error: message }, { status: 400 });
      }
    }

    if (subPath === "auth/select-account" && method === "POST") {
      try {
        const body = (await request.json()) as { selectionToken?: string };
        const payload = body.selectionToken
          ? decryptPendingSelection(body.selectionToken)
          : null;

        if (!payload) {
          return jsonRes(
            { error: "Selection expired. Please log in again." },
            { status: 401 }
          );
        }

        const siteData = await fetchAuthenticatedUserSite(
          payload.instanceHost,
          payload.jwt,
          payload.platform
        );
        const { setCookies } = buildSetSessionCookieHeaders({
          jwt: payload.jwt,
          instanceHost: payload.instanceHost,
          username: siteData.user.username,
          userId: siteData.user.id,
          avatar: siteData.user.avatar,
          showNsfw: Boolean(siteData.user.showNsfw),
          platform: siteData.user.platform ?? payload.platform,
        });
        return jsonRes(siteData, { setCookies });
      } catch {
        return jsonRes(
          { error: "Could not complete sign in. Please try again." },
          { status: 401 }
        );
      }
    }

    if (subPath === "auth/session" && method === "POST") {
      try {
        const body = (await request.json()) as {
          accounts?: Array<{
            instanceHost?: string;
            jwt?: string;
            platform?: FediversePlatform;
          }>;
        };
        const rawAccounts = Array.isArray(body.accounts) ? body.accounts : [];
        if (rawAccounts.length === 0 || rawAccounts.length > 10) {
          return jsonRes(
            { error: "Invalid sign-in session payload." },
            { status: 400 }
          );
        }

        const deduped = new Map<
          string,
          { jwt: string; platform?: FediversePlatform }
        >();
        for (const item of rawAccounts) {
          const host = normalizeCustomHost(item.instanceHost);
          const jwt = item.jwt?.trim() ?? "";
          if (!host || !isAllowedInstanceHost(host) || !jwt) {
            return jsonRes(
              {
                error:
                  "Please enter a valid server domain (e.g. lemmy.world).",
              },
              { status: 400 }
            );
          }
          if (!deduped.has(host)) {
            deduped.set(host, {
              jwt,
              platform:
                item.platform === "piefed" || item.platform === "lemmy"
                  ? item.platform
                  : undefined,
            });
          }
        }

        const verified = await Promise.allSettled(
          Array.from(deduped.entries()).map(async ([host, entry]) => {
            const siteData = await fetchAuthenticatedUserSite(
              host,
              entry.jwt,
              entry.platform
            );
            return { host, jwt: entry.jwt, ...siteData };
          })
        );

        const successes = verified
          .filter(
            (
              r
            ): r is PromiseFulfilledResult<{
              host: string;
              jwt: string;
              user: Awaited<
                ReturnType<typeof fetchAuthenticatedUserSite>
              >["user"];
              subscribedCommunities: Awaited<
                ReturnType<typeof fetchAuthenticatedUserSite>
              >["subscribedCommunities"];
            }> => r.status === "fulfilled"
          )
          .map((r) => r.value);

        if (successes.length === 1) {
          const winner = successes[0];
          const { setCookies } = buildSetSessionCookieHeaders({
            jwt: winner.jwt,
            instanceHost: winner.host,
            username: winner.user.username,
            userId: winner.user.id,
            avatar: winner.user.avatar,
            showNsfw: Boolean(winner.user.showNsfw),
            platform: winner.user.platform,
          });
          return jsonRes(
            {
              user: winner.user,
              subscribedCommunities: winner.subscribedCommunities,
            },
            { setCookies }
          );
        }

        if (successes.length > 1) {
          return jsonRes({
            multipleAccounts: true,
            accounts: successes.map((s) => ({
              selectionToken: encryptPendingSelection({
                jwt: s.jwt,
                instanceHost: s.host,
                username: s.user.username,
                userId: s.user.id,
                avatar: s.user.avatar,
                showNsfw: Boolean(s.user.showNsfw),
                platform: s.user.platform,
              }),
              user: s.user,
              subscribedCount: s.subscribedCommunities.length,
            })),
          });
        }

        return jsonRes(
          { error: "Could not verify sign in session. Please try again." },
          { status: 401 }
        );
      } catch {
        return jsonRes(
          { error: "Could not complete sign in. Please try again." },
          { status: 401 }
        );
      }
    }

    if (subPath === "auth/settings" && method === "POST") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (!session) {
        return jsonRes(
          { error: "Please sign in to update account settings." },
          { status: 401 }
        );
      }
      try {
        const body = (await request.json()) as {
          showNsfw?: boolean;
          blurNsfw?: boolean;
        };
        const siteData = await updateUserNsfwSettings({
          instanceHost: session.instanceHost,
          jwt: session.jwt,
          showNsfw: body.showNsfw,
          blurNsfw: body.blurNsfw,
          platform: session.platform,
        });
        invalidateAuthReadCache(session.jwt);

        if (body.showNsfw !== undefined) {
          const { setCookies } = buildSetSessionCookieHeaders({
            jwt: session.jwt,
            instanceHost: session.instanceHost,
            username: siteData.user.username,
            userId: siteData.user.id,
            avatar: siteData.user.avatar,
            showNsfw: Boolean(siteData.user.showNsfw),
            platform: siteData.user.platform ?? session.platform,
          });
          return jsonRes(siteData, { setCookies });
        }
        return jsonRes(siteData);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to save settings.";
        return jsonRes({ error: message }, { status: 400 });
      }
    }

    if (subPath === "vote" && method === "POST") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (!session) {
        return jsonRes({ error: "Please sign in to vote." }, { status: 401 });
      }
      try {
        const body = (await request.json()) as {
          kind?: string;
          id?: number;
          score?: number;
          apId?: string;
          sourceHost?: string;
        };
        const kind =
          body.kind === "comment"
            ? "comment"
            : body.kind === "post"
              ? "post"
              : null;
        const id = Number(body.id);
        const score = body.score;
        if (
          !kind ||
          !Number.isInteger(id) ||
          id <= 0 ||
          (score !== 1 && score !== 0 && score !== -1)
        ) {
          return jsonRes({ error: "Invalid vote request." }, { status: 400 });
        }
        const result = await voteOnInstance({
          instanceHost: session.instanceHost,
          jwt: session.jwt,
          kind,
          id,
          score,
          apId: typeof body.apId === "string" ? body.apId : undefined,
          sourceHost:
            typeof body.sourceHost === "string" ? body.sourceHost : undefined,
          platform: session.platform,
        });
        invalidateAuthReadCache(session.jwt);
        return jsonRes(result);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Could not save vote.";
        return jsonRes({ error: message }, { status: 400 });
      }
    }

    if (subPath === "comments") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (method === "POST") {
        if (!session) {
          return jsonRes(
            { error: "Please sign in to comment." },
            { status: 401 }
          );
        }
        try {
          const body = (await request.json()) as {
            postId?: number;
            parentId?: number;
            content?: string;
            postApId?: string;
            parentApId?: string;
            sourceHost?: string;
          };
          const postId = Number(body.postId);
          const parentId =
            body.parentId !== undefined ? Number(body.parentId) : undefined;
          const content = body.content?.trim() ?? "";
          if (!Number.isInteger(postId) || postId <= 0 || !content) {
            return jsonRes(
              { error: "Please enter a comment before submitting." },
              { status: 400 }
            );
          }
          const comment = await createCommentOnInstance({
            instanceHost: session.instanceHost,
            jwt: session.jwt,
            postId,
            parentId:
              parentId && Number.isInteger(parentId) && parentId > 0
                ? parentId
                : undefined,
            content,
            postApId:
              typeof body.postApId === "string" ? body.postApId : undefined,
            parentApId:
              typeof body.parentApId === "string" ? body.parentApId : undefined,
            sourceHost:
              typeof body.sourceHost === "string" ? body.sourceHost : undefined,
            platform: session.platform,
          });
          invalidateAuthReadCache(session.jwt);
          return jsonRes({ comment });
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Could not post comment.";
          return jsonRes({ error: message }, { status: 400 });
        }
      }

      if (method === "PATCH") {
        if (!session) {
          return jsonRes(
            { error: "Please sign in to edit comments." },
            { status: 401 }
          );
        }
        try {
          const body = (await request.json()) as {
            commentId?: number;
            content?: string;
            apId?: string;
            sourceHost?: string;
          };
          const commentId = Number(body.commentId);
          const content = body.content?.trim() ?? "";
          if (!Number.isInteger(commentId) || commentId <= 0 || !content) {
            return jsonRes(
              { error: "Comment text cannot be empty." },
              { status: 400 }
            );
          }
          const comment = await editCommentOnInstance({
            instanceHost: session.instanceHost,
            jwt: session.jwt,
            commentId,
            content,
            apId: typeof body.apId === "string" ? body.apId : undefined,
            sourceHost:
              typeof body.sourceHost === "string" ? body.sourceHost : undefined,
            platform: session.platform,
          });
          invalidateAuthReadCache(session.jwt);
          return jsonRes({ comment });
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Could not update comment.";
          return jsonRes({ error: message }, { status: 400 });
        }
      }

      if (method === "DELETE") {
        if (!session) {
          return jsonRes(
            { error: "Please sign in to delete comments." },
            { status: 401 }
          );
        }
        try {
          const body = (await request.json()) as {
            commentId?: number;
            apId?: string;
            sourceHost?: string;
          };
          const commentId = Number(body.commentId);
          if (!Number.isInteger(commentId) || commentId <= 0) {
            return jsonRes({ error: "Invalid comment ID." }, { status: 400 });
          }
          const comment = await deleteCommentOnInstance({
            instanceHost: session.instanceHost,
            jwt: session.jwt,
            commentId,
            apId: typeof body.apId === "string" ? body.apId : undefined,
            sourceHost:
              typeof body.sourceHost === "string" ? body.sourceHost : undefined,
            platform: session.platform,
          });
          invalidateAuthReadCache(session.jwt);
          return jsonRes({ comment });
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Could not delete comment.";
          return jsonRes({ error: message }, { status: 400 });
        }
      }
    }

    if (subPath === "posts/create" && method === "POST") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (!session) {
        return jsonRes(
          { error: "Please sign in to create a post." },
          { status: 401 }
        );
      }
      try {
        const body = (await request.json()) as {
          lemmyName?: string;
          title?: string;
          body?: string;
          url?: string;
          nsfw?: boolean;
        };
        const lemmyName = body.lemmyName?.trim() ?? "";
        const title = body.title?.trim() ?? "";
        const textBody = typeof body.body === "string" ? body.body.trim() : "";
        const postUrl = typeof body.url === "string" ? body.url.trim() : "";

        if (!lemmyName) {
          return jsonRes(
            { error: "Please choose a community." },
            { status: 400 }
          );
        }
        if (!title) {
          return jsonRes(
            { error: "Please enter a post title." },
            { status: 400 }
          );
        }
        if (title.length > 200) {
          return jsonRes(
            { error: "Post title must be 200 characters or fewer." },
            { status: 400 }
          );
        }
        if (postUrl && !isValidHttpUrl(postUrl)) {
          return jsonRes(
            { error: "Please enter a valid http:// or https:// URL." },
            { status: 400 }
          );
        }

        const post = await createPostOnInstance({
          instanceHost: session.instanceHost,
          jwt: session.jwt,
          lemmyName,
          title,
          body: textBody || undefined,
          url: postUrl || undefined,
          nsfw: Boolean(body.nsfw),
          platform: session.platform,
        });
        invalidateAuthReadCache(session.jwt);
        return jsonRes({ post }, { status: 201 });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Could not create post.";
        return jsonRes({ error: message }, { status: 400 });
      }
    }

    if (subPath === "posts/manage") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (method === "PATCH") {
        if (!session) {
          return jsonRes(
            { error: "Please sign in to edit posts." },
            { status: 401 }
          );
        }
        try {
          const body = (await request.json()) as {
            postId?: number;
            title?: string;
            body?: string;
            url?: string;
            nsfw?: boolean;
            apId?: string;
            sourceHost?: string;
          };
          const postId = Number(body.postId);
          const title = body.title?.trim() ?? "";
          const textBody =
            typeof body.body === "string" ? body.body.trim() : undefined;
          const postUrl =
            typeof body.url === "string" ? body.url.trim() : undefined;
          if (!Number.isInteger(postId) || postId <= 0 || !title) {
            return jsonRes(
              { error: "Post title cannot be empty." },
              { status: 400 }
            );
          }
          if (title.length > 200) {
            return jsonRes(
              { error: "Post title must be 200 characters or fewer." },
              { status: 400 }
            );
          }
          if (postUrl && !isValidHttpUrl(postUrl)) {
            return jsonRes(
              { error: "Please enter a valid http:// or https:// URL." },
              { status: 400 }
            );
          }
          const post = await editPostOnInstance({
            instanceHost: session.instanceHost,
            jwt: session.jwt,
            postId,
            title,
            body: textBody,
            url: postUrl === "" ? undefined : postUrl,
            nsfw: typeof body.nsfw === "boolean" ? body.nsfw : undefined,
            apId: typeof body.apId === "string" ? body.apId : undefined,
            sourceHost:
              typeof body.sourceHost === "string" ? body.sourceHost : undefined,
            platform: session.platform,
          });
          invalidateAuthReadCache(session.jwt);
          return jsonRes({ post });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Could not update post.";
          return jsonRes({ error: message }, { status: 400 });
        }
      }

      if (method === "DELETE") {
        if (!session) {
          return jsonRes(
            { error: "Please sign in to delete posts." },
            { status: 401 }
          );
        }
        try {
          const body = (await request.json()) as {
            postId?: number;
            apId?: string;
            sourceHost?: string;
          };
          const postId = Number(body.postId);
          if (!Number.isInteger(postId) || postId <= 0) {
            return jsonRes({ error: "Invalid post ID." }, { status: 400 });
          }
          await deletePostOnInstance({
            instanceHost: session.instanceHost,
            jwt: session.jwt,
            postId,
            apId: typeof body.apId === "string" ? body.apId : undefined,
            sourceHost:
              typeof body.sourceHost === "string" ? body.sourceHost : undefined,
            platform: session.platform,
          });
          invalidateAuthReadCache(session.jwt);
          return jsonRes({ deleted: true, postId });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Could not delete post.";
          return jsonRes({ error: message }, { status: 400 });
        }
      }
    }

    if (subPath === "subscriptions" && method === "POST") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (!session) {
        return jsonRes(
          { error: "Please sign in to save communities." },
          { status: 401 }
        );
      }
      try {
        const body = (await request.json()) as {
          lemmyName?: string;
          follow?: boolean;
          lemmyNames?: string[];
        };
        if (Array.isArray(body.lemmyNames)) {
          const unique = Array.from(
            new Set(body.lemmyNames.map((n) => n.trim()).filter(Boolean))
          ).slice(0, 25);
          const results = await Promise.allSettled(
            unique.map((lemmyName) =>
              followCommunityOnInstance({
                instanceHost: session.instanceHost,
                jwt: session.jwt,
                lemmyName,
                follow: true,
                platform: session.platform,
              })
            )
          );
          const subscribed: SubscribedCommunitySummary[] = [];
          for (const r of results) {
            if (r.status === "fulfilled") subscribed.push(r.value);
          }
          invalidateAuthReadCache(session.jwt);
          return jsonRes({ subscribed });
        }

        const lemmyName = body.lemmyName?.trim();
        if (!lemmyName) {
          return jsonRes(
            { error: "Community identifier is required." },
            { status: 400 }
          );
        }
        const community = await followCommunityOnInstance({
          instanceHost: session.instanceHost,
          jwt: session.jwt,
          lemmyName,
          follow: Boolean(body.follow),
          platform: session.platform,
        });
        invalidateAuthReadCache(session.jwt);
        return jsonRes({ community, follow: Boolean(body.follow) });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to update community subscription.";
        return jsonRes({ error: message }, { status: 400 });
      }
    }

    if (subPath === "upload" && method === "POST") {
      const session = hasSessionCookie ? getSessionFromRequest(request) : null;
      if (!session) {
        return jsonRes(
          { error: "Please sign in to upload images." },
          { status: 401 }
        );
      }
      try {
        const formData = await request.formData();
        const file = formData.get("image");
        if (!(file instanceof File)) {
          return jsonRes(
            { error: "Please select an image file to upload." },
            { status: 400 }
          );
        }
        if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
          return jsonRes(
            { error: "Only JPG, PNG, WebP, and GIF images are supported." },
            { status: 400 }
          );
        }
        if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
          return jsonRes(
            { error: "Image must be smaller than 10 MB." },
            { status: 400 }
          );
        }
        const uploaded = await uploadImageToInstance({
          instanceHost: session.instanceHost,
          jwt: session.jwt,
          file,
          filename: file.name || "upload.png",
          platform: session.platform,
        });
        return jsonRes({ url: uploaded.url });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Could not upload image.";
        return jsonRes({ error: message }, { status: 400 });
      }
    }

    return null;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load feed data";
    return jsonRes({ error: message }, { status: 502 });
  }
}
