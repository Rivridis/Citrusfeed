import { createHash } from "node:crypto";
import { isAllowedInstanceHost } from "@/config/instances";
import {
  TOPIC_CATEGORIES,
  TOPIC_DISCOVERY_KEYWORDS,
  findTopicBySlug,
} from "@/config/topics";
import {
  detectInstancePlatform,
  type FediversePlatform,
  isLikelyNonFediverseHost,
} from "@/lib/fediverse/platform";
import {
  getPieFedCommunityDetail,
  getPieFedFeedPosts,
  getPieFedPopularCommunities,
  getPieFedPostDetail,
  getPieFedTopicFeed,
  getPieFedUserProfile,
  resolvePieFedExternalUrl,
  resolvePieFedLocalObjectId,
  searchPieFedAll,
} from "@/lib/piefed/api";
import {
  buildCommentTree,
  dedupeCommunitiesByName,
  extractHost,
  formatAuthorHandle,
  formatCommunityHandle,
  isDormantForSearch,
  normalizeCommunity,
  normalizePost,
  normalizeSingleComment,
  parseCommunitySearchQuery,
  rankSearchCommunities,
  resolveCommunityParam,
  resolveUserParam,
  stripDomain,
  toCommunitySlug,
  toUserSlug,
} from "./normalizers";
import type {
  CleanCommunity,
  CommentSort,
  FeedListing,
  FeedPage,
  FeedPost,
  FeedSort,
  PostDetailData,
  ProfileCommentItem,
  RawLemmyCommentView,
  RawLemmyCommunityView,
  RawLemmyPersonView,
  RawLemmyPostView,
  SearchData,
  TopPeriod,
  UserProfileData,
} from "./types";

const DEFAULT_GATEWAY = "https://lemmy.world";

const globalForCache = globalThis as typeof globalThis & {
  __citrusResponseCache?: Map<
    string,
    { expiresAt: number; promise: Promise<unknown> }
  >;
};

const responseCache =
  globalForCache.__citrusResponseCache ??
  (globalForCache.__citrusResponseCache = new Map<
    string,
    { expiresAt: number; promise: Promise<unknown> }
  >());

function getGatewayUrl(): string {
  const configured = process.env.LEMMY_GATEWAY_URL?.trim();
  if (!configured) return DEFAULT_GATEWAY;
  return configured.replace(/\/+$/, "");
}

