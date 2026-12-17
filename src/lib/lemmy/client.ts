import { createHash } from "node:crypto";
import { isAllowedInstanceHost } from "@/config/instances";
import {
  TOPIC_CATEGORIES,
  TOPIC_DISCOVERY_KEYWORDS,
  findTopicBySlug,
} from "@/config/topics";
import {
  buildCommentTree,
  dedupeCommunitiesByName,
  extractHost,
  formatAuthorHandle,
  formatCommunityHandle,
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

export async function getFeedPosts(options: {
  listing?: FeedListing;
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  communitySlug?: string;
  pageCursor?: string;
  limit?: number;
  includeNsfw?: boolean;
  auth?: { jwt: string; instanceHost: string };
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

  return {
    posts,
    nextPage: data.next_page,
  };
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
  auth?: { jwt: string; instanceHost: string };
}): Promise<FeedPage> {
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
  auth?: { jwt: string; instanceHost: string };
}): Promise<PostDetailData> {
  const { postId, commentSort = "Top", auth } = options;
  const gatewayHost = extractHost(getGatewayUrl());

  const fetchAuthenticatedPostDetail = async (
    targetPostId: number,
    userAuth: { jwt: string; instanceHost: string }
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
        const apId = gatewayPost.post_view?.post?.ap_id;
        if (apId) {
          const resolved = await fetchWithAuthOrGateway<{
            post?: { post?: { id: number } };
          }>("resolve_object", { q: apId }, auth, 0, 8_000);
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
  slug: string
): Promise<CleanCommunity> {
  const communityName = resolveCommunityParam(slug);
  const res = await fetchLemmy<RawCommunityResponse>(
    "community",
    { name: communityName },
    60
  );
  return normalizeCommunity(res.community_view);
}

interface RawListCommunitiesResponse {
  communities: RawLemmyCommunityView[];
}

export async function getPopularCommunities(
  limit = 12
): Promise<CleanCommunity[]> {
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

async function fetchDirectCommunity(
  name: string,
  host: string,
  auth?: { jwt: string; instanceHost: string }
): Promise<RawLemmyCommunityView | null> {
  const qualified = `${name}@${host}`;
  try {
    const res = await fetchWithAuthOrGateway<RawCommunityResponse>(
      "community",
      { name: qualified },
      auth,
      60,
      6_000
    );
    if (res.community_view) return res.community_view;
  } catch {
    // Fallback to querying the origin host directly when gateway has not federated it yet
  }

  const isLocalOrIp =
    host === "localhost" ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
    host.includes(":");
  if (isLocalOrIp) return null;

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
    return data.community_view ?? null;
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
  auth?: { jwt: string; instanceHost: string };
}): Promise<SearchData> {
  const q = options.query.trim();
  if (!q) return { posts: [], communities: [] };

  const mode: SearchMode = options.mode ?? "all";
  const includeNsfw = options.includeNsfw === true;
  const lemmySort =
    options.sort === "New"
      ? "New"
      : options.sort === "Top"
        ? options.topPeriod ?? "TopMonth"
        : "Active";

  const parsedCommunity = parseCommunitySearchQuery(q);
  const searchKeyword = parsedCommunity ? parsedCommunity.name : q;
  const targetHost = parsedCommunity?.host;

  const wantCommunities = mode === "all" || mode === "communities";
  const wantPosts = mode === "all" || mode === "posts";

  // Run community searches across TopAll, Active, and New so all related communities are surfaced
  const topCommunitiesPromise = wantCommunities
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

  const activeCommunitiesPromise = wantCommunities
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

  const newCommunitiesPromise = wantCommunities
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
      ? fetchDirectCommunity(parsedCommunity.name, targetHost, options.auth)
      : Promise.resolve(null);

  const postsSearchPromise = wantPosts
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
      ? fetchWithAuthOrGateway<RawPostListResponse>(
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
        )
      : Promise.resolve({ posts: [] } as RawPostListResponse);

  const [
    topCommRes,
    activeCommRes,
    newCommRes,
    directCommunityRes,
    postsSearchRes,
    directPostsRes,
  ] = await Promise.allSettled([
    topCommunitiesPromise,
    activeCommunitiesPromise,
    newCommunitiesPromise,
    directCommunityPromise,
    postsSearchPromise,
    directPostsPromise,
  ]);

  let communities: CleanCommunity[] = [];
  if (wantCommunities) {
    const directCommunityView =
      directCommunityRes.status === "fulfilled"
        ? directCommunityRes.value
        : null;

    const directCommunity =
      directCommunityView &&
      !directCommunityView.community.removed &&
      !directCommunityView.community.deleted &&
      (includeNsfw || !directCommunityView.community.nsfw) &&
      extractHost(directCommunityView.community.actor_id) !== "lemmynsfw.com"
        ? normalizeCommunity(directCommunityView)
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

    const normalizedCommunities = rawCommunities
      .filter((c) => {
        if (c.community.removed || c.community.deleted) return false;
        if (!includeNsfw && c.community.nsfw) return false;
        const host = extractHost(c.community.actor_id);
        if (host === "lemmynsfw.com") return false;
        return true;
      })
      .map(normalizeCommunity);

    // Keep all unique related communities while preferring active instances over dormant duplicates
    const dedupedAll = dedupeCommunitiesByName(normalizedCommunities);

    const dedupedRest = rankSearchCommunities(
      dedupedAll.filter(
        (c) =>
          !directCommunity ||
          c.name.toLowerCase() !== directCommunity.name.toLowerCase()
      ),
      searchKeyword
    );

    communities = directCommunity
      ? [directCommunity, ...dedupedRest]
      : dedupedRest;
  }

  const posts: FeedPost[] = [];
  if (wantPosts) {
    const seenPostIds = new Set<number>();
    const combinedRawPosts = [
      ...(directPostsRes.status === "fulfilled"
        ? directPostsRes.value.posts ?? []
        : []),
      ...(postsSearchRes.status === "fulfilled"
        ? postsSearchRes.value.posts ?? []
        : []),
    ];

    for (const p of combinedRawPosts) {
      if (p.post.removed || p.post.deleted) continue;
      if (!includeNsfw && (p.post.nsfw || p.community.nsfw)) continue;
      if (extractHost(p.community.actor_id) === "lemmynsfw.com") continue;
      if (seenPostIds.has(p.post.id)) continue;
      seenPostIds.add(p.post.id);
      posts.push(
        normalizePost(
          p,
          options.auth?.instanceHost ?? extractHost(getGatewayUrl())
        )
      );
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
  auth?: { jwt: string; instanceHost: string };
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
  auth?: { jwt: string; instanceHost: string }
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

  if (host === "lemmy.world") {
    const postMatch = parsed.pathname.match(/^\/post\/(\d+)(?:\/(\d+))?/i);
    if (postMatch) {
      return postMatch[2]
        ? `/post/${postMatch[1]}#comment-${postMatch[2]}`
        : `/post/${postMatch[1]}`;
    }
  }

  const commMatch = parsed.pathname.match(/^\/c\/([A-Za-z0-9_]+)/i);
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
