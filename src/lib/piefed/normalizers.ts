import {
  buildCommentTree,
  detectPostMedia,
  extractHost,
  formatAuthorHandle,
  formatCommunityHandle,
  stripDomain,
  toCommunitySlug,
} from "@/lib/lemmy/normalizers";
import type {
  CleanAuthor,
  CleanCommunity,
  CommentNode,
  FeedPost,
  ProfileCommentItem,
  UserProfileData,
} from "@/lib/lemmy/types";
import type { PublicUserProfile, SubscribedCommunitySummary } from "@/lib/lemmy/auth-api";
import type {
  PieFedCommentView,
  PieFedCommunity,
  PieFedCommunityView,
  PieFedGetUserResponse,
  PieFedPerson,
  PieFedPostReplyView,
  PieFedPostView,
  PieFedSiteResponse,
} from "./types";

function normalizePieFedAuthor(
  person: PieFedPerson,
  flags?: { isAdmin?: boolean; isModerator?: boolean }
): CleanAuthor {
  const cleanHandle = stripDomain(person.user_name);
  return {
    id: person.id,
    handle: cleanHandle,
    displayName: stripDomain(person.title || cleanHandle),
    avatar: person.avatar ?? undefined,
    actorId: person.actor_id,
    isBot: person.bot,
    isAdmin: flags?.isAdmin,
    isModerator: flags?.isModerator,
  };
}

export function toPieFedCommunityAddress(community: {
  name: string;
  actor_id?: string;
  ap_domain?: string;
}): string {
  const baseName = stripDomain(community.name);
  const host =
    extractHost(community.actor_id) ?? community.ap_domain?.toLowerCase();
  return host ? `${baseName}@${host}` : baseName;
}

function buildCommunityActorId(
  community: { name: string; actor_id?: string; ap_domain?: string },
  fallbackHost = "piefed.social"
): string {
  if (community.actor_id) return community.actor_id;
  const baseName = stripDomain(community.name);
  const host = community.ap_domain?.toLowerCase() || fallbackHost;
  return `https://${host}/c/${baseName}`;
}

export function normalizePieFedCommunity(
  view: PieFedCommunityView,
  sourceHost?: string
): CleanCommunity {
  const c = view.community;
  const baseName = stripDomain(c.name);
  const actorId = buildCommunityActorId(c, sourceHost);
  const slug = toCommunitySlug({
    name: c.name,
    actor_id: actorId,
  });
  const host =
    extractHost(actorId) ?? c.ap_domain?.toLowerCase() ?? sourceHost ?? "piefed.social";

  return {
    id: c.id,
    slug,
    handle: formatCommunityHandle(baseName),
    name: baseName,
    title: stripDomain(c.title || baseName),
    description: c.description || undefined,
    icon: c.icon ?? undefined,
    banner: c.banner ?? undefined,
    nsfw: Boolean(c.nsfw),
    subscribers: Math.max(
      view.counts?.total_subscriptions_count ?? 0,
      view.counts?.subscriptions_count ?? 0
    ),
    postsCount: view.counts?.post_count ?? 0,
    activeWeek: view.counts?.active_weekly,
    activeMonth: view.counts?.active_monthly,
    activeHalfYear: view.counts?.active_6monthly,
    sourceAddress: `${baseName}@${host}`,
  };
}

export function normalizePieFedCommunityFromSummary(
  c: PieFedCommunity,
  sourceHost?: string
): CleanCommunity {
  return normalizePieFedCommunity(
    {
      community: c,
      counts: {
        id: c.id,
        post_count: 0,
        post_reply_count: 0,
        subscriptions_count: 0,
        total_subscriptions_count: 0,
        published: c.published,
      },
      subscribed: "NotSubscribed",
    },
    sourceHost
  );
}