async function fetchJsonWithRetry<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<T> {
  const firstTimeout = Math.min(timeoutMs, 4_500);
  const retryTimeout = Math.min(timeoutMs, 6_500);
  const timeouts = [firstTimeout, retryTimeout];

  let lastError: unknown;
  for (let attempt = 0; attempt < timeouts.length; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeouts[attempt]);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
      });

      if (!res.ok) {
        const retryableStatus =
          res.status === 502 || res.status === 503 || res.status === 504;
        if (retryableStatus && attempt === 0) {
          await res.body?.cancel?.();
          continue;
        }
        throw new Error(`Upstream API returned ${res.status}`);
      }

      return (await res.json()) as T;
    } catch (err) {
      lastError = err;
      const isNonRetryableHttp =
        err instanceof Error &&
        err.message.startsWith("Upstream API returned ") &&
        !/Upstream API returned (502|503|504)$/.test(err.message);
      if (isNonRetryableHttp || attempt === timeouts.length - 1) {
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

async function fetchLemmy<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  revalidateSeconds = 30
): Promise<T> {
  const url = new URL(`${getGatewayUrl()}/api/v3/${path.replace(/^\//, "")}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const cacheKey = url.toString();
  const now = Date.now();
  if (revalidateSeconds > 0) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.promise as Promise<T>;
    }
  }

  const promise = fetchJsonWithRetry<T>(
    cacheKey,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "Citrusfeed/1.0 (Read-Only Web Client)",
      },
      ...(revalidateSeconds > 0
        ? { next: { revalidate: revalidateSeconds } }
        : { cache: "no-store" as const }),
    },
    10_000
  ).catch((err) => {
    responseCache.delete(cacheKey);
    throw err;
  });

  if (revalidateSeconds > 0) {
    if (responseCache.size > 120) {
      const oldestKey = responseCache.keys().next().value;
      if (oldestKey) responseCache.delete(oldestKey);
    }
    responseCache.set(cacheKey, {
      expiresAt: now + revalidateSeconds * 1000,
      promise,
    });
  }

  return promise;
}

export function resolveLemmySort(
  sort: FeedSort = "Hot",
  topPeriod: TopPeriod = "TopDay"
): string {
  if (sort === "New") return "New";
  if (sort === "Top") return topPeriod;
  return "Hot";
}

/**
 * Awaits a promise up to `timeoutMs` without aborting the underlying work
 * (so in-memory `responseCache` promises keep warming cleanly for follow-up client fetches).
 */
export async function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T | undefined> {
  const safePromise = promise.then(
    (value) => value,
    () => undefined
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      safePromise,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface RawPostListResponse {
  posts: RawLemmyPostView[];
  next_page?: string;
}

export interface ClientAuthContext {
  jwt: string;
  instanceHost: string;
  platform?: FediversePlatform;
}

async function isPieFedAuth(auth?: ClientAuthContext): Promise<boolean> {
  if (!auth?.instanceHost) return false;
  if (auth.platform) return auth.platform === "piefed";
  return (await detectInstancePlatform(auth.instanceHost)) === "piefed";
}

function parseSlugHost(slug?: string): string | undefined {
  if (!slug || !slug.includes("~")) return undefined;
  return slug.split("~")[1]?.trim().toLowerCase() || undefined;
}

function parseInstanceSearchQuery(
  rawQuery: string
): { host: string; keyword?: string } | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (isAllowedInstanceHost(host)) {
        return { host };
      }
    }
  } catch {
    // Ignore malformed URLs
  }

  const hostKeywordMatch = trimmed.match(
    /^@?([a-z0-9.-]+\.[a-z]{2,63})(?:\s+(.+))?$/i
  );
  if (hostKeywordMatch) {
    const host = hostKeywordMatch[1].toLowerCase();
    const keyword = hostKeywordMatch[2]?.trim() || undefined;
    if (isAllowedInstanceHost(host) && !isLikelyNonFediverseHost(host)) {
      return { host, keyword };
    }
  }
  return null;
}

export async function getFeedPosts(options: {
  listing?: FeedListing;
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  communitySlug?: string;
  pageCursor?: string;
  limit?: number;
  includeNsfw?: boolean;
  auth?: ClientAuthContext;
}): Promise<FeedPage> {
  const {
    listing = "Popular",
    sort = "Hot",
    topPeriod = "TopDay",
    communitySlug,
    pageCursor,
    limit = 20,
    includeNsfw = false,
    auth,
  } = options;

  if (await isPieFedAuth(auth)) {
    const pfFeed = await getPieFedFeedPosts({
      listing,
      sort,
      topPeriod,
      communitySlug,
      pageCursor,
      limit,
      includeNsfw,
      auth,
    });
    if (pfFeed.posts.length > 0 || !communitySlug) {
      return pfFeed;
    }
    const remoteHost = parseSlugHost(communitySlug);
    if (
      remoteHost &&
      remoteHost !== auth?.instanceHost.toLowerCase() &&
      isAllowedInstanceHost(remoteHost)
    ) {
      const targetPlatform = await detectInstancePlatform(remoteHost);
      if (targetPlatform === "lemmy") {
        // Fallback to direct Lemmy community feed when PieFed instance hasn't federated it yet
        const commShort = stripDomain(resolveCommunityParam(communitySlug));
        const res = await fetch(
          `https://${remoteHost}/api/v3/post/list?type_=All&sort=${encodeURIComponent(
            resolveLemmySort(sort, topPeriod)
          )}&community_name=${encodeURIComponent(commShort)}&show_nsfw=${
            includeNsfw ? "true" : "false"
          }&limit=${limit}`,
          { signal: AbortSignal.timeout(6_000) }
        ).catch(() => null);
        if (res?.ok) {
          const json = (await res.json()) as RawPostListResponse;
          return {
            posts: (json.posts ?? [])
              .filter(
                (p) =>
                  !p.post.removed &&
                  !p.post.deleted &&
                  (includeNsfw || (!p.post.nsfw && !p.community.nsfw))
              )
              .map((p) => normalizePost(p, remoteHost)),
            nextPage: json.next_page,
          };
        }
      }
    }
    return pfFeed;
  }

  const communityName = communitySlug
    ? resolveCommunityParam(communitySlug)
    : undefined;

  const sourceHost = auth?.instanceHost ?? extractHost(getGatewayUrl());
  const showNsfwParam = includeNsfw ? "true" : "false";
  const allowPost = (p: RawLemmyPostView) =>
    !p.post.removed &&
    !p.post.deleted &&
    (includeNsfw || (!p.post.nsfw && !p.community.nsfw));

  if (listing === "Subscribed" && auth && !communityName) {
    const data = await fetchWithAuthOrGateway<RawPostListResponse>(
      "post/list",
      {
        type_: "Subscribed",
        sort: resolveLemmySort(sort, topPeriod),
        show_nsfw: showNsfwParam,
        page_cursor: pageCursor,
        limit,
      },
      auth,
      30,
      10_000
    );
    return {
      posts: (data.posts ?? [])
        .filter(allowPost)
        .map((p) => normalizePost(p, sourceHost)),
      nextPage: data.next_page,
    };
  }

  try {
    const data = await fetchWithAuthOrGateway<RawPostListResponse>(
      "post/list",
      {
        type_: communityName
          ? "All"
          : listing === "Popular"
            ? !auth || auth.instanceHost === "lemmy.world"
              ? "Local"
              : "All"
            : "All",
        sort: resolveLemmySort(sort, topPeriod),
        community_name: communityName,
        show_nsfw: showNsfwParam,
        page_cursor: pageCursor,
        limit,
      },
      auth,
      30,
      10_000
    );

    const posts = (data.posts ?? [])
      .filter(allowPost)
      .map((p) => normalizePost(p, sourceHost));

    if (posts.length > 0 || !communitySlug) {
      return {
        posts,
        nextPage: data.next_page,
      };
    }
  } catch (err) {
    const remoteHost = parseSlugHost(communitySlug);
    if (!remoteHost || !isAllowedInstanceHost(remoteHost)) {
      throw err;
    }
  }

  // Fallback directly to origin PieFed/Lemmy instance when gateway/home instance lacks posts
  const remoteHost = parseSlugHost(communitySlug);
  if (remoteHost && isAllowedInstanceHost(remoteHost)) {
    const targetPlatform = await detectInstancePlatform(remoteHost);
    if (targetPlatform === "piefed") {
      return getPieFedFeedPosts({
        listing: "All",
        sort,
        topPeriod,
        communitySlug: stripDomain(resolveCommunityParam(communitySlug!)),
        pageCursor,
        limit,
        includeNsfw,
        host: remoteHost,
      });
    }
  }

  return { posts: [] };
}

type TopicCursorMap = Record<string, string | null>;

function encodeTopicCursors(map: TopicCursorMap): string | undefined {
  const hasMore = Object.values(map).some((v) => v !== null);
  if (!hasMore) return undefined;
  return Buffer.from(JSON.stringify(map), "utf8").toString("base64url");
}

function decodeTopicCursors(cursor?: string): TopicCursorMap | undefined {
  if (!cursor) return undefined;
  try {
    const json = Buffer.from(cursor, "base64url").toString("utf8");
    return JSON.parse(json) as TopicCursorMap;
  } catch {
    return undefined;
  }
}

function sortMergedPosts(posts: FeedPost[], sort: FeedSort): FeedPost[] {
  if (sort === "New") {
    return posts.sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    );
  }
  if (sort === "Top") {
    return posts.sort((a, b) => b.score - a.score);
  }
  // Hot: rank by score weighted with recency decay
  const now = Date.now();
  const hotScore = (p: FeedPost) => {
    const ageHours = Math.max(
      1,
      (now - new Date(p.publishedAt).getTime()) / 3_600_000
    );
    return (p.score + 1) / Math.pow(ageHours + 2, 1.35);
  };
  return posts.sort((a, b) => hotScore(b) - hotScore(a));
}

export async function getTopicFeed(options: {
  topicSlug: string;
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  pageCursor?: string;
  includeNsfw?: boolean;
  auth?: ClientAuthContext;
}): Promise<FeedPage> {
  if (options.auth && (await isPieFedAuth(options.auth))) {
    return getPieFedTopicFeed({
      ...options,
      auth: options.auth,
    });
  }

  const topic = findTopicBySlug(options.topicSlug);
  if (!topic) {
    return { posts: [] };
  }

  const sort = options.sort ?? "Hot";
  const topPeriod = options.topPeriod ?? "TopDay";
  const includeNsfw = options.includeNsfw === true;
  const sourceHost = options.auth?.instanceHost ?? extractHost(getGatewayUrl());
  const prevCursors = decodeTopicCursors(options.pageCursor);
  const nextCursors: TopicCursorMap = {};

  const communitiesToFetch = topic.communities.slice(0, 4);
  const results = await Promise.allSettled(
    communitiesToFetch.map(async (c) => {
      if (prevCursors && prevCursors[c.lemmyName] === null) {
        return { lemmyName: c.lemmyName, posts: [], next_page: null };
      }
      const res = await fetchWithAuthOrGateway<RawPostListResponse>(
        "post/list",
        {
          type_: "All",
          sort: resolveLemmySort(sort, topPeriod),
          community_name: c.lemmyName,
          show_nsfw: includeNsfw ? "true" : "false",
          page_cursor: prevCursors?.[c.lemmyName] ?? undefined,
          limit: 8,
        },
        options.auth,
        30,
        10_000
      );
      return {
        lemmyName: c.lemmyName,
        posts: res.posts ?? [],
        next_page: res.next_page ?? null,
      };
    })
  );

  const seen = new Set<number>();
  const merged: FeedPost[] = [];

  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    nextCursors[r.value.lemmyName] = r.value.next_page;
    for (const raw of r.value.posts) {
      if (raw.post.removed || raw.post.deleted) continue;
      if (!includeNsfw && (raw.post.nsfw || raw.community.nsfw)) continue;
      if (seen.has(raw.post.id)) continue;
      seen.add(raw.post.id);
      merged.push(normalizePost(raw, sourceHost));
    }
  }

  return {
    posts: sortMergedPosts(merged, sort),
    nextPage: encodeTopicCursors(nextCursors),
  };
}

interface RawPostResponse {
  post_view: RawLemmyPostView;
  community_view: RawLemmyCommunityView;
}

interface RawCommentListResponse {
  comments: RawLemmyCommentView[];
}

export async function getPostDetail(options: {
  postId: number;
  commentSort?: CommentSort;
  host?: string;
  apId?: string;
  auth?: ClientAuthContext;
}): Promise<PostDetailData> {
  const { postId, commentSort = "Top", host, apId, auth } = options;
  const gatewayHost = extractHost(getGatewayUrl());
  const cleanTargetHost = host?.trim().toLowerCase();

  const fetchDirectOriginPost = async (
    originHost: string
  ): Promise<PostDetailData | null> => {
    if (!isAllowedInstanceHost(originHost)) return null;
    const targetPlatform = await detectInstancePlatform(originHost);
    if (targetPlatform === "piefed") {
      return getPieFedPostDetail({
        postId,
        commentSort,
        host: originHost,
        auth,
      });
    }
    const [postRes, commentRes] = await Promise.all([
      fetchJsonWithRetry<RawPostResponse>(
        `https://${originHost}/api/v3/post?id=${postId}`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
        },
        8_000
      ),
      fetchJsonWithRetry<RawCommentListResponse>(
        `https://${originHost}/api/v3/comment/list?post_id=${postId}&sort=${encodeURIComponent(
          commentSort
        )}&max_depth=8&limit=150`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
        },
        8_000
      ),
    ]);
    return {
      post: normalizePost(postRes.post_view, originHost),
      community: normalizeCommunity(postRes.community_view),
      comments: buildCommentTree(commentRes.comments ?? [], originHost),
    };
  };

  if (auth && (await isPieFedAuth(auth))) {
    if (!cleanTargetHost || cleanTargetHost === auth.instanceHost.toLowerCase()) {
      return getPieFedPostDetail({ postId, commentSort, auth });
    }
    if (apId) {
      const localId = await resolvePieFedLocalObjectId({
        instanceHost: auth.instanceHost,
        jwt: auth.jwt,
        kind: "post",
        apId,
      });
      if (localId) {
        return getPieFedPostDetail({ postId: localId, commentSort, auth });
      }
    }
    const direct = await fetchDirectOriginPost(cleanTargetHost).catch(() => null);
    if (direct) return direct;
    return getPieFedPostDetail({ postId, commentSort, auth });
  }

  const fetchAuthenticatedPostDetail = async (
    targetPostId: number,
    userAuth: ClientAuthContext
  ): Promise<PostDetailData> => {
    const [postRes, commentRes] = await Promise.all([
      fetchWithAuthOrGateway<RawPostResponse>(
        "post",
        { id: targetPostId },
        userAuth,
        0,
        10_000
      ),
      fetchWithAuthOrGateway<RawCommentListResponse>(
        "comment/list",
        {
          post_id: targetPostId,
          sort: commentSort,
          max_depth: 8,
          limit: 150,
        },
        userAuth,
        0,
        10_000
      ),
    ]);

    return {
      post: normalizePost(postRes.post_view, userAuth.instanceHost),
      community: normalizeCommunity(postRes.community_view),
      comments: buildCommentTree(
        commentRes.comments ?? [],
        userAuth.instanceHost
      ),
    };
  };

  // If a remote origin host (e.g. piefed.social) is passed for an unfederated post,
  // try resolving via AP ID on the user's home instance first, then fetch directly from origin.
  if (
    cleanTargetHost &&
    cleanTargetHost !== (auth?.instanceHost.toLowerCase() ?? gatewayHost)
  ) {
    if (auth && apId) {
      try {
        const resolved = await fetchWithAuthOrGateway<{
          post?: { post?: { id: number } };
        }>("resolve_object", { q: apId }, auth, 0, 7_000);
        const localPostId = resolved.post?.post?.id;
        if (typeof localPostId === "number" && localPostId > 0) {
          return await fetchAuthenticatedPostDetail(localPostId, auth);
        }
      } catch {
        // Fall through to direct origin fetch below
      }
    }

    const direct = await fetchDirectOriginPost(cleanTargetHost).catch(() => null);
    if (direct) return direct;
  }

  if (auth) {
    try {
      return await fetchAuthenticatedPostDetail(postId, auth);
    } catch {
      // Cross-instance post links might reference a gateway post ID; resolve via ap_id on home host first
      try {
        const gatewayPost = await fetchLemmy<RawPostResponse>(
          "post",
          { id: postId },
          0
        );
        const fallbackApId = apId ?? gatewayPost.post_view?.post?.ap_id;
        if (fallbackApId) {
          const resolved = await fetchWithAuthOrGateway<{
            post?: { post?: { id: number } };
          }>("resolve_object", { q: fallbackApId }, auth, 0, 8_000);
          const localPostId = resolved.post?.post?.id;
          if (typeof localPostId === "number" && localPostId > 0) {
            return await fetchAuthenticatedPostDetail(localPostId, auth);
          }
        }
      } catch {
        // Fall back to unauthenticated gateway below if home host cannot resolve post
      }
    }
  }

  const [postRes, commentRes] = await Promise.all([
    fetchLemmy<RawPostResponse>("post", { id: postId }, 30),
    fetchLemmy<RawCommentListResponse>(
      "comment/list",
      {
        post_id: postId,
        sort: commentSort,
        max_depth: 8,
        limit: 150,
      },
      30
    ),
  ]);

  return {
    post: normalizePost(postRes.post_view, gatewayHost),
    community: normalizeCommunity(postRes.community_view),
    comments: buildCommentTree(commentRes.comments ?? [], gatewayHost),
  };
}

