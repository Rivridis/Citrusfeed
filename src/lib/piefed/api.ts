import { findTopicBySlug } from "@/config/topics";
import {
  formatRateLimitMessage,
  normalizeCustomHost,
  parseRetryAfterSeconds,
} from "@/lib/lemmy/auth-shared";
import {
  dedupeCommunitiesByName,
  isDormantForSearch,
  rankSearchCommunities,
  resolveCommunityParam,
  resolveUserParam,
  stripDomain,
  toCommunitySlug,
  toUserSlug,
} from "@/lib/lemmy/normalizers";
import type {
  CleanCommunity,
  CommentSort,
  FeedListing,
  FeedPage,
  FeedPost,
  FeedSort,
  PostDetailData,
  SearchData,
  TopPeriod,
  UserProfileData,
} from "@/lib/lemmy/types";
import type {
  PublicUserProfile,
  SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import {
  normalizePieFedCommunity,
  normalizePieFedCommunityFromSummary,
  normalizePieFedPost,
  normalizePieFedReplies,
  normalizePieFedSingleComment,
  normalizePieFedSiteProfile,
  normalizePieFedSubscribedCommunity,
  normalizePieFedUserProfile,
} from "./normalizers";
import type {
  PieFedCommentView,
  PieFedGetCommunityResponse,
  PieFedGetPostRepliesResponse,
  PieFedGetPostResponse,
  PieFedGetUserResponse,
  PieFedListCommunitiesResponse,
  PieFedListPostsResponse,
  PieFedResolveObjectResponse,
  PieFedSearchResponse,
  PieFedSiteResponse,
} from "./types";

const USER_AGENT = "Citrusfeed/1.0 (+https://citrusfeed.app)";

interface PieFedErrorEnvelope {
  code?: number;
  message?: string;
  error?: string;
  status?: unknown;
}

export class PieFedApiError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function friendlyPieFedError(
  rawMessage: string | undefined,
  status: number,
  retryAfterSeconds?: number
): string {
  const msg = rawMessage?.trim() ?? "";
  if (status === 429) {
    return formatRateLimitMessage(retryAfterSeconds);
  }
  if (/invalid credentials|wrong password|unauthorized|authentication failed/i.test(msg)) {
    return "Incorrect PieFed username or password. Double-check your credentials and server.";
  }
  if (/not found/i.test(msg) && status === 404) {
    return "The requested item was not found on this PieFed server.";
  }
  if (msg) return msg;
  if (status === 401 || status === 403) {
    return "Your PieFed session expired. Please sign in again.";
  }
  return `PieFed server returned status ${status}.`;
}

function buildPieFedUrl(
  instanceHost: string,
  endpoint: string,
  query?: Record<string, string | number | boolean | undefined>
): string {
  const cleanHost = instanceHost.trim().toLowerCase();
  const url = new URL(`https://${cleanHost}/api/alpha/${endpoint}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }
  return url.toString();
}

export async function pieFedJsonFetch<T>(options: {
  instanceHost: string;
  endpoint: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  jwt?: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<T> {
  const method = options.method ?? "GET";
  const url = buildPieFedUrl(options.instanceHost, options.endpoint, options.query);
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxAttempts = method === "GET" ? 2 : 1;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      };
      if (options.jwt) {
        headers.Authorization = `Bearer ${options.jwt}`;
      }
      if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
      }

      const res = await fetch(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      const text = await res.text();
      let parsed: PieFedErrorEnvelope | null = null;
      if (text) {
        try {
          parsed = JSON.parse(text) as PieFedErrorEnvelope;
        } catch {
          parsed = null;
        }
      }

      if (!res.ok) {
        if (
          attempt + 1 < maxAttempts &&
          res.status >= 500 &&
          res.status !== 501
        ) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        const retryAfter = parseRetryAfterSeconds(res.headers.get("retry-after"));
        const rawErr = parsed?.message || parsed?.error;
        throw new PieFedApiError(
          friendlyPieFedError(rawErr, res.status, retryAfter),
          res.status,
          parsed?.code ? String(parsed.code) : undefined,
          retryAfter
        );
      }

      if (!parsed) {
        throw new PieFedApiError(
          "PieFed server returned an unexpected non-JSON response.",
          res.status
        );
      }
      return parsed as T;
    } catch (error) {
      lastError = error;
      if (error instanceof PieFedApiError) {
        throw error;
      }
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new PieFedApiError("Could not reach the PieFed server.", 502);
}

export function resolvePieFedSort(
  sort: FeedSort,
  topPeriod: TopPeriod = "TopDay"
): string {
  if (sort === "Top") {
    return topPeriod;
  }
  if (sort === "New") return "New";
  return "Hot";
}

export async function fetchAuthenticatedPieFedSite(
  instanceHost: string,
  jwt: string
): Promise<{
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
}> {
  const data = await pieFedJsonFetch<PieFedSiteResponse>({
    instanceHost,
    endpoint: "site",
    jwt,
    timeoutMs: 8_000,
  });
  return normalizePieFedSiteProfile(data, instanceHost);
}

export async function loginToPieFedInstance(params: {
  instanceHost: string;
  username: string;
  password: string;
}): Promise<{
  jwt: string;
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
}> {
  const cleanHost = normalizeCustomHost(params.instanceHost);
  if (!cleanHost) {
    throw new PieFedApiError("Invalid PieFed server hostname.", 400);
  }
  const cleanUser = stripDomain(params.username.trim().replace(/^@/, ""));

  const res = await pieFedJsonFetch<{ jwt?: string }>({
    instanceHost: cleanHost,
    endpoint: "user/login",
    method: "POST",
    body: {
      username: cleanUser,
      password: params.password,
    },
    timeoutMs: 9_000,
  });

  if (!res.jwt) {
    throw new PieFedApiError("PieFed did not return a session token.", 401);
  }

  const profile = await fetchAuthenticatedPieFedSite(cleanHost, res.jwt);
  return {
    jwt: res.jwt,
    ...profile,
  };
}

export async function updatePieFedNsfwSettings(params: {
  instanceHost: string;
  jwt: string;
  showNsfw: boolean;
}): Promise<{ showNsfw: boolean; blurNsfw: boolean }> {
  const res = await pieFedJsonFetch<{ my_user?: PieFedSiteResponse["my_user"] }>({
    instanceHost: params.instanceHost,
    endpoint: "user/save_user_settings",
    method: "PUT",
    jwt: params.jwt,
    body: { show_nsfw: params.showNsfw },
    timeoutMs: 8_000,
  });

  const localUser = res.my_user?.local_user_view?.local_user;
  return {
    showNsfw: localUser?.show_nsfw ?? params.showNsfw,
    blurNsfw: localUser?.show_nsfl ?? false,
  };
}

export async function getPieFedFeedPosts(options: {
  listing?: FeedListing;
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  communitySlug?: string;
  pageCursor?: string;
  limit?: number;
  includeNsfw?: boolean;
  host?: string;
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
    host,
    auth,
  } = options;

  const targetHost = auth?.instanceHost ?? host ?? "piefed.social";
  const communityName = communitySlug
    ? resolveCommunityParam(communitySlug)
    : undefined;

  const typeParam = communityName
    ? "All"
    : listing === "Subscribed"
      ? "Subscribed"
      : listing === "All"
        ? "All"
        : "Popular";

  const data = await pieFedJsonFetch<PieFedListPostsResponse>({
    instanceHost: targetHost,
    endpoint: "post/list",
    jwt: auth?.jwt,
    query: {
      type_: typeParam,
      sort: resolvePieFedSort(sort, topPeriod),
      community_name: communityName,
      page_cursor: pageCursor,
      limit,
    },
    timeoutMs: 9_000,
  });

  const posts: FeedPost[] = [];
  for (const raw of data.posts ?? []) {
    if (raw.post.removed || raw.post.deleted) continue;
    if (!includeNsfw && (raw.post.nsfw || raw.community.nsfw)) continue;
    posts.push(normalizePieFedPost(raw, targetHost));
  }

  return {
    posts,
    nextPage: data.next_page ?? undefined,
  };
}

export async function getPieFedTopicFeed(options: {
  topicSlug: string;
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  pageCursor?: string;
  includeNsfw?: boolean;
  auth: { jwt: string; instanceHost: string };
}): Promise<FeedPage> {
  const topic = findTopicBySlug(options.topicSlug);
  if (!topic) return { posts: [] };

  const sort = options.sort ?? "Hot";
  const topPeriod = options.topPeriod ?? "TopDay";
  const includeNsfw = options.includeNsfw === true;
  const page = Number(options.pageCursor ?? 1) || 1;

  const queries = topic.communities.slice(0, 4);
  const results = await Promise.allSettled(
    queries.map((c) =>
      pieFedJsonFetch<PieFedListPostsResponse>({
        instanceHost: options.auth.instanceHost,
        endpoint: "post/list",
        jwt: options.auth.jwt,
        query: {
          type_: "All",
          sort: resolvePieFedSort(sort, topPeriod),
          community_name: c.lemmyName,
          page,
          limit: 8,
        },
        timeoutMs: 9_000,
      })
    )
  );

  const seen = new Set<number>();
  const posts: FeedPost[] = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const raw of r.value.posts ?? []) {
      if (raw.post.removed || raw.post.deleted) continue;
      if (!includeNsfw && (raw.post.nsfw || raw.community.nsfw)) continue;
      if (seen.has(raw.post.id)) continue;
      seen.add(raw.post.id);
      posts.push(normalizePieFedPost(raw, options.auth.instanceHost));
    }
  }

  if (sort === "New") {
    posts.sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    );
  } else if (sort === "Top") {
    posts.sort((a, b) => b.score - a.score);
  } else {
    posts.sort((a, b) => b.score + b.commentsCount - (a.score + a.commentsCount));
  }

  return {
    posts,
    nextPage: posts.length > 0 ? String(page + 1) : undefined,
  };
}

export async function getPieFedPostDetail(options: {
  postId: number;
  commentSort?: CommentSort;
  host?: string;
  auth?: { jwt: string; instanceHost: string };
}): Promise<PostDetailData> {
  const { postId, commentSort = "Top", host, auth } = options;
  const targetHost = host ?? auth?.instanceHost ?? "piefed.social";
  const jwt =
    auth && auth.instanceHost.toLowerCase() === targetHost.toLowerCase()
      ? auth.jwt
      : undefined;

  const sortMap: Record<CommentSort, string> = {
    Hot: "Hot",
    Top: "Top",
    New: "New",
    Old: "Old",
  };

  const [postRes, repliesRes] = await Promise.all([
    pieFedJsonFetch<PieFedGetPostResponse>({
      instanceHost: targetHost,
      endpoint: "post",
      jwt,
      query: { id: postId },
      timeoutMs: 9_000,
    }),
    pieFedJsonFetch<PieFedGetPostRepliesResponse>({
      instanceHost: targetHost,
      endpoint: "post/replies",
      jwt,
      query: {
        post_id: postId,
        sort: sortMap[commentSort] ?? "Top",
        limit: 100,
      },
      timeoutMs: 9_000,
    }),
  ]);

  const communityView = postRes.community_view;
  return {
    post: normalizePieFedPost(postRes.post_view, targetHost),
    community: communityView
      ? normalizePieFedCommunity(communityView, targetHost)
      : normalizePieFedCommunityFromSummary(
          postRes.post_view.community,
          targetHost
        ),
    comments: normalizePieFedReplies(repliesRes.comments ?? [], targetHost),
  };
}

export async function getPieFedCommunityDetail(options: {
  slug: string;
  host?: string;
  auth?: { jwt: string; instanceHost: string };
}): Promise<CleanCommunity> {
  const targetHost = options.host ?? options.auth?.instanceHost ?? "piefed.social";
  const jwt =
    options.auth &&
    options.auth.instanceHost.toLowerCase() === targetHost.toLowerCase()
      ? options.auth.jwt
      : undefined;
  const resolvedName = resolveCommunityParam(options.slug);
  // If querying the community's own origin PieFed host directly, pass short name
  const queryName =
    resolvedName.endsWith(`@${targetHost.toLowerCase()}`)
      ? stripDomain(resolvedName)
      : resolvedName;

  const res = await pieFedJsonFetch<PieFedGetCommunityResponse>({
    instanceHost: targetHost,
    endpoint: "community",
    jwt,
    query: { name: queryName },
    timeoutMs: 8_000,
  });

  return normalizePieFedCommunity(res.community_view, targetHost);
}

export async function getPieFedPopularCommunities(options: {
  host?: string;
  limit?: number;
  type_?: "All" | "Local" | "Subscribed";
  includeNsfw?: boolean;
  auth?: { jwt: string; instanceHost: string };
}): Promise<CleanCommunity[]> {
  const targetHost = options.host ?? options.auth?.instanceHost ?? "piefed.social";
  const limit = options.limit ?? 12;
  const res = await pieFedJsonFetch<PieFedListCommunitiesResponse>({
    instanceHost: targetHost,
    endpoint: "community/list",
    jwt: options.auth?.jwt,
    query: {
      type_: options.type_ ?? "All",
      sort: "Top",
      limit: Math.min(50, Math.max(limit * 2, 24)),
      show_nsfw: options.includeNsfw ? "true" : "false",
    },
    timeoutMs: 8_000,
  });

  const normalized = (res.communities ?? [])
    .filter(
      (c) =>
        !c.community.deleted &&
        !c.community.removed &&
        !c.community.banned &&
        (options.includeNsfw || !c.community.nsfw)
    )
    .map((c) => normalizePieFedCommunity(c, targetHost))
    .filter((c) => !isDormantForSearch(c));

  return dedupeCommunitiesByName(normalized).slice(0, limit);
}

export async function searchPieFedAll(options: {
  query: string;
  mode?: "all" | "communities" | "posts";
  sort?: FeedSort;
  topPeriod?: TopPeriod;
  page?: number;
  includeNsfw?: boolean;
  host?: string;
  auth?: { jwt: string; instanceHost: string };
}): Promise<SearchData> {
  const {
    query,
    mode = "all",
    sort = "Hot",
    topPeriod = "TopDay",
    page = 1,
    includeNsfw = false,
    host,
    auth,
  } = options;
  const trimmed = query.trim();
  if (!trimmed) return { posts: [], communities: [] };

  const targetHost = host ?? auth?.instanceHost ?? "piefed.social";
  const jwt =
    auth && auth.instanceHost.toLowerCase() === targetHost.toLowerCase()
      ? auth.jwt
      : undefined;
  const pieFedSort = resolvePieFedSort(sort, topPeriod);

  // If the user enters a URL, PieFed supports type_=Url
  const isUrl = /^https?:\/\//i.test(trimmed);
  if (isUrl) {
    const res = await pieFedJsonFetch<PieFedSearchResponse>({
      instanceHost: targetHost,
      endpoint: "search",
      jwt,
      query: { q: trimmed, type_: "Url", page, limit: 15 },
      timeoutMs: 8_000,
    });
    const communities = (res.communities ?? [])
      .filter((c) => includeNsfw || !c.community.nsfw)
      .map((c) => normalizePieFedCommunity(c, targetHost));
    const posts = (res.posts ?? [])
      .filter(
        (p) => !p.post.removed && !p.post.deleted && (includeNsfw || !p.post.nsfw)
      )
      .map((p) => normalizePieFedPost(p, targetHost));
    return {
      communities: rankSearchCommunities(dedupeCommunitiesByName(communities), trimmed),
      posts,
    };
  }

  const cleanTerm = trimmed.replace(/^!/, "");
  const [commRes, postRes] = await Promise.all([
    mode !== "posts"
      ? pieFedJsonFetch<PieFedSearchResponse>({
          instanceHost: targetHost,
          endpoint: "search",
          jwt,
          query: {
            q: cleanTerm,
            type_: "Communities",
            sort: pieFedSort,
            listing_type: "All",
            page,
            limit: mode === "communities" ? 25 : 12,
          },
          timeoutMs: 8_000,
        }).catch(() => null)
      : Promise.resolve(null),
    mode !== "communities"
      ? pieFedJsonFetch<PieFedSearchResponse>({
          instanceHost: targetHost,
          endpoint: "search",
          jwt,
          query: {
            q: cleanTerm,
            type_: "Posts",
            sort: pieFedSort,
            listing_type: "All",
            page,
            limit: mode === "posts" ? 25 : 20,
          },
          timeoutMs: 8_000,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const rawCommunities = (commRes?.communities ?? [])
    .filter(
      (c) =>
        !c.community.deleted &&
        !c.community.removed &&
        !c.community.banned &&
        (includeNsfw || !c.community.nsfw)
    )
    .map((c) => normalizePieFedCommunity(c, targetHost));

  const activeFiltered = rawCommunities.filter((c) => !isDormantForSearch(c));

  const communities = rankSearchCommunities(
    dedupeCommunitiesByName(
      activeFiltered.length > 0 ? activeFiltered : rawCommunities
    ),
    trimmed
  );

  const posts = (postRes?.posts ?? [])
    .filter(
      (p) =>
        !p.post.removed &&
        !p.post.deleted &&
        (includeNsfw || (!p.post.nsfw && !p.community.nsfw))
    )
    .map((p) => normalizePieFedPost(p, targetHost));

  return { posts, communities };
}

export async function getPieFedUserProfile(options: {
  slug: string;
  host?: string;
  sort?: FeedSort;
  page?: number;
  auth?: { jwt: string; instanceHost: string };
}): Promise<UserProfileData> {
  const { slug, host, sort = "New", page = 1, auth } = options;
  const { username, instanceHost: slugHost } = resolveUserParam(slug);
  const targetHost =
    host ??
    slugHost ??
    auth?.instanceHost ??
    "piefed.social";
  const usernameParam =
    slugHost && targetHost.toLowerCase() !== slugHost.toLowerCase()
      ? `${username}@${slugHost}`
      : username;

  const jwt =
    auth && auth.instanceHost.toLowerCase() === targetHost.toLowerCase()
      ? auth.jwt
      : undefined;

  const res = await pieFedJsonFetch<PieFedGetUserResponse>({
    instanceHost: targetHost,
    endpoint: "user",
    jwt,
    query: {
      username: usernameParam,
      sort: sort === "Hot" ? "Hot" : sort === "Top" ? "TopAll" : "New",
      page,
      limit: 20,
      include_content: "true",
    },
    timeoutMs: 9_000,
  });

  return normalizePieFedUserProfile(res, targetHost);
}

export async function resolvePieFedExternalUrl(
  targetUrl: string,
  auth?: { jwt: string; instanceHost: string }
): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl.trim());
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const canonicalUrl = `${parsed.origin}${parsed.pathname}`;
  const targetHost = auth?.instanceHost ?? host;

  try {
    const resolved = await pieFedJsonFetch<PieFedResolveObjectResponse>({
      instanceHost: targetHost,
      endpoint: "resolve_object",
      jwt: auth?.jwt,
      query: { q: canonicalUrl },
      timeoutMs: 8_000,
    });

    if (resolved.comment?.comment?.post_id) {
      return `/post/${resolved.comment.comment.post_id}#comment-${resolved.comment.comment.id}`;
    }
    if (resolved.post?.post?.id) {
      const hostSuffix =
        auth && targetHost !== auth.instanceHost
          ? `?host=${encodeURIComponent(targetHost)}`
          : "";
      return `/post/${resolved.post.post.id}${hostSuffix}`;
    }
    if (resolved.community?.community) {
      const c = resolved.community.community;
      return `/c/${toCommunitySlug({
        name: c.name,
        actor_id: c.actor_id || `https://${host}/c/${c.name}`,
      })}`;
    }
    if (resolved.person?.person) {
      return `/u/${toUserSlug({
        handle: resolved.person.person.user_name,
        actorId: resolved.person.person.actor_id,
      })}`;
    }
  } catch {
    // Deterministic fallback below
  }

  const commMatch = parsed.pathname.match(
    /^\/(?:c|community)\/([A-Za-z0-9_]+)/i
  );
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

  const postMatch = parsed.pathname.match(/^\/post\/(\d+)/i);
  if (postMatch) {
    return `/post/${postMatch[1]}?host=${encodeURIComponent(host)}&ap=${encodeURIComponent(canonicalUrl)}`;
  }

  return null;
}

export async function resolvePieFedLocalObjectId(params: {
  instanceHost: string;
  jwt: string;
  kind: "post" | "comment" | "community";
  apId?: string;
}): Promise<number | null> {
  if (!params.apId) return null;
  try {
    const resolved = await pieFedJsonFetch<PieFedResolveObjectResponse>({
      instanceHost: params.instanceHost,
      endpoint: "resolve_object",
      jwt: params.jwt,
      query: { q: params.apId },
      timeoutMs: 8_000,
    });
    if (params.kind === "post") return resolved.post?.post?.id ?? null;
    if (params.kind === "comment") return resolved.comment?.comment?.id ?? null;
    if (params.kind === "community") {
      return resolved.community?.community?.id ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function resolvePieFedCommunity(params: {
  instanceHost: string;
  jwt: string;
  lemmyName: string;
}): Promise<{ id: number; summary: SubscribedCommunitySummary }> {
  const cleanName = params.lemmyName.trim();
  try {
    const res = await pieFedJsonFetch<PieFedGetCommunityResponse>({
      instanceHost: params.instanceHost,
      endpoint: "community",
      jwt: params.jwt,
      query: { name: cleanName },
      timeoutMs: 8_000,
    });
    if (res.community_view?.community?.id) {
      return {
        id: res.community_view.community.id,
        summary: normalizePieFedSubscribedCommunity(
          res.community_view.community
        ),
      };
    }
  } catch {
    // Try ActivityPub resolve_object when community name has @host
    const atIdx = cleanName.lastIndexOf("@");
    if (atIdx > 0) {
      const namePart = cleanName.slice(0, atIdx);
      const hostPart = cleanName.slice(atIdx + 1);
      const resolved = await pieFedJsonFetch<PieFedResolveObjectResponse>({
        instanceHost: params.instanceHost,
        endpoint: "resolve_object",
        jwt: params.jwt,
        query: { q: `https://${hostPart}/c/${namePart}` },
        timeoutMs: 9_000,
      }).catch(() => null);
      if (resolved?.community?.community?.id) {
        return {
          id: resolved.community.community.id,
          summary: normalizePieFedSubscribedCommunity(
            resolved.community.community
          ),
        };
      }
    }
  }

  throw new PieFedApiError(
    `Could not find community "${cleanName}" on ${params.instanceHost}.`,
    404
  );
}

