import { SIGNUP_INSTANCES } from "@/config/instances";
import {
  findCuratedByLemmyName,
  findCuratedBySlug,
  TOPIC_CATEGORIES,
} from "@/config/topics";
import type {
  CleanCommunity,
  CommentNode,
  FeedPost,
  PostMedia,
  RawLemmyCommentView,
  RawLemmyCommunityView,
  RawLemmyPostView,
} from "./types";

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov)(\?.*)?$/i;
const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;

/** Extracts hostname from an ActivityPub actor_id / ap_id URL safely */
export function extractHost(url?: string): string {
  if (!url || !url.includes("://")) return "";
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/** Strips @domain.tld from any raw name or handle */
export function stripDomain(raw: string): string {
  const trimmed = raw.trim().replace(/^[!@]/, "");
  const atIdx = trimmed.indexOf("@");
  return atIdx >= 0 ? trimmed.slice(0, atIdx) : trimmed;
}

/** Clean Reddit-style community handle (never exposes @domain) */
export function formatCommunityHandle(name: string): string {
  return `c/${stripDomain(name)}`;
}

/** Clean author username (never exposes @domain or u/ prefix) */
export function formatAuthorHandle(name: string): string {
  return stripDomain(name);
}

/** Maps a Lemmy person to a collision-safe URL slug */
export function toUserSlug(person: {
  handle: string;
  actorId?: string;
}): string {
  const cleanName = stripDomain(person.handle);
  const host = extractHost(person.actorId);
  if (host && host !== "lemmy.world") {
    return `${cleanName}~${host}`;
  }
  return cleanName;
}

/** Resolves a route /u/[slug] param into `{ username, instanceHost? }` */
export function resolveUserParam(slug: string): {
  username: string;
  instanceHost?: string;
} {
  const decoded = decodeURIComponent(slug).trim().replace(/^@/, "");
  if (decoded.includes("~")) {
    const idx = decoded.indexOf("~");
    return {
      username: decoded.slice(0, idx),
      instanceHost: decoded.slice(idx + 1).toLowerCase() || undefined,
    };
  }
  if (decoded.includes("@")) {
    const idx = decoded.indexOf("@");
    return {
      username: decoded.slice(0, idx),
      instanceHost: decoded.slice(idx + 1).toLowerCase() || undefined,
    };
  }
  return { username: decoded };
}

/** Checks whether the currently signed-in user owns a post or comment */
export function isOwnContent(params: {
  user: { id: number; instanceHost: string; fullHandle: string } | null;
  author: { id: number; handle: string; actorId?: string };
  sourceHost?: string;
}): boolean {
  const { user, author, sourceHost } = params;
  if (!user) return false;
  const authorActorHost = extractHost(author.actorId);
  const authorFullHandle = authorActorHost
    ? `${stripDomain(author.handle)}@${authorActorHost}`.toLowerCase()
    : undefined;
  return Boolean(
    (sourceHost === user.instanceHost && author.id === user.id) ||
      (authorFullHandle && user.fullHandle.toLowerCase() === authorFullHandle)
  );
}

/** Maps a Lemmy community to a collision-safe URL slug without exposing @ in the UI */
export function toCommunitySlug(community: {
  name: string;
  actor_id: string;
}): string {
  const host = extractHost(community.actor_id);
  const cleanName = stripDomain(community.name);
  if (host) {
    const curated = findCuratedByLemmyName(`${cleanName}@${host}`);
    if (curated) return curated.slug;
    if (host === "lemmy.world") return cleanName;
    return `${cleanName}~${host}`;
  }
  return cleanName;
}

/** Resolves a route /c/[slug] param into the Lemmy API `community_name` query param */
export function resolveCommunityParam(slug: string): string {
  const decoded = decodeURIComponent(slug);
  const curated = findCuratedBySlug(decoded);
  if (curated) return curated.lemmyName;
  if (decoded.includes("~")) {
    return decoded.replace("~", "@");
  }
  return decoded;
}

export interface ParsedCommunitySearchQuery {
  name: string;
  host?: string;
}

const VALID_COMMUNITY_HOST_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

/**
 * Detects power-user community lookup queries such as:
 * `!biscuits@feddit.uk`, `biscuits@feddit.uk`, `c/biscuits@feddit.uk`,
 * `biscuits~feddit.uk`, `https://feddit.uk/c/biscuits`, `!biscuits`, or `c/biscuits`.
 */
export function parseCommunitySearchQuery(
  rawQuery: string
): ParsedCommunitySearchQuery | null {
  const q = rawQuery.trim();
  if (!q || /\s/.test(q)) return null;

  const urlMatch = q.match(
    /^https?:\/\/([^/\s]+)\/(?:c|community)\/([A-Za-z0-9_]+)(?:[/?#].*)?$/i
  );
  if (urlMatch) {
    const host = urlMatch[1].toLowerCase();
    if (VALID_COMMUNITY_HOST_RE.test(host)) {
      return { name: urlMatch[2], host };
    }
    return null;
  }

  const qualifiedMatch = q.match(
    /^(?:!|c\/)?([A-Za-z0-9_]+)[@~]([A-Za-z0-9.-]+\.[A-Za-z]{2,})$/i
  );
  if (qualifiedMatch) {
    return {
      name: qualifiedMatch[1],
      host: qualifiedMatch[2].toLowerCase(),
    };
  }

  const prefixedMatch = q.match(/^(?:!|c\/)([A-Za-z0-9_]+)$/i);
  if (prefixedMatch) {
    return { name: prefixedMatch[1] };
  }

  return null;
}

function getYouTubeEmbedUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    if (host === "youtube.com" || host === "m.youtube.com") {
      const v = parsed.searchParams.get("v");
      if (v) return `https://www.youtube-nocookie.com/embed/${v}`;
      if (parsed.pathname.startsWith("/shorts/")) {
        const id = parsed.pathname.split("/")[2];
        if (id) return `https://www.youtube-nocookie.com/embed/${id}`;
      }
    }
    if (host === "youtu.be") {
      const id = parsed.pathname.slice(1).split("/")[0];
      if (id) return `https://www.youtube-nocookie.com/embed/${id}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function extractBodyImages(body?: string): string[] {
  if (!body || !body.includes("![")) return [];
  const matches: string[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(MARKDOWN_IMAGE_RE);
  while ((match = re.exec(body)) !== null) {
    if (match[1] && !matches.includes(match[1])) {
      matches.push(match[1]);
    }
  }
  return matches;
}

function cleanCrosspostBody(body?: string): string | undefined {
  if (!body) return undefined;
  const trimmed = body.trim();
  if (!trimmed) return undefined;
  if (!/cross-posted from:/i.test(trimmed)) return trimmed;
  const cleaned = trimmed
    .replace(/^cross-posted from:\s*https?:\/\/\S+\s*/gim, "")
    .trim();
  return cleaned || undefined;
}

export function detectPostMedia(view: RawLemmyPostView): PostMedia {
  const { post, image_details } = view;
  const url = post.url?.trim();
  const bodyImages = extractBodyImages(post.body);

  if (!url) {
    if (bodyImages.length > 1) {
      return { kind: "gallery", images: bodyImages };
    }
    if (bodyImages.length === 1) {
      return { kind: "image", images: bodyImages };
    }
    return { kind: "text", images: [] };
  }

  let domain = "";
  try {
    domain = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    domain = "";
  }

  // IMPORTANT: Check post.url_content_type (not image_details.content_type, which is the OG thumbnail's type!)
  const urlContentType = post.url_content_type ?? "";
  const isImage =
    urlContentType.startsWith("image/") ||
    IMAGE_EXT_RE.test(url) ||
    image_details?.link === url;

  if (isImage) {
    const allImages = [url, ...bodyImages.filter((img) => img !== url)];
    return {
      kind: allImages.length > 1 ? "gallery" : "image",
      images: allImages,
      thumbnailUrl: image_details?.link ?? post.thumbnail_url ?? url,
      externalUrl: url,
      domain,
      width: image_details?.width,
      height: image_details?.height,
    };
  }

  const videoEmbedUrl = getYouTubeEmbedUrl(url);
  if (
    videoEmbedUrl ||
    urlContentType.startsWith("video/") ||
    VIDEO_EXT_RE.test(url)
  ) {
    return {
      kind: "video",
      images: [],
      thumbnailUrl: post.thumbnail_url ?? image_details?.link,
      externalUrl: url,
      domain,
      embedTitle: post.embed_title,
      videoEmbedUrl,
    };
  }

  return {
    kind: "link",
    images: [],
    thumbnailUrl: post.thumbnail_url ?? image_details?.link,
    externalUrl: url,
    domain,
    embedTitle: post.embed_title,
    embedDescription: post.embed_description,
  };
}

export function normalizeVote(raw?: number): 1 | -1 | 0 | undefined {
  if (raw === 1) return 1;
  if (raw === -1) return -1;
  if (raw === 0) return 0;
  return undefined;
}

export function normalizePost(
  view: RawLemmyPostView,
  sourceHost?: string
): FeedPost {
  const { post, creator, community, counts } = view;
  const slug = toCommunitySlug(community);

  return {
    id: post.id,
    apId: post.ap_id,
    sourceHost,
    title: post.name,
    body: cleanCrosspostBody(post.body),
    publishedAt: post.published,
    nsfw: Boolean(post.nsfw || community.nsfw),
    pinned: Boolean(post.featured_community || post.featured_local),
    locked: Boolean(post.locked),
    score: counts.score,
    myVote: normalizeVote(view.my_vote),
    commentsCount: counts.comments,
    community: {
      id: community.id,
      slug,
      handle: formatCommunityHandle(community.name),
      name: stripDomain(community.name),
      title: community.title || stripDomain(community.name),
      icon: community.icon,
      nsfw: Boolean(community.nsfw),
    },
    author: {
      id: creator.id,
      handle: formatAuthorHandle(creator.name),
      displayName: creator.display_name || stripDomain(creator.name),
      avatar: creator.avatar,
      actorId: creator.actor_id,
      isBot: creator.bot_account,
      isModerator: view.creator_is_moderator,
      isAdmin: view.creator_is_admin,
    },
    media: detectPostMedia(view),
  };
}

export function normalizeCommunity(
  view: RawLemmyCommunityView
): CleanCommunity {
  const { community, counts } = view;
  const host = extractHost(community.actor_id);
  const cleanName = stripDomain(community.name);
  return {
    id: community.id,
    slug: toCommunitySlug(community),
    handle: formatCommunityHandle(community.name),
    name: cleanName,
    title: community.title || cleanName,
    description: community.description,
    icon: community.icon,
    banner: community.banner,
    nsfw: Boolean(community.nsfw),
    subscribers: counts.subscribers,
    postsCount: counts.posts,
    activeWeek: counts.users_active_week,
    activeMonth: counts.users_active_month,
    activeHalfYear: counts.users_active_half_year,
    sourceAddress: host ? `!${cleanName}@${host}` : `!${cleanName}`,
  };
}

export function normalizeSingleComment(
  view: RawLemmyCommentView,
  sourceHost?: string
): CommentNode {
  const { comment, creator, counts } = view;
  const segments = comment.path.split(".").filter(Boolean);
  const depth = Math.max(0, segments.length - 2);

  return {
    id: comment.id,
    postId: comment.post_id,
    apId: comment.ap_id,
    sourceHost,
    content: comment.removed
      ? "*[This comment was removed by moderators]*"
      : comment.deleted
        ? "*[This comment was deleted by the author]*"
        : comment.content,
    publishedAt: comment.published,
    updatedAt: comment.updated,
    score: counts.score,
    myVote: normalizeVote(view.my_vote),
    childCount: counts.child_count,
    depth,
    removed: Boolean(comment.removed),
    deleted: Boolean(comment.deleted),
    distinguished: Boolean(comment.distinguished),
    author: {
      id: creator.id,
      handle: comment.deleted
        ? "deleted"
        : formatAuthorHandle(creator.name),
      displayName: comment.deleted
        ? "deleted"
        : creator.display_name || stripDomain(creator.name),
      avatar: comment.deleted ? undefined : creator.avatar,
      actorId: comment.deleted ? undefined : creator.actor_id,
      isBot: creator.bot_account,
      isModerator: view.creator_is_moderator,
      isAdmin: view.creator_is_admin,
    },
    children: [],
  };
}

/**
 * Reconstructs a nested Reddit-style comment tree from Lemmy's flat array
 * using the PostgreSQL ltree `path` string (e.g. "0.123.456").
 */
export function buildCommentTree(
  views: RawLemmyCommentView[],
  sourceHost?: string
): CommentNode[] {
  const nodeMap = new Map<number, CommentNode>();
  const roots: CommentNode[] = [];

  for (const view of views) {
    const node = normalizeSingleComment(view, sourceHost);
    nodeMap.set(node.id, node);
  }

  for (const view of views) {
    const node = nodeMap.get(view.comment.id);
    if (!node) continue;

    const segments = view.comment.path.split(".").filter(Boolean);
    // Walk backwards from immediate parent to find nearest loaded ancestor
    let attached = false;
    for (let i = segments.length - 2; i >= 1; i--) {
      const ancestorId = Number(segments[i]);
      const parent = nodeMap.get(ancestorId);
      if (parent) {
        node.depth = parent.depth + 1;
        parent.children.push(node);
        attached = true;
        break;
      }
    }

    if (!attached) {
      node.depth = 0;
      roots.push(node);
    }
  }

  return roots;
}

export function formatCompactNumber(num: number): string {
  if (Math.abs(num) >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (Math.abs(num) >= 1_000) {
    return `${(num / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(num);
}

export function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

export function isExplicitlyDormant(c: CleanCommunity): boolean {
  const hasMetrics =
    c.activeHalfYear !== undefined ||
    c.activeMonth !== undefined ||
    c.activeWeek !== undefined;
  if (!hasMetrics) return false;
  return (c.activeMonth ?? 0) === 0 && (c.activeWeek ?? 0) === 0;
}

/** Filters out inactive / abandoned communities (<= 1 active user/month) during search. */
export function isDormantForSearch(c: CleanCommunity): boolean {
  if (isExplicitlyDormant(c)) return true;
  if (c.activeMonth !== undefined) {
    return c.activeMonth <= 1 && (c.activeWeek ?? 0) <= 1;
  }
  if (c.activeWeek !== undefined) {
    return c.activeWeek <= 1;
  }
  if (c.activeHalfYear !== undefined) {
    return c.activeHalfYear <= 1;
  }
  return false;
}

/**
 * Deduplicates communities that share the same stripped handle (e.g. c/technology)
 * across different hosts, preferring genuinely active communities over dormant or
 * near-dormant ones, and otherwise keeping the higher engagement/member score.
 */
export function dedupeCommunitiesByName(
  communities: CleanCommunity[]
): CleanCommunity[] {
  const byName = new Map<string, CleanCommunity>();
  const engagementScore = (c: CleanCommunity) =>
    (c.activeMonth ?? 0) * 15 + c.subscribers;

  for (const community of communities) {
    const key = community.name.toLowerCase();
    const existing = byName.get(key);
    if (!existing) {
      byName.set(key, community);
      continue;
    }

    const currDormant = isDormantForSearch(community);
    const prevDormant = isDormantForSearch(existing);

    if (prevDormant && !currDormant) {
      byName.set(key, community);
    } else if (
      prevDormant === currDormant &&
      engagementScore(community) > engagementScore(existing)
    ) {
      byName.set(key, community);
    }
  }
  return Array.from(byName.values());
}

/**
 * Ranks searched communities by query relevance (exact name > prefix > title match)
 * weighted with monthly active users and subscriber count.
 */
export function rankSearchCommunities(
  communities: CleanCommunity[],
  query: string,
  directSlug?: string
): CleanCommunity[] {
  const cleanQuery = stripDomain(query).toLowerCase();

  const scoreOf = (c: CleanCommunity): number => {
    let score = (c.activeMonth ?? 0) * 15 + c.subscribers;
    if (directSlug && c.slug === directSlug) {
      score += 50_000_000;
    }
    const name = c.name.toLowerCase();
    const title = c.title.toLowerCase();
    if (cleanQuery) {
      if (name === cleanQuery) {
        score += 5_000_000;
      } else if (name.startsWith(cleanQuery)) {
        score += 500_000;
      } else if (name.includes(cleanQuery)) {
        score += 100_000;
      }
      if (title === cleanQuery) {
        score += 250_000;
      } else if (title.includes(cleanQuery)) {
        score += 50_000;
      }
    }
    return score;
  };

  return [...communities].sort((a, b) => scoreOf(b) - scoreOf(a));
}

const KNOWN_LEMMY_HOSTS = new Set<string>([
  ...SIGNUP_INSTANCES.map((i) => i.host.toLowerCase()),
  ...TOPIC_CATEGORIES.flatMap((t) =>
    t.communities
      .map((c) => c.lemmyName.split("@")[1]?.toLowerCase())
      .filter((h): h is string => Boolean(h))
  ),
  "lemmy.world",
  "lemmy.ml",
  "lemmy.zip",
  "lemmy.ca",
  "lemmy.one",
  "lemmy.dbzer0.com",
  "lemmy.blahaj.zone",
  "sh.itjust.works",
  "programming.dev",
  "beehaw.org",
  "sopuli.xyz",
  "discuss.tchncs.de",
  "lemm.ee",
  "reddthat.com",
  "aussie.zone",
  "mander.xyz",
  "infosec.pub",
  "startrek.website",
  "midwest.social",
  "slrpnk.net",
  "dubvee.org",
  "toast.ooo",
  "hexbear.net",
  "fedia.io",
  "feddit.org",
  "feddit.uk",
  "feddit.de",
  "feddit.nl",
  "piefed.social",
]);

const INTERNAL_APP_PREFIXES = [
  "/c/",
  "/post/",
  "/u/",
  "/t/",
  "/explore",
  "/popular",
  "/all",
  "/search",
  "/submit",
  "/profile",
  "/about",
  "/communities",
  "/open",
];

function isLikelyLemmyHost(host: string): boolean {
  const clean = host.toLowerCase();
  if (KNOWN_LEMMY_HOSTS.has(clean)) return true;
  return /^(?:lemmy|feddit|piefed|kbin|mbin)\./i.test(clean);
}

/**
 * Classifies a Markdown or post link as an internal Citrusfeed route when it points
 * to a Citrusfeed path or a federated Lemmy community/user/post/comment URL.
 * Returns `null` for third-party external websites so they open in a new tab as normal.
 */
export function resolveInAppHref(
  rawHref?: string,
  extraLemmyHosts?: string[]
): string | null {
  const href = rawHref?.trim();
  if (!href || href.startsWith("#")) return null;

  if (href.startsWith("/") && !href.startsWith("//")) {
    const commentMatch = href.match(/^\/comment\/(\d+)(?:[/?#].*)?$/i);
    if (commentMatch) {
      return `/open?url=${encodeURIComponent(
        `https://lemmy.world/comment/${commentMatch[1]}`
      )}`;
    }
    if (INTERNAL_APP_PREFIXES.some((prefix) => href.startsWith(prefix))) {
      return href;
    }
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const extraMatch = extraLemmyHosts?.some(
    (h) => h && h.toLowerCase() === host
  );
  const path = parsed.pathname;

  // Match /c/name@host or /u/name@host on any public Lemmy-compatible instance
  const fedCommMatch = path.match(
    /^\/c\/([A-Za-z0-9_]+)@([a-z0-9.-]+\.[a-z]{2,})(?:\/.*)?$/i
  );
  if (fedCommMatch) {
    const slug = toCommunitySlug({
      name: fedCommMatch[1],
      actor_id: `https://${fedCommMatch[2].toLowerCase()}/c/${fedCommMatch[1]}`,
    });
    return `/c/${slug}`;
  }

  const fedUserMatch = path.match(
    /^\/u\/([A-Za-z0-9_]+)@([a-z0-9.-]+\.[a-z]{2,})(?:\/.*)?$/i
  );
  if (fedUserMatch) {
    const slug = toUserSlug({
      handle: fedUserMatch[1],
      actorId: `https://${fedUserMatch[2].toLowerCase()}/u/${fedUserMatch[1]}`,
    });
    return `/u/${slug}`;
  }

  if (!isLikelyLemmyHost(host) && !extraMatch) {
    return null;
  }

  const commMatch = path.match(/^\/(?:c|community)\/([A-Za-z0-9_]+)(?:\/.*)?$/i);
  if (commMatch) {
    const slug = toCommunitySlug({
      name: commMatch[1],
      actor_id: `https://${host}/c/${commMatch[1]}`,
    });
    return `/c/${slug}`;
  }

  const userMatch = path.match(/^\/u\/([A-Za-z0-9_]+)(?:\/.*)?$/i);
  if (userMatch) {
    const slug = toUserSlug({
      handle: userMatch[1],
      actorId: `https://${host}/u/${userMatch[1]}`,
    });
    return `/u/${slug}`;
  }

  const postMatch = path.match(/^\/post\/(\d+)(?:\/(\d+))?(?:\/.*)?$/i);
  if (postMatch) {
    if (postMatch[2]) {
      return `/open?url=${encodeURIComponent(
        `https://${host}/comment/${postMatch[2]}`
      )}`;
    }
    return `/open?url=${encodeURIComponent(
      `https://${host}/post/${postMatch[1]}`
    )}`;
  }

  const commentMatch = path.match(/^\/comment\/(\d+)(?:\/.*)?$/i);
  if (commentMatch) {
    return `/open?url=${encodeURIComponent(
      `https://${host}/comment/${commentMatch[1]}`
    )}`;
  }

  return null;
}