interface RawCommunityResponse {
  community_view: RawLemmyCommunityView;
}

export async function getCommunityDetail(
  slug: string,
  auth?: ClientAuthContext
): Promise<CleanCommunity> {
  const remoteHost = parseSlugHost(slug);
  if (auth && (await isPieFedAuth(auth))) {
    try {
      return await getPieFedCommunityDetail({ slug, auth });
    } catch (err) {
      if (remoteHost && isAllowedInstanceHost(remoteHost)) {
        const targetPlatform = await detectInstancePlatform(remoteHost);
        if (targetPlatform === "piefed") {
          return getPieFedCommunityDetail({ slug, host: remoteHost });
        }
      }
      throw err;
    }
  }

  const communityName = resolveCommunityParam(slug);
  try {
    const res = await fetchWithAuthOrGateway<RawCommunityResponse>(
      "community",
      { name: communityName },
      auth,
      60,
      8_000
    );
    if (res.community_view) {
      return normalizeCommunity(res.community_view);
    }
  } catch (err) {
    if (!remoteHost || !isAllowedInstanceHost(remoteHost)) {
      throw err;
    }
  }

  if (remoteHost && isAllowedInstanceHost(remoteHost)) {
    const targetPlatform = await detectInstancePlatform(remoteHost);
    if (targetPlatform === "piefed") {
      return getPieFedCommunityDetail({ slug, host: remoteHost });
    }
    const shortName = stripDomain(communityName);
    const directRes = await fetchJsonWithRetry<Partial<RawCommunityResponse>>(
      `https://${remoteHost}/api/v3/community?name=${encodeURIComponent(shortName)}`,
      { method: "GET", headers: { Accept: "application/json" } },
      6_000
    );
    if (directRes.community_view) {
      return normalizeCommunity(directRes.community_view);
    }
  }

  throw new Error("Community unavailable");
}