export async function followPieFedCommunity(params: {
  instanceHost: string;
  jwt: string;
  lemmyName: string;
  follow: boolean;
}): Promise<SubscribedCommunitySummary> {
  const resolved = await resolvePieFedCommunity({
    instanceHost: params.instanceHost,
    jwt: params.jwt,
    lemmyName: params.lemmyName,
  });

  const res = await pieFedJsonFetch<{
    community_view: PieFedGetCommunityResponse["community_view"];
  }>({
    instanceHost: params.instanceHost,
    endpoint: "community/follow",
    method: "POST",
    jwt: params.jwt,
    body: {
      community_id: resolved.id,
      follow: params.follow,
    },
    timeoutMs: 8_000,
  });

  return res.community_view?.community
    ? normalizePieFedSubscribedCommunity(res.community_view.community)
    : resolved.summary;
}

export async function votePieFedOnInstance(params: {
  instanceHost: string;
  jwt: string;
  kind: "post" | "comment";
  id: number;
  score: 1 | 0 | -1;
  apId?: string;
  sourceHost?: string;
}): Promise<{ id: number; score: number; myVote: 1 | 0 | -1 }> {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  let targetId = params.id;

  if (params.apId && params.sourceHost && params.sourceHost.toLowerCase() !== cleanHost) {
    const resolvedId = await resolvePieFedLocalObjectId({
      instanceHost: cleanHost,
      jwt: params.jwt,
      kind: params.kind,
      apId: params.apId,
    });
    if (!resolvedId) {
      throw new PieFedApiError(
        `Could not federate that ${params.kind} onto ${cleanHost} yet. Try again shortly.`,
        400
      );
    }
    targetId = resolvedId;
  }

  if (params.kind === "post") {
    const res = await pieFedJsonFetch<PieFedGetPostResponse>({
      instanceHost: cleanHost,
      endpoint: "post/like",
      method: "POST",
      jwt: params.jwt,
      body: { post_id: targetId, score: params.score },
      timeoutMs: 8_000,
    });
    const myVote = res.post_view.my_vote ?? params.score;
    return {
      id: params.id,
      score: res.post_view.counts.score,
      myVote: myVote === 1 ? 1 : myVote === -1 ? -1 : 0,
    };
  }

  const res = await pieFedJsonFetch<{ comment_view: PieFedCommentView }>({
    instanceHost: cleanHost,
    endpoint: "comment/like",
    method: "POST",
    jwt: params.jwt,
    body: { comment_id: targetId, score: params.score },
    timeoutMs: 8_000,
  });
  const myVote = res.comment_view.my_vote ?? params.score;
  return {
    id: params.id,
    score: res.comment_view.counts.score,
    myVote: myVote === 1 ? 1 : myVote === -1 ? -1 : 0,
  };
}

