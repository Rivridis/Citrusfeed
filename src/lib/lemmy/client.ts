import { findTopicBySlug } from "@/config/topics";
import {
  buildCommentTree,
  dedupeCommunitiesByName,
  normalizeCommunity,
  normalizePost,
  resolveCommunityParam,
} from "./normalizers";
import type {
  CleanCommunity,
  CommentSort,
  FeedListing,
  FeedPage,
  FeedPost,
  FeedSort,
  PostDetailData,
  RawLemmyCommentView,
  RawLemmyCommunityView,
  RawLemmyPostView,
  SearchData,
  TopPeriod,
} from "./types";

const DEFAULT_GATEWAY = "https://lemmy.world";

const responseCache = new Map<
  string,
  { expiresAt: number; promise: Promise<unknown> }
>();

function getGatewayUrl(): string {
  const configured = process.env.LEMMY_GATEWAY_URL?.trim();
  if (!configured) return DEFAULT_GATEWAY;
  return configured.replace(/\/+$/, "");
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
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.promise as Promise<T>;
  }

  const promise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);

    try {
      const res = await fetch(cacheKey, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "Citrusfeed/1.0 (Read-Only Web Client)",
        },
        signal: controller.signal,
        next: { revalidate: revalidateSeconds },
      });

      if (!res.ok) {
        throw new Error(`Upstream API returned ${res.status}`);
      }

      return (await res.json()) as T;
    } catch (err) {
      responseCache.delete(cacheKey);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  })();

  if (responseCache.size > 120) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(cacheKey, {
    expiresAt: now + revalidateSeconds * 1000,
    promise,
  });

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
}): Promise<FeedPage> {
  const {
    listing = "Popular",
    sort = "Hot",
    topPeriod = "TopDay",
    communitySlug,
    pageCursor,
    limit = 20,
  } = options;

  const communityName = communitySlug
    ? resolveCommunityParam(communitySlug)
    : undefined;

  const data = await fetchLemmy<RawPostListResponse>("post/list", {
    type_: communityName ? "All" : listing === "Popular" ? "Local" : "All",
    sort: resolveLemmySort(sort, topPeriod),
    community_name: communityName,
    page_cursor: pageCursor,
    limit,
  });

  const posts = (data.posts ?? [])
    .filter((p) => !p.post.removed && !p.post.deleted)
    .map(normalizePost);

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
}): Promise<FeedPage> {
  const topic = findTopicBySlug(options.topicSlug);
  if (!topic) {
    return { posts: [] };
  }

  const sort = options.sort ?? "Hot";
  const topPeriod = options.topPeriod ?? "TopDay";
  const prevCursors = decodeTopicCursors(options.pageCursor);
  const nextCursors: TopicCursorMap = {};

  const communitiesToFetch = topic.communities.slice(0, 4);
  const results = await Promise.allSettled(
    communitiesToFetch.map(async (c) => {
      if (prevCursors && prevCursors[c.lemmyName] === null) {
        return { lemmyName: c.lemmyName, posts: [], next_page: null };
      }
      const res = await fetchLemmy<RawPostListResponse>("post/list", {
        type_: "All",
        sort: resolveLemmySort(sort, topPeriod),
        community_name: c.lemmyName,
        page_cursor: prevCursors?.[c.lemmyName] ?? undefined,
        limit: 8,
      });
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
      if (seen.has(raw.post.id)) continue;
      seen.add(raw.post.id);
      merged.push(normalizePost(raw));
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
}): Promise<PostDetailData> {
  const { postId, commentSort = "Top" } = options;

  const [postRes, commentRes] = await Promise.all([
    fetchLemmy<RawPostResponse>("post", { id: postId }, 20),
    fetchLemmy<RawCommentListResponse>(
      "comment/list",
      {
        post_id: postId,
        sort: commentSort,
        max_depth: 10,
        limit: 300,
      },
      20
    ),
  ]);

  return {
    post: normalizePost(postRes.post_view),
    community: normalizeCommunity(postRes.community_view),
    comments: buildCommentTree(commentRes.comments ?? []),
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
  const res = await fetchLemmy<RawListCommunitiesResponse>(
    "community/list",
    { type_: "All", sort: "TopWeek", limit: Math.max(limit * 3, 30) },
    120
  );
  const normalized = (res.communities ?? [])
    .filter((c) => !c.community.nsfw && !c.community.removed && !c.community.deleted)
    .map(normalizeCommunity);

  return dedupeCommunitiesByName(normalized).slice(0, limit);
}

interface RawSearchResponse {
  posts?: RawLemmyPostView[];
  communities?: RawLemmyCommunityView[];
}

export async function searchAll(options: {
  query: string;
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  page?: number;
  limit?: number;
}): Promise<SearchData> {
  const q = options.query.trim();
  if (!q) return { posts: [], communities: [] };

  const res = await fetchLemmy<RawSearchResponse>(
    "search",
    {
      q,
      type_: "All",
      sort: resolveLemmySort(options.sort ?? "Top", options.topPeriod ?? "TopAll"),
      page: options.page ?? 1,
      limit: options.limit ?? 30,
    },
    30
  );

  const normalizedCommunities = (res.communities ?? [])
    .filter((c) => !c.community.removed && !c.community.deleted)
    .map(normalizeCommunity);

  return {
    posts: (res.posts ?? [])
      .filter((p) => !p.post.removed && !p.post.deleted)
      .map(normalizePost),
    communities: dedupeCommunitiesByName(normalizedCommunities),
  };
}