interface RawListCommunitiesResponse {
  communities: RawLemmyCommunityView[];
}

export async function getPopularCommunities(
  limit = 12,
  auth?: ClientAuthContext
): Promise<CleanCommunity[]> {
  if (auth && (await isPieFedAuth(auth))) {
    return getPieFedPopularCommunities({ auth, limit });
  }
  const fetchLimit = Math.min(50, Math.max(limit * 2, 30));
  const res = await fetchLemmy<RawListCommunitiesResponse>(
    "community/list",
    { type_: "All", sort: "TopWeek", limit: fetchLimit },
    120
  );
  const normalized = (res.communities ?? [])
    .filter((c) => !c.community.nsfw && !c.community.removed && !c.community.deleted)
    .map(normalizeCommunity);

  return dedupeCommunitiesByName(normalized).slice(0, limit);
}

export interface OnboardingCommunityItem {
  slug: string;
  name: string;
  handle: string;
  label: string;
  lemmyName: string;
  tagline: string;
  subscribers: number;
  activeWeek: number;
  icon?: string;
}

export interface OnboardingTopicGroup {
  slug: string;
  title: string;
  icon: string;
  communities: OnboardingCommunityItem[];
}

async function loadOnboardingTopicGroup(
  topic: (typeof TOPIC_CATEGORIES)[number],
  fetchLive: boolean,
  maxKeywords: number
): Promise<OnboardingTopicGroup> {
  const cacheKey = `onboarding-topic:${topic.slug}:${fetchLive ? maxKeywords : 0}`;
  const now = Date.now();
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.promise as Promise<OnboardingTopicGroup>;
  }

  const promise = (async (): Promise<OnboardingTopicGroup> => {
    const itemsByKey = new Map<string, OnboardingCommunityItem>();

    if (fetchLive && maxKeywords > 0) {
      const discovery = TOPIC_DISCOVERY_KEYWORDS[topic.slug] ?? {
        keywords: [topic.slug],
      };
      const excludeSet = new Set(
        (discovery.excludeNames ?? []).map((n) => n.toLowerCase())
      );
      const minSubs = discovery.minSubs ?? 200;
      const keywordsToQuery = discovery.keywords.slice(0, maxKeywords);

      const searchResults = await Promise.allSettled(
        keywordsToQuery.map((kw) =>
          fetchLemmy<RawSearchResponse>(
            "search",
            {
              q: kw,
              type_: "Communities",
              sort: "TopAll",
              limit: 12,
            },
            300
          )
        )
      );

      const discovered = new Map<string, CleanCommunity>();
      for (const r of searchResults) {
        if (r.status !== "fulfilled") continue;
        for (const raw of r.value.communities ?? []) {
          if (
            raw.community.nsfw ||
            raw.community.removed ||
            raw.community.deleted
          ) {
            continue;
          }
          const norm = normalizeCommunity(raw);
          const nameKey = norm.name.toLowerCase();
          if (excludeSet.has(nameKey)) continue;
          if (norm.subscribers < minSubs) continue;
          if ((norm.activeWeek ?? 0) < 1 && norm.postsCount < 20) continue;

          const existing = discovered.get(nameKey);
          if (!existing || norm.subscribers > existing.subscribers) {
            discovered.set(nameKey, norm);
          }
        }
      }

      for (const norm of discovered.values()) {
        const cleanDesc = norm.description
          ?.replace(/[#*_`>\[\]]/g, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 95);

        itemsByKey.set(norm.name.toLowerCase(), {
          slug: norm.slug,
          name: norm.name,
          handle: norm.handle,
          label: norm.title,
          lemmyName: norm.sourceAddress.replace(/^!/, ""),
          tagline: cleanDesc || norm.title,
          subscribers: norm.subscribers,
          activeWeek: norm.activeWeek ?? 0,
          icon: norm.icon,
        });
      }
    }

    for (const seed of topic.communities) {
      const key = seed.name.toLowerCase();
      if (!itemsByKey.has(key)) {
        itemsByKey.set(key, {
          slug: seed.slug,
          name: seed.name,
          handle: `c/${seed.name}`,
          label: seed.label,
          lemmyName: seed.lemmyName,
          tagline: seed.tagline,
          subscribers: 1000,
          activeWeek: 10,
        });
      }
    }

    const items = Array.from(itemsByKey.values())
      .sort(
        (a, b) =>
          b.activeWeek * 15 +
          b.subscribers -
          (a.activeWeek * 15 + a.subscribers)
      )
      .slice(0, 12);

    return {
      slug: topic.slug,
      title: topic.title,
      icon: topic.icon,
      communities: items,
    };
  })();

  if (responseCache.size > 150) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(cacheKey, {
    expiresAt: now + 300_000,
    promise,
  });

  return promise;
}

export async function getOnboardingCommunities(
  topicSlugs?: string[]
): Promise<OnboardingTopicGroup[]> {
  const targetTopics =
    topicSlugs && topicSlugs.length > 0
      ? TOPIC_CATEGORIES.filter((t) => topicSlugs.includes(t.slug))
      : TOPIC_CATEGORIES;

  // Bound upstream search fan-out to stay well below Cloudflare Free Tier CPU limits
  const maxLiveTopics = 4;
  const maxKeywords = targetTopics.length <= 2 ? 2 : 1;

  return Promise.all(
    targetTopics.map((topic, idx) =>
      loadOnboardingTopicGroup(topic, idx < maxLiveTopics, maxKeywords)
    )
  );
}

interface RawSearchResponse {
  posts?: RawLemmyPostView[];
  communities?: RawLemmyCommunityView[];
}

function authCacheFingerprint(jwt: string): string {
  return createHash("sha256").update(jwt).digest("hex").slice(0, 16);
}

export function invalidateAuthReadCache(jwt?: string): void {
  if (!jwt) return;
  const prefix = `auth:${authCacheFingerprint(jwt)}:`;
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

async function fetchWithAuthOrGateway<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  auth?: { jwt: string; instanceHost: string },
  revalidateSeconds = 30,
  timeoutMs = 12_000
): Promise<T> {
  if (!auth) {
    return fetchLemmy<T>(path, params, revalidateSeconds);
  }

  const url = new URL(`https://${auth.instanceHost}/api/v3/${path.replace(/^\//, "")}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const fullUrl = url.toString();
  const cacheKey = `auth:${authCacheFingerprint(auth.jwt)}:${fullUrl}`;
  const now = Date.now();
  if (revalidateSeconds > 0) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.promise as Promise<T>;
    }
  }

  const promise = fetchJsonWithRetry<T>(
    fullUrl,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${auth.jwt}`,
        "User-Agent": "Citrusfeed/1.0 (Lemmy Web Client)",
      },
      cache: "no-store",
    },
    timeoutMs
  ).catch((err) => {
    responseCache.delete(cacheKey);
    throw err;
  });

  if (revalidateSeconds > 0) {
    if (responseCache.size > 150) {
      const oldestKey = responseCache.keys().next().value;
      if (oldestKey) responseCache.delete(oldestKey);
    }
    responseCache.set(cacheKey, {
      expiresAt: now + revalidateSeconds * 1000,
      promise,
    });
  }

  return promise;
}