export async function createPieFedComment(params: {
  instanceHost: string;
  jwt: string;
  postId: number;
  content: string;
  parentId?: number;
  postApId?: string;
  parentApId?: string;
  sourceHost?: string;
}) {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  let targetPostId = params.postId;
  let targetParentId = params.parentId;

  if (params.sourceHost && params.sourceHost.toLowerCase() !== cleanHost) {
    if (params.postApId) {
      const resolvedPostId = await resolvePieFedLocalObjectId({
        instanceHost: cleanHost,
        jwt: params.jwt,
        kind: "post",
        apId: params.postApId,
      });
      if (!resolvedPostId) {
        throw new PieFedApiError(
          `Could not resolve that post on ${cleanHost} for commenting.`,
          400
        );
      }
      targetPostId = resolvedPostId;
    }
    if (params.parentId && params.parentApId) {
      const resolvedParentId = await resolvePieFedLocalObjectId({
        instanceHost: cleanHost,
        jwt: params.jwt,
        kind: "comment",
        apId: params.parentApId,
      });
      if (resolvedParentId) targetParentId = resolvedParentId;
    }
  }

  const res = await pieFedJsonFetch<{ comment_view: PieFedCommentView }>({
    instanceHost: cleanHost,
    endpoint: "comment",
    method: "POST",
    jwt: params.jwt,
    body: {
      post_id: targetPostId,
      body: params.content,
      ...(targetParentId ? { parent_id: targetParentId } : {}),
    },
    timeoutMs: 9_000,
  });

  return normalizePieFedSingleComment(res.comment_view, cleanHost);
}

