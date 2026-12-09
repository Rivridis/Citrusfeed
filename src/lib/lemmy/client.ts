import {
  TOPIC_CATEGORIES,
  TOPIC_DISCOVERY_KEYWORDS,
  findTopicBySlug,
} from "@/config/topics";
import {
  buildCommentTree,
  dedupeCommunitiesByName,
  extractHost,
  isExplicitlyDormant,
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
  auth?: { jwt: string; instanceHost: string };
}): Promise<FeedPage> {
  const {
    listing = "Popular",
    sort = "Hot",
    topPeriod = "TopDay",
    communitySlug,
    pageCursor,
    limit = 20,
    auth,
  } = options;

  const communityName = communitySlug
    ? resolveCommunityParam(communitySlug)
    : undefined;

  if (listing === "Subscribed" && auth && !communityName) {
    const url = new URL(`https://${auth.instanceHost}/api/v3/post/list`);
    url.searchParams.set("type_", "Subscribed");
    url.searchParams.set("sort", resolveLemmySort(sort, topPeriod));
    url.searchParams.set("show_nsfw", "true");
    if (pageCursor) url.searchParams.set("page_cursor", pageCursor);
    url.searchParams.set("limit", String(limit));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${auth.jwt}`,
          "User-Agent": "Citrusfeed/1.0 (Lemmy Web Client)",
        },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Upstream API returned ${res.status}`);
      }
      const data = (await res.json()) as RawPostListResponse;
      return {
        posts: (data.posts ?? [])
          .filter((p) => !p.post.removed && !p.post.deleted)
          .map(normalizePost),
        nextPage: data.next_page,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const data = await fetchLemmy<RawPostListResponse>("post/list", {
    type_: communityName ? "All" : listing === "Popular" ? "Local" : "All",
    sort: resolveLemmySort(sort, topPeriod),
    community_name: communityName,
    show_nsfw: "true",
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
        show_nsfw: "true",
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

export async function getOnboardingCommunities(
  topicSlugs?: string[]
): Promise<OnboardingTopicGroup[]> {
  const targetTopics =
    topicSlugs && topicSlugs.length > 0
      ? TOPIC_CATEGORIES.filter((t) => topicSlugs.includes(t.slug))
      : TOPIC_CATEGORIES;

  const groups = await Promise.all(
    targetTopics.map(async (topic) => {
      const discovery = TOPIC_DISCOVERY_KEYWORDS[topic.slug] ?? {
        keywords: [topic.slug],
      };
      const excludeSet = new Set(
        (discovery.excludeNames ?? []).map((n) => n.toLowerCase())
      );
      const minSubs = discovery.minSubs ?? 200;

      // Query live active + top communities across all keywords for this topic in parallel
      const searchPromises = discovery.keywords.map((kw) =>
        fetchLemmy<RawSearchResponse>(
          "search",
          {
            q: kw,
            type_: "Communities",
            sort: "TopAll",
            limit: 15,
          },
          300
        )
      );

      const searchResults = await Promise.allSettled(searchPromises);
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

      // Ensure curated communities for the topic are also enriched if missing from keyword hits
      const itemsByKey = new Map<string, OnboardingCommunityItem>();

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
    })
  );

  return groups;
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
  includeNsfw?: boolean;
  auth?: { jwt: string; instanceHost: string };
}): Promise<SearchData> {
  const q = options.query.trim();
  if (!q) return { posts: [], communities: [] };

  const includeNsfw = options.includeNsfw !== false;
  // Default search to "Active" (Hot -> Active) so dead/archived servers don't outrank live communities
  const lemmySort =
    options.sort === "New"
      ? "New"
      : options.sort === "Top"
        ? options.topPeriod ?? "TopMonth"
        : "Active";

  let res: RawSearchResponse;

  if (options.auth) {
    const url = new URL(`https://${options.auth.instanceHost}/api/v3/search`);
    url.searchParams.set("q", q);
    url.searchParams.set("type_", "All");
    url.searchParams.set("sort", lemmySort);
    url.searchParams.set("show_nsfw", includeNsfw ? "true" : "false");
    url.searchParams.set("page", String(options.page ?? 1));
    url.searchParams.set("limit", String(options.limit ?? 30));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const fetchRes = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${options.auth.jwt}`,
          "User-Agent": "Citrusfeed/1.0 (Lemmy Web Client)",
        },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!fetchRes.ok) {
        throw new Error(`Upstream API returned ${fetchRes.status}`);
      }
      res = (await fetchRes.json()) as RawSearchResponse;
    } finally {
      clearTimeout(timer);
    }
  } else {
    res = await fetchLemmy<RawSearchResponse>(
      "search",
      {
        q,
        type_: "All",
        sort: lemmySort,
        show_nsfw: includeNsfw ? "true" : "false",
        page: options.page ?? 1,
        limit: options.limit ?? 30,
      },
      30
    );
  }

  const normalizedCommunities = (res.communities ?? [])
    .filter((c) => {
      if (c.community.removed || c.community.deleted) return false;
      if (!includeNsfw && c.community.nsfw) return false;
      const host = extractHost(c.community.actor_id);
      if (host === "lemmynsfw.com") return false;
      return true;
    })
    .map(normalizeCommunity)
    .filter((c) => !isExplicitlyDormant(c));

  const dedupedCommunities = dedupeCommunitiesByName(normalizedCommunities).sort(
    (a, b) =>
      (b.activeMonth ?? 0) * 15 +
      b.subscribers -
      ((a.activeMonth ?? 0) * 15 + a.subscribers)
  );

  return {
    posts: (res.posts ?? [])
      .filter((p) => {
        if (p.post.removed || p.post.deleted) return false;
        if (!includeNsfw && (p.post.nsfw || p.community.nsfw)) return false;
        if (extractHost(p.community.actor_id) === "lemmynsfw.com") return false;
        return true;
      })
      .map(normalizePost),
    communities: dedupedCommunities,
  };
}