async function fetchDirectCommunityNormalized(
  name: string,
  host: string,
  auth?: ClientAuthContext
): Promise<CleanCommunity | null> {
  const isLocalOrIp =
    host === "localhost" ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
    host.includes(":");
  if (isLocalOrIp || !isAllowedInstanceHost(host)) return null;

  const hostPlatform = await detectInstancePlatform(host);
  if (hostPlatform === "piefed") {
    return getPieFedCommunityDetail({
      slug: `${name}~${host}`,
      host,
    }).catch(() => null);
  }

  const qualified = `${name}@${host}`;
  try {
    const res = await fetchWithAuthOrGateway<RawCommunityResponse>(
      "community",
      { name: qualified },
      auth,
      60,
      6_000
    );
    if (res.community_view) return normalizeCommunity(res.community_view);
  } catch {
    // Fallback to querying the origin host directly when gateway has not federated it yet
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  try {
    const res = await fetch(
      `https://${host}/api/v3/community?name=${encodeURIComponent(name)}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "Citrusfeed/1.0 (Lemmy Web Client)",
        },
        signal: controller.signal,
        next: { revalidate: 60 },
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RawCommunityResponse>;
    return data.community_view ? normalizeCommunity(data.community_view) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type SearchMode = "all" | "communities" | "posts";

export async function searchAll(options: {
  query: string;
  mode?: SearchMode;
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  page?: number;
  limit?: number;
  includeNsfw?: boolean;
  auth?: ClientAuthContext;
}): Promise<SearchData> {
  const q = options.query.trim();
  if (!q) return { posts: [], communities: [] };

  const mode: SearchMode = options.mode ?? "all";
  const includeNsfw = options.includeNsfw === true;
  const parsedCommunity = parseCommunitySearchQuery(q);
  const parsedInstance = !parsedCommunity ? parseInstanceSearchQuery(q) : null;

  if (options.auth && (await isPieFedAuth(options.auth))) {
    if (parsedInstance && !isLikelyNonFediverseHost(parsedInstance.host)) {
      const targetPlatform = await detectInstancePlatform(parsedInstance.host);
      if (targetPlatform === "piefed") {
        if (parsedInstance.keyword) {
          return searchPieFedAll({
            query: parsedInstance.keyword,
            mode,
            sort: options.sort,
            topPeriod: options.topPeriod,
            page: options.page,
            includeNsfw,
            host: parsedInstance.host,
          });
        }
        const [pfComms, pfFeed] = await Promise.all([
          mode !== "posts"
            ? getPieFedPopularCommunities({
                host: parsedInstance.host,
                type_: "Local",
                limit: 20,
                includeNsfw,
              })
            : Promise.resolve([]),
          mode !== "communities"
            ? getPieFedFeedPosts({
                listing: "Popular",
                sort: options.sort ?? "Hot",
                topPeriod: options.topPeriod,
                limit: 15,
                includeNsfw,
                host: parsedInstance.host,
              })
            : Promise.resolve({ posts: [] }),
        ]);
        return { communities: pfComms, posts: pfFeed.posts };
      }
    }

    const pfResults = await searchPieFedAll({
      query: q,
      mode,
      sort: options.sort,
      topPeriod: options.topPeriod,
      page: options.page,
      includeNsfw,
      auth: options.auth,
    });

    if (
      parsedCommunity?.host &&
      parsedCommunity.host !== options.auth.instanceHost.toLowerCase() &&
      mode !== "posts"
    ) {
      const direct = await fetchDirectCommunityNormalized(
        parsedCommunity.name,
        parsedCommunity.host,
        options.auth
      );
      if (direct && (includeNsfw || !direct.nsfw)) {
        const filtered = pfResults.communities.filter(
          (c) => c.slug.toLowerCase() !== direct.slug.toLowerCase()
        );
        pfResults.communities = [direct, ...filtered];
      }
    }
    return pfResults;
  }

  const lemmySort =
    options.sort === "New"
      ? "New"
      : options.sort === "Top"
        ? options.topPeriod ?? "TopMonth"
        : "Active";

  const searchKeyword = parsedCommunity ? parsedCommunity.name : q;
  const targetHost = parsedCommunity?.host;

  const instanceTargetPlatform =
    parsedInstance && !isLikelyNonFediverseHost(parsedInstance.host)
      ? await detectInstancePlatform(parsedInstance.host)
      : null;
  const isPieFedInstanceQuery =
    Boolean(parsedInstance) && instanceTargetPlatform === "piefed";

  const wantCommunities = mode === "all" || mode === "communities";
  const wantPosts = mode === "all" || mode === "posts";

  // Run community searches across TopAll, Active, and New so all related communities are surfaced
  // (Skip noisy home-instance text search when querying a specific PieFed server domain directly)
  const skipHomeTextSearch = isPieFedInstanceQuery;

  const topCommunitiesPromise =
    wantCommunities && !skipHomeTextSearch
      ? fetchWithAuthOrGateway<RawSearchResponse>(
          "search",
          {
            q: searchKeyword,
            type_: "Communities",
            sort: "TopAll",
            show_nsfw: includeNsfw ? "true" : "false",
            page: options.page ?? 1,
            limit: 20,
          },
          options.auth,
          45,
          8_000
        )
      : Promise.resolve({ communities: [] } as RawSearchResponse);

  const activeCommunitiesPromise =
    wantCommunities && !skipHomeTextSearch
      ? fetchWithAuthOrGateway<RawSearchResponse>(
          "search",
          {
            q: searchKeyword,
            type_: "Communities",
            sort: "Active",
            show_nsfw: includeNsfw ? "true" : "false",
            page: options.page ?? 1,
            limit: 20,
          },
          options.auth,
          45,
          8_000
        )
      : Promise.resolve({ communities: [] } as RawSearchResponse);

  const newCommunitiesPromise =
    wantCommunities && !skipHomeTextSearch
      ? fetchWithAuthOrGateway<RawSearchResponse>(
          "search",
          {
            q: searchKeyword,
            type_: "Communities",
            sort: "New",
            show_nsfw: includeNsfw ? "true" : "false",
            page: options.page ?? 1,
            limit: 20,
          },
          options.auth,
          45,
          8_000
        )
      : Promise.resolve({ communities: [] } as RawSearchResponse);

  const directCommunityPromise =
    wantCommunities && targetHost && targetHost !== "lemmynsfw.com"
      ? fetchDirectCommunityNormalized(
          parsedCommunity.name,
          targetHost,
          options.auth
        )
      : Promise.resolve(null);

  const postsSearchPromise =
    wantPosts && !skipHomeTextSearch
      ? fetchWithAuthOrGateway<RawSearchResponse>(
          "search",
          {
            q: searchKeyword,
            type_: "Posts",
            sort: lemmySort,
            show_nsfw: includeNsfw ? "true" : "false",
            page: options.page ?? 1,
            limit: options.limit ?? 20,
          },
          options.auth,
          30,
          15_000
        )
      : Promise.resolve({ posts: [] } as RawSearchResponse);

  const directPostsPromise =
    wantPosts && targetHost && targetHost !== "lemmynsfw.com"
      ? (async (): Promise<FeedPost[]> => {
          const targetPlatform = await detectInstancePlatform(targetHost);
          if (targetPlatform === "piefed") {
            const pageRes = await getPieFedFeedPosts({
              listing: "All",
              sort: options.sort ?? "Hot",
              topPeriod: options.topPeriod,
              communitySlug: parsedCommunity.name,
              limit: 15,
              includeNsfw,
              host: targetHost,
            });
            return pageRes.posts;
          }
          const res = await fetchWithAuthOrGateway<RawPostListResponse>(
            "post/list",
            {
              type_: "All",
              community_name: `${parsedCommunity.name}@${targetHost}`,
              sort: resolveLemmySort(options.sort ?? "Hot", options.topPeriod),
              show_nsfw: includeNsfw ? "true" : "false",
              limit: 15,
            },
            options.auth,
            30,
            8_000
          );
          const src = options.auth?.instanceHost ?? extractHost(getGatewayUrl());
          return (res.posts ?? [])
            .filter(
              (p) =>
                !p.post.removed &&
                !p.post.deleted &&
                (includeNsfw || (!p.post.nsfw && !p.community.nsfw))
            )
            .map((p) => normalizePost(p, src));
        })()
      : Promise.resolve([] as FeedPost[]);

  // Direct PieFed instance search when user enters e.g. `piefed.social`, `piefed.zip`, or `custompiefed.org linux`
  const pieFedInstanceSearchPromise: Promise<SearchData | null> = (async () => {
    if (isPieFedInstanceQuery && parsedInstance) {
      if (parsedInstance.keyword) {
        return searchPieFedAll({
          query: parsedInstance.keyword,
          mode,
          sort: options.sort,
          topPeriod: options.topPeriod,
          page: options.page,
          includeNsfw,
          host: parsedInstance.host,
        });
      }
      const [pfComms, pfFeed] = await Promise.all([
        wantCommunities
          ? getPieFedPopularCommunities({
              host: parsedInstance.host,
              type_: "Local",
              limit: 20,
              includeNsfw,
            })
          : Promise.resolve([]),
        wantPosts
          ? getPieFedFeedPosts({
              listing: "Popular",
              sort: options.sort ?? "Hot",
              topPeriod: options.topPeriod,
              limit: 15,
              includeNsfw,
              host: parsedInstance.host,
            })
          : Promise.resolve({ posts: [] }),
      ]);
      return { communities: pfComms, posts: pfFeed.posts };
    }

    if (wantCommunities && /^piefed$/i.test(q)) {
      const pfComms = await getPieFedPopularCommunities({
        host: "piefed.social",
        type_: "Local",
        limit: 10,
        includeNsfw,
      }).catch(() => []);
      return { communities: pfComms, posts: [] };
    }

    return null;
  })();

  const [
    topCommRes,
    activeCommRes,
    newCommRes,
    directCommunityRes,
    postsSearchRes,
    directPostsRes,
    pieFedSearchRes,
  ] = await Promise.allSettled([
    topCommunitiesPromise,
    activeCommunitiesPromise,
    newCommunitiesPromise,
    directCommunityPromise,
    postsSearchPromise,
    directPostsPromise,
    pieFedInstanceSearchPromise,
  ]);

  let communities: CleanCommunity[] = [];
  if (wantCommunities) {
    const directCommunityRaw =
      directCommunityRes.status === "fulfilled"
        ? directCommunityRes.value
        : null;
    const directCommunity =
      directCommunityRaw &&
      (includeNsfw || !directCommunityRaw.nsfw) &&
      !directCommunityRaw.sourceAddress.endsWith("@lemmynsfw.com")
        ? directCommunityRaw
        : null;

    const rawCommunities = [
      ...(topCommRes.status === "fulfilled"
        ? topCommRes.value.communities ?? []
        : []),
      ...(activeCommRes.status === "fulfilled"
        ? activeCommRes.value.communities ?? []
        : []),
      ...(newCommRes.status === "fulfilled"
        ? newCommRes.value.communities ?? []
        : []),
    ];

    const normalizedCommunities = [
      ...(pieFedSearchRes.status === "fulfilled" && pieFedSearchRes.value
        ? pieFedSearchRes.value.communities
        : []),
      ...rawCommunities
        .filter((c) => {
          if (c.community.removed || c.community.deleted) return false;
          if (!includeNsfw && c.community.nsfw) return false;
          const host = extractHost(c.community.actor_id);
          if (host === "lemmynsfw.com") return false;
          return true;
        })
        .map(normalizeCommunity),
    ];

    // Filter out dormant (<= 1 active/mo) communities unless no active results match
    const activeFiltered = normalizedCommunities.filter(
      (c) => !isDormantForSearch(c)
    );
    const dedupedAll = dedupeCommunitiesByName(
      activeFiltered.length > 0 ? activeFiltered : normalizedCommunities
    );

    const dedupedRest = isPieFedInstanceQuery
      ? dedupedAll
      : rankSearchCommunities(
          dedupedAll.filter(
            (c) =>
              !directCommunity ||
              c.name.toLowerCase() !== directCommunity.name.toLowerCase()
          ),
          searchKeyword
        );

    communities = directCommunity
      ? [
          directCommunity,
          ...dedupedRest.filter(
            (c) => c.slug.toLowerCase() !== directCommunity.slug.toLowerCase()
          ),
        ]
      : dedupedRest;
  }

  const posts: FeedPost[] = [];
  if (wantPosts) {
    const seenKeys = new Set<string>();
    const gatewaySourceHost =
      options.auth?.instanceHost ?? extractHost(getGatewayUrl());

    const pushPost = (fp: FeedPost) => {
      if (!includeNsfw && fp.nsfw) return;
      if (fp.sourceHost === "lemmynsfw.com") return;
      const key = fp.apId ? `ap:${fp.apId}` : `id:${fp.sourceHost ?? ""}:${fp.id}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      posts.push(fp);
    };

    if (directPostsRes.status === "fulfilled") {
      for (const fp of directPostsRes.value) pushPost(fp);
    }
    if (pieFedSearchRes.status === "fulfilled" && pieFedSearchRes.value) {
      for (const fp of pieFedSearchRes.value.posts) pushPost(fp);
    }
    if (postsSearchRes.status === "fulfilled") {
      for (const p of postsSearchRes.value.posts ?? []) {
        if (p.post.removed || p.post.deleted) continue;
        if (!includeNsfw && (p.post.nsfw || p.community.nsfw)) continue;
        if (extractHost(p.community.actor_id) === "lemmynsfw.com") continue;
        pushPost(normalizePost(p, gatewaySourceHost));
      }
    }
  }

  return {
    posts,
    communities,
  };
}

interface RawPersonDetailsResponse {
  person_view?: RawLemmyPersonView;
  posts?: RawLemmyPostView[];
  comments?: RawLemmyCommentView[];
}

export async function getUserProfile(options: {
  slug: string;
  sort?: FeedSort;
  page?: number;
  limit?: number;
  includeNsfw?: boolean;
  auth?: ClientAuthContext;
}): Promise<UserProfileData> {
  const {
    slug,
    sort = "New",
    page = 1,
    limit = 20,
    includeNsfw = false,
    auth,
  } = options;

  const { username, instanceHost: targetHost } = resolveUserParam(slug);
  if (auth && (await isPieFedAuth(auth))) {
    try {
      return await getPieFedUserProfile({ slug, sort, page, auth });
    } catch (err) {
      if (!targetHost || !isAllowedInstanceHost(targetHost)) {
        throw err;
      }
    }
  }

  if (
    targetHost &&
    targetHost !== extractHost(getGatewayUrl()) &&
    isAllowedInstanceHost(targetHost) &&
    (await detectInstancePlatform(targetHost)) === "piefed"
  ) {
    return getPieFedUserProfile({ slug, host: targetHost, sort, page });
  }

  const qualifiedUsername = targetHost ? `${username}@${targetHost}` : username;
  const lemmySort = sort === "Top" ? "TopAll" : sort === "Hot" ? "Hot" : "New";
  const sourceHost = auth?.instanceHost ?? extractHost(getGatewayUrl());

  let data: RawPersonDetailsResponse | undefined;

  if (auth) {
    try {
      const candidate =
        !targetHost || targetHost === auth.instanceHost
          ? username
          : qualifiedUsername;
      data = await fetchWithAuthOrGateway<RawPersonDetailsResponse>(
        "user",
        { username: candidate, sort: lemmySort, page, limit },
        auth,
        0,
        10_000
      );
    } catch {
      // Fall back to target host or gateway below if federated user isn't cached yet
    }
  }

  if (!data?.person_view) {
    if (
      targetHost &&
      targetHost !== extractHost(getGatewayUrl()) &&
      isAllowedInstanceHost(targetHost)
    ) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      try {
        const res = await fetch(
          `https://${targetHost}/api/v3/user?username=${encodeURIComponent(
            username
          )}&sort=${encodeURIComponent(lemmySort)}&page=${page}&limit=${limit}`,
          {
            method: "GET",
            headers: {
              Accept: "application/json",
              "User-Agent": "Citrusfeed/1.0 (Read-Only Web Client)",
            },
            signal: controller.signal,
            next: { revalidate: 30 },
          }
        );
        if (res.ok) {
          data = (await res.json()) as RawPersonDetailsResponse;
        }
      } finally {
        clearTimeout(timer);
      }
    } else {
      data = await fetchLemmy<RawPersonDetailsResponse>(
        "user",
        { username: qualifiedUsername, sort: lemmySort, page, limit },
        20
      );
    }
  }

  if (!data?.person_view?.person) {
    throw new Error("User profile not found.");
  }

  const pv = data.person_view;
  const p = pv.person;
  const personHost =
    extractHost(p.actor_id) || targetHost || sourceHost || "lemmy.world";
  const cleanName = stripDomain(p.name);

  const posts = (data.posts ?? [])
    .filter(
      (item) =>
        !item.post.removed &&
        !item.post.deleted &&
        (includeNsfw || (!item.post.nsfw && !item.community.nsfw))
    )
    .map((item) => normalizePost(item, sourceHost));

  const comments: ProfileCommentItem[] = (data.comments ?? [])
    .filter(
      (item) =>
        !item.comment.removed &&
        !item.comment.deleted &&
        (includeNsfw || !item.community?.nsfw)
    )
    .map((item) => ({
      ...normalizeSingleComment(item, sourceHost),
      postTitle: item.post?.name,
      communitySlug: item.community ? toCommunitySlug(item.community) : undefined,
      communityHandle: item.community
        ? formatCommunityHandle(item.community.name)
        : undefined,
    }));

  return {
    person: {
      id: p.id,
      handle: formatAuthorHandle(cleanName),
      displayName: p.display_name || cleanName,
      avatar: p.avatar,
      banner: p.banner,
      bio: p.bio,
      actorId: p.actor_id,
      isBot: p.bot_account,
      isAdmin: pv.is_admin,
      publishedAt: p.published,
      instanceHost: personHost,
      fullHandle: `${cleanName}@${personHost}`,
      postCount: pv.counts?.post_count ?? posts.length,
      commentCount: pv.counts?.comment_count ?? comments.length,
    },
    posts,
    comments,
  };
}

