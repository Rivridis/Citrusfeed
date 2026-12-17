export interface PieFedPerson {
  id: number;
  user_name: string;
  title?: string | null;
  avatar?: string | null;
  banner?: string | null;
  about?: string;
  about_html?: string;
  actor_id: string;
  banned: boolean;
  bot: boolean;
  deleted: boolean;
  instance_id: number;
  local: boolean;
  published?: string;
  flair?: string;
}

export interface PieFedPersonAggregates {
  person_id: number;
  post_count: number;
  comment_count: number;
}

export interface PieFedPersonView {
  person: PieFedPerson;
  counts: PieFedPersonAggregates;
  is_admin: boolean;
  activity_alert?: boolean;
}

export interface PieFedCommunity {
  id: number;
  name: string;
  title: string;
  description?: string | null;
  icon?: string | null;
  banner?: string | null;
  actor_id: string;
  ap_domain?: string;
  nsfw: boolean;
  local: boolean;
  banned?: boolean;
  deleted: boolean;
  hidden: boolean;
  removed: boolean;
  restricted_to_mods: boolean;
  published: string;
  updated?: string;
}

export interface PieFedCommunityAggregates {
  id: number;
  post_count: number;
  post_reply_count: number;
  subscriptions_count: number;
  total_subscriptions_count: number;
  active_daily?: number;
  active_weekly?: number;
  active_monthly?: number;
  active_6monthly?: number;
  published: string;
}

export interface PieFedCommunityView {
  community: PieFedCommunity;
  counts: PieFedCommunityAggregates;
  subscribed: "Subscribed" | "NotSubscribed" | "Pending";
  blocked?: boolean;
  activity_alert?: boolean;
}

export interface PieFedPost {
  id: number;
  user_id: number;
  community_id: number;
  title: string;
  body?: string;
  url?: string;
  thumbnail_url?: string;
  small_thumbnail_url?: string;
  alt_text?: string;
  post_type?: string;
  ap_id: string;
  local: boolean;
  deleted: boolean;
  removed: boolean;
  locked: boolean;
  nsfw: boolean;
  sticky: boolean;
  language_id: number;
  published: string;
  updated?: string;
  image_details?: {
    width?: number;
    height?: number;
  } | null;
}

export interface PieFedPostAggregates {
  post_id: number;
  comments: number;
  score: number;
  upvotes: number;
  downvotes: number;
  published: string;
  newest_comment_time: string;
  cross_posts: number;
}

export interface PieFedPostView {
  post: PieFedPost;
  creator: PieFedPerson;
  community: PieFedCommunity;
  counts: PieFedPostAggregates;
  my_vote?: number;
  saved: boolean;
  read: boolean;
  hidden: boolean;
  subscribed: "Subscribed" | "NotSubscribed" | "Pending";
  banned_from_community: boolean;
  creator_banned_from_community: boolean;
  creator_is_admin: boolean;
  creator_is_moderator: boolean;
  unread_comments: number;
}

export interface PieFedComment {
  id: number;
  user_id: number;
  post_id: number;
  body: string;
  path: string;
  ap_id: string;
  local: boolean;
  deleted: boolean;
  removed: boolean;
  distinguished?: boolean;
  locked?: boolean;
  language_id: number;
  published: string;
  updated?: string;
}

export interface PieFedCommentAggregates {
  comment_id: number;
  child_count: number;
  score: number;
  upvotes: number;
  downvotes: number;
  published: string;
}

export interface PieFedCommentView {
  comment: PieFedComment;
  creator: PieFedPerson;
  community: PieFedCommunity;
  post?: PieFedPost;
  counts: PieFedCommentAggregates;
  my_vote?: number;
  saved: boolean;
  subscribed: string;
  creator_is_admin: boolean;
  creator_is_moderator: boolean;
  creator_banned_from_community: boolean;
  creator_blocked: boolean;
}

export interface PieFedPostReplyView {
  comment: PieFedComment;
  creator: PieFedPerson;
  community?: PieFedCommunity;
  post?: PieFedPost;
  counts: PieFedCommentAggregates;
  my_vote?: number;
  saved: boolean;
  subscribed: string;
  creator_is_admin: boolean;
  creator_is_moderator: boolean;
  creator_banned_from_community: boolean;
  creator_blocked: boolean;
  replies?: PieFedPostReplyView[];
}

export interface PieFedSiteResponse {
  site: {
    actor_id: string;
    name: string;
    description?: string;
    icon?: string | null;
    registration_mode?: string;
  };
  version: string;
  admins: PieFedPersonView[];
  my_user?: {
    local_user_view: {
      person: PieFedPerson;
      local_user: {
        show_nsfw: boolean;
        show_nsfl: boolean;
        show_read_posts: boolean;
        show_scores: boolean;
        default_listing_type: string;
        default_sort_type?: string;
        default_comment_sort_type: string;
      };
      counts: PieFedPersonAggregates;
    };
    follows: Array<{
      community: PieFedCommunity;
      follower: PieFedPerson;
    }>;
  };
}

export interface PieFedListPostsResponse {
  posts: PieFedPostView[];
  next_page?: string | null;
}

export interface PieFedGetPostResponse {
  post_view: PieFedPostView;
  community_view?: PieFedCommunityView;
}

export interface PieFedGetPostRepliesResponse {
  comments: PieFedPostReplyView[];
  next_page?: string | null;
}

export interface PieFedGetCommunityResponse {
  community_view: PieFedCommunityView;
}

export interface PieFedListCommunitiesResponse {
  communities: PieFedCommunityView[];
  next_page?: string | null;
}

export interface PieFedSearchResponse {
  type_: "Communities" | "Posts" | "Users" | "Url";
  communities: PieFedCommunityView[];
  posts: PieFedPostView[];
  users: PieFedPersonView[];
  comments: PieFedCommentView[];
}

export interface PieFedGetUserResponse {
  person_view: PieFedPersonView;
  posts: PieFedPostView[];
  comments: PieFedCommentView[];
}

export interface PieFedResolveObjectResponse {
  post?: PieFedPostView;
  comment?: PieFedCommentView;
  community?: PieFedCommunityView;
  person?: PieFedPersonView;
}