export function normalizePieFedPost(
  view: PieFedPostView,
  sourceHost?: string
): FeedPost {
  const p = view.post;
  const c = view.community;
  const baseCommunityName = stripDomain(c.name);
  const commActorId = buildCommunityActorId(c, sourceHost);
  const commSlug = toCommunitySlug({
    name: c.name,
    actor_id: commActorId,
  });
  const thumbnail = p.thumbnail_url || p.small_thumbnail_url;
  const media = detectPostMedia({
    post: {
      id: p.id,
      name: p.title,
      url: p.url,
      body: p.body,
      thumbnail_url: thumbnail,
      embed_title: p.alt_text,
      creator_id: p.user_id,
      community_id: p.community_id,
      removed: p.removed,
      locked: p.locked,
      published: p.published,
      deleted: p.deleted,
      nsfw: p.nsfw,
      featured_community: p.sticky,
      featured_local: false,
      ap_id: p.ap_id,
    },
    creator: {
      id: view.creator.id,
      name: view.creator.user_name,
      banned: view.creator.banned,
      published: view.creator.published ?? p.published,
      actor_id: view.creator.actor_id,
      deleted: view.creator.deleted,
      bot_account: view.creator.bot,
    },
    community: {
      id: c.id,
      name: c.name,
      title: c.title,
      removed: c.removed,
      published: c.published,
      deleted: c.deleted,
      nsfw: c.nsfw,
      actor_id: commActorId,
      local: c.local,
    },
    counts: {
      post_id: view.counts.post_id,
      comments: view.counts.comments,
      score: view.counts.score,
      upvotes: view.counts.upvotes,
      downvotes: view.counts.downvotes,
      published: view.counts.published,
      newest_comment_time: view.counts.newest_comment_time,
    },
    creator_is_moderator: view.creator_is_moderator,
    creator_is_admin: view.creator_is_admin,
    my_vote: view.my_vote,
    image_details:
      p.image_details?.width && p.image_details?.height
        ? {
            link: p.url ?? "",
            width: p.image_details.width,
            height: p.image_details.height,
          }
        : undefined,
  });

  if (
    p.image_details?.width &&
    p.image_details?.height &&
    media.kind === "image"
  ) {
    media.width = p.image_details.width;
    media.height = p.image_details.height;
  }

  const normalizedVote =
    view.my_vote === 1 ? 1 : view.my_vote === -1 ? -1 : view.my_vote === 0 ? 0 : undefined;

  return {
    id: p.id,
    apId: p.ap_id,
    sourceHost: sourceHost ?? extractHost(p.ap_id),
    platform: "piefed",
    title: p.title,
    body: p.body || undefined,
    publishedAt: p.published,
    nsfw: Boolean(p.nsfw || c.nsfw),
    pinned: Boolean(p.sticky),
    locked: Boolean(p.locked),
    score: view.counts?.score ?? 0,
    myVote: normalizedVote,
    commentsCount: view.counts?.comments ?? 0,
    community: {
      id: c.id,
      slug: commSlug,
      handle: formatCommunityHandle(baseCommunityName),
      name: baseCommunityName,
      title: stripDomain(c.title || baseCommunityName),
      icon: c.icon ?? undefined,
      nsfw: Boolean(c.nsfw),
    },
    author: normalizePieFedAuthor(view.creator, {
      isAdmin: view.creator_is_admin,
      isModerator: view.creator_is_moderator,
    }),
    media,
  };
}

function mapReplyViewNode(
  view: PieFedPostReplyView | PieFedCommentView,
  sourceHost?: string,
  depthOverride?: number
): CommentNode {
  const c = view.comment;
  const normalizedVote =
    view.my_vote === 1 ? 1 : view.my_vote === -1 ? -1 : view.my_vote === 0 ? 0 : undefined;
  const rawSegments = c.path.split(".").filter(Boolean);
  const pathDepth = Math.max(0, rawSegments.length - 2);
  const depth = depthOverride ?? pathDepth;

  const nestedReplies =
    "replies" in view && Array.isArray(view.replies) ? view.replies : [];

  return {
    id: c.id,
    postId: c.post_id,
    apId: c.ap_id,
    sourceHost: sourceHost ?? extractHost(c.ap_id),
    content: c.removed ? "*[removed]*" : c.deleted ? "*[deleted]*" : c.body,
    publishedAt: c.published,
    updatedAt: c.updated,
    score: view.counts?.score ?? 0,
    myVote: normalizedVote,
    childCount: view.counts?.child_count ?? nestedReplies.length,
    depth,
    removed: c.removed,
    deleted: c.deleted,
    distinguished: Boolean(c.distinguished),
    author: normalizePieFedAuthor(view.creator, {
      isAdmin: view.creator_is_admin,
      isModerator: view.creator_is_moderator,
    }),
    children: nestedReplies.map((child) =>
      mapReplyViewNode(child, sourceHost, depth + 1)
    ),
  };
}

export function normalizePieFedSingleComment(
  view: PieFedCommentView,
  sourceHost?: string
): CommentNode {
  return mapReplyViewNode(view, sourceHost);
}