interface RawResolveObjectResponse {
  post?: { post?: { id: number } };
  comment?: { comment?: { id: number; post_id: number } };
  community?: { community?: { name: string; actor_id: string } };
  person?: { person?: { name: string; actor_id: string } };
}

export async function resolveExternalLemmyUrl(
  targetUrl: string,
  auth?: ClientAuthContext
): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!isAllowedInstanceHost(host)) {
    return null;
  }

  if (auth && (await isPieFedAuth(auth))) {
    return resolvePieFedExternalUrl(targetUrl, auth);
  }

  const canonicalUrl = `${parsed.origin}${parsed.pathname}`;

  try {
    const resolved = await fetchWithAuthOrGateway<RawResolveObjectResponse>(
      "resolve_object",
      { q: canonicalUrl },
      auth,
      0,
      8_000
    );

    if (resolved.comment?.comment?.post_id) {
      return `/post/${resolved.comment.comment.post_id}#comment-${resolved.comment.comment.id}`;
    }
    if (resolved.post?.post?.id) {
      return `/post/${resolved.post.post.id}`;
    }
    if (resolved.community?.community) {
      return `/c/${toCommunitySlug(resolved.community.community)}`;
    }
    if (resolved.person?.person) {
      return `/u/${toUserSlug({
        handle: resolved.person.person.name,
        actorId: resolved.person.person.actor_id,
      })}`;
    }
  } catch {
    // Fall back to deterministic URL mapping below if resolve_object fails
  }

  const targetPlatform = await detectInstancePlatform(host);
  if (targetPlatform === "piefed") {
    return resolvePieFedExternalUrl(targetUrl, undefined);
  }

  if (host === "lemmy.world") {
    const postMatch = parsed.pathname.match(/^\/post\/(\d+)(?:\/(\d+))?/i);
    if (postMatch) {
      return postMatch[2]
        ? `/post/${postMatch[1]}#comment-${postMatch[2]}`
        : `/post/${postMatch[1]}`;
    }
  }

  const commMatch = parsed.pathname.match(/^\/(?:c|community)\/([A-Za-z0-9_]+)/i);
  if (commMatch) {
    return `/c/${toCommunitySlug({
      name: commMatch[1],
      actor_id: `https://${host}/c/${commMatch[1]}`,
    })}`;
  }

  const userMatch = parsed.pathname.match(/^\/u\/([A-Za-z0-9_]+)/i);
  if (userMatch) {
    return `/u/${toUserSlug({
      handle: userMatch[1],
      actorId: `https://${host}/u/${userMatch[1]}`,
    })}`;
  }

  return null;
}