export async function editPieFedComment(params: {
  instanceHost: string;
  jwt: string;
  commentId: number;
  content: string;
  apId?: string;
  sourceHost?: string;
}) {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  let targetCommentId = params.commentId;
  if (params.apId && params.sourceHost && params.sourceHost.toLowerCase() !== cleanHost) {
    const resolvedId = await resolvePieFedLocalObjectId({
      instanceHost: cleanHost,
      jwt: params.jwt,
      kind: "comment",
      apId: params.apId,
    });
    if (resolvedId) targetCommentId = resolvedId;
  }

  const res = await pieFedJsonFetch<{ comment_view: PieFedCommentView }>({
    instanceHost: cleanHost,
    endpoint: "comment",
    method: "PUT",
    jwt: params.jwt,
    body: {
      comment_id: targetCommentId,
      body: params.content,
    },
    timeoutMs: 9_000,
  });

  return normalizePieFedSingleComment(res.comment_view, cleanHost);
}

export async function deletePieFedComment(params: {
  instanceHost: string;
  jwt: string;
  commentId: number;
  apId?: string;
  sourceHost?: string;
}) {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  let targetCommentId = params.commentId;
  if (params.apId && params.sourceHost && params.sourceHost.toLowerCase() !== cleanHost) {
    const resolvedId = await resolvePieFedLocalObjectId({
      instanceHost: cleanHost,
      jwt: params.jwt,
      kind: "comment",
      apId: params.apId,
    });
    if (resolvedId) targetCommentId = resolvedId;
  }

  const res = await pieFedJsonFetch<{ comment_view: PieFedCommentView }>({
    instanceHost: cleanHost,
    endpoint: "comment/delete",
    method: "POST",
    jwt: params.jwt,
    body: { comment_id: targetCommentId, deleted: true },
    timeoutMs: 8_000,
  });

  return normalizePieFedSingleComment(res.comment_view, cleanHost);
}