export function normalizePieFedReplies(
  items: PieFedPostReplyView[],
  sourceHost?: string
): CommentNode[] {
  if (!items || items.length === 0) return [];
  const hasNested = items.some(
    (item) => Array.isArray(item.replies) && item.replies.length > 0
  );
  if (hasNested) {
    return items.map((item) => mapReplyViewNode(item, sourceHost, 0));
  }

  // Fallback for flat list where hierarchy is encoded via `comment.path`
  return buildCommentTree(
    items.map((item) => ({
      comment: {
        id: item.comment.id,
        creator_id: item.comment.user_id,
        post_id: item.comment.post_id,
        content: item.comment.body,
        removed: item.comment.removed,
        deleted: item.comment.deleted,
        published: item.comment.published,
        updated: item.comment.updated,
        ap_id: item.comment.ap_id,
        local: item.comment.local,
        path: item.comment.path,
        distinguished: Boolean(item.comment.distinguished),
        language_id: item.comment.language_id,
      },
      creator: {
        id: item.creator.id,
        name: item.creator.user_name,
        display_name: item.creator.title ?? undefined,
        avatar: item.creator.avatar ?? undefined,
        banned: item.creator.banned,
        published: item.creator.published ?? "",
        actor_id: item.creator.actor_id,
        local: item.creator.local,
        deleted: item.creator.deleted,
        bot_account: item.creator.bot,
        instance_id: item.creator.instance_id,
      },
      post: {
        id: item.comment.post_id,
        name: item.post?.title ?? "",
        creator_id: item.post?.user_id ?? item.comment.user_id,
        community_id: item.community?.id ?? 0,
        removed: false,
        locked: false,
        published: item.comment.published,
        nsfw: false,
        featured_community: false,
        featured_local: false,
        ap_id: item.post?.ap_id ?? item.comment.ap_id,
        local: false,
        language_id: item.comment.language_id,
      },
      community: {
        id: item.community?.id ?? 0,
        name: item.community?.name ?? "",
        title: item.community?.title ?? "",
        removed: false,
        published: item.comment.published,
        deleted: false,
        nsfw: false,
        actor_id: item.community?.actor_id ?? "",
        local: false,
        hidden: false,
        posting_restricted_to_mods: false,
        instance_id: 1,
      },
      counts: {
        comment_id: item.counts.comment_id,
        score: item.counts.score,
        upvotes: item.counts.upvotes,
        downvotes: item.counts.downvotes,
        published: item.counts.published,
        child_count: item.counts.child_count,
      },
      creator_banned_from_community: item.creator_banned_from_community,
      creator_is_moderator: item.creator_is_moderator,
      creator_is_admin: item.creator_is_admin,
      subscribed: "NotSubscribed",
      saved: item.saved,
      creator_blocked: item.creator_blocked,
      my_vote: item.my_vote,
    })),
    sourceHost
  );
}

export function normalizePieFedSubscribedCommunity(
  community: PieFedCommunity
): SubscribedCommunitySummary {
  const baseName = stripDomain(community.name);
  return {
    id: community.id,
    slug: toCommunitySlug({
      name: community.name,
      actor_id: buildCommunityActorId(community),
    }),
    handle: formatCommunityHandle(baseName),
    name: baseName,
    title: stripDomain(community.title || baseName),
    icon: community.icon ?? undefined,
    nsfw: Boolean(community.nsfw),
    lemmyName: toPieFedCommunityAddress(community),
  };
}

export function normalizePieFedSiteProfile(
  data: PieFedSiteResponse,
  instanceHost: string
): {
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
} {
  const myUser = data.my_user;
  if (!myUser?.local_user_view?.person) {
    throw new Error("PieFed session is invalid or expired.");
  }

  const person = myUser.local_user_view.person;
  const localUser = myUser.local_user_view.local_user;
  const cleanHost = instanceHost.trim().toLowerCase();
  const cleanName = stripDomain(person.user_name);

  const subscribedCommunities: SubscribedCommunitySummary[] = (
    myUser.follows ?? []
  ).map((f) => normalizePieFedSubscribedCommunity(f.community));

  return {
    user: {
      id: person.id,
      username: cleanName,
      handle: formatAuthorHandle(cleanName),
      displayName: stripDomain(person.title || cleanName),
      avatar: person.avatar ?? undefined,
      instanceHost: cleanHost,
      fullHandle: `${cleanName}@${cleanHost}`,
      showNsfw: Boolean(localUser?.show_nsfw),
      blurNsfw: Boolean(localUser?.show_nsfl),
      platform: "piefed",
    },
    subscribedCommunities,
  };
}

export function normalizePieFedUserProfile(
  data: PieFedGetUserResponse,
  sourceHost: string
): UserProfileData {
  const pv = data.person_view;
  const p = pv.person;
  const cleanName = stripDomain(p.user_name);
  const personHost = extractHost(p.actor_id) ?? sourceHost;

  const posts = (data.posts ?? [])
    .filter((item) => !item.post.deleted && !item.post.removed)
    .map((item) => normalizePieFedPost(item, sourceHost));

  const comments: ProfileCommentItem[] = (data.comments ?? [])
    .filter((item) => !item.comment.deleted && !item.comment.removed)
    .map((item) => {
      const node = normalizePieFedSingleComment(item, sourceHost);
      const commSlug = item.community
        ? toCommunitySlug({
            name: item.community.name,
            actor_id: buildCommunityActorId(item.community, sourceHost),
          })
        : undefined;
      return {
        ...node,
        postTitle: item.post?.title,
        communitySlug: commSlug,
        communityHandle: item.community
          ? formatCommunityHandle(item.community.name)
          : undefined,
      };
    });

  return {
    person: {
      id: p.id,
      handle: cleanName,
      displayName: stripDomain(p.title || cleanName),
      bio: p.about || undefined,
      avatar: p.avatar ?? undefined,
      banner: p.banner ?? undefined,
      actorId: p.actor_id,
      isBot: p.bot,
      isAdmin: pv.is_admin,
      publishedAt: p.published ?? "",
      instanceHost: personHost,
      fullHandle: `${cleanName}@${personHost}`,
      postCount: pv.counts?.post_count ?? posts.length,
      commentCount: pv.counts?.comment_count ?? comments.length,
    },
    posts,
    comments,
  };
}