export async function createPieFedPost(params: {
  instanceHost: string;
  jwt: string;
  lemmyName: string;
  title: string;
  body?: string;
  url?: string;
  nsfw?: boolean;
}): Promise<FeedPost> {
  const resolved = await resolvePieFedCommunity({
    instanceHost: params.instanceHost,
    jwt: params.jwt,
    lemmyName: params.lemmyName,
  });

  const res = await pieFedJsonFetch<PieFedGetPostResponse>({
    instanceHost: params.instanceHost,
    endpoint: "post",
    method: "POST",
    jwt: params.jwt,
    body: {
      community_id: resolved.id,
      title: params.title,
      ...(params.body ? { body: params.body } : {}),
      ...(params.url ? { url: params.url } : {}),
      ...(params.nsfw ? { nsfw: true } : {}),
    },
    timeoutMs: 9_000,
  });

  return normalizePieFedPost(res.post_view, params.instanceHost);
}

export async function editPieFedPost(params: {
  instanceHost: string;
  jwt: string;
  postId: number;
  title?: string;
  body?: string;
  url?: string;
  nsfw?: boolean;
  apId?: string;
  sourceHost?: string;
}): Promise<FeedPost> {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  let targetPostId = params.postId;
  if (params.apId && params.sourceHost && params.sourceHost.toLowerCase() !== cleanHost) {
    const resolvedId = await resolvePieFedLocalObjectId({
      instanceHost: cleanHost,
      jwt: params.jwt,
      kind: "post",
      apId: params.apId,
    });
    if (resolvedId) targetPostId = resolvedId;
  }

  const res = await pieFedJsonFetch<PieFedGetPostResponse>({
    instanceHost: cleanHost,
    endpoint: "post",
    method: "PUT",
    jwt: params.jwt,
    body: {
      post_id: targetPostId,
      ...(params.title !== undefined ? { title: params.title } : {}),
      ...(params.body !== undefined ? { body: params.body } : {}),
      ...(params.url !== undefined ? { url: params.url } : {}),
      ...(params.nsfw !== undefined ? { nsfw: params.nsfw } : {}),
    },
    timeoutMs: 9_000,
  });

  return normalizePieFedPost(res.post_view, cleanHost);
}

export async function deletePieFedPost(params: {
  instanceHost: string;
  jwt: string;
  postId: number;
  apId?: string;
  sourceHost?: string;
}): Promise<{ deleted: true }> {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  let targetPostId = params.postId;
  if (params.apId && params.sourceHost && params.sourceHost.toLowerCase() !== cleanHost) {
    const resolvedId = await resolvePieFedLocalObjectId({
      instanceHost: cleanHost,
      jwt: params.jwt,
      kind: "post",
      apId: params.apId,
    });
    if (resolvedId) targetPostId = resolvedId;
  }

  await pieFedJsonFetch<PieFedGetPostResponse>({
    instanceHost: cleanHost,
    endpoint: "post/delete",
    method: "POST",
    jwt: params.jwt,
    body: { post_id: targetPostId, deleted: true },
    timeoutMs: 8_000,
  });

  return { deleted: true };
}

export async function uploadImageToPieFedInstance(params: {
  instanceHost: string;
  jwt: string;
  file: Blob;
  filename: string;
}): Promise<{ url: string }> {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  const form = new FormData();
  form.append("file", params.file, params.filename);

  const res = await fetch(`https://${cleanHost}/api/alpha/upload/image`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.jwt}`,
      "User-Agent": USER_AGENT,
    },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await res.json().catch(() => null)) as {
    url?: string;
    message?: string;
  } | null;

  if (!res.ok || !data?.url) {
    throw new PieFedApiError(
      data?.message || `PieFed image upload failed (${res.status}).`,
      res.status
    );
  }

  return { url: data.url };
}
