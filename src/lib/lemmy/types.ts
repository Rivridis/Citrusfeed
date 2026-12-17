export type FeedSort = "Hot" | "Top" | "New";
export type TopPeriod = "TopDay" | "TopWeek" | "TopMonth" | "TopAll";
export type CommentSort = "Top" | "Hot" | "New" | "Old";
export type FeedListing = "Popular" | "All" | "Subscribed";

export interface RawLemmyCommunity {
  id: number;
  name: string;
  title: string;
  description?: string;
  removed?: boolean;
  published: string;
  updated?: string;
  deleted?: boolean;
  nsfw: boolean;
  actor_id: string;
  local?: boolean;
  icon?: string;
  banner?: string;
}

export interface RawLemmyPerson {
  id: number;
  name: string;
  display_name?: string;
  avatar?: string;
  banner?: string;
  bio?: string;
  banned?: boolean;
  published: string;
  actor_id: string;
  bot_account?: boolean;
  deleted?: boolean;
}

export interface RawLemmyPersonView {
  person: RawLemmyPerson;
  counts: {
    person_id: number;
    post_count: number;
    comment_count: number;
  };
  is_admin?: boolean;
}

export interface RawLemmyPost {
  id: number;
  name: string;
  url?: string;
  body?: string;
  creator_id: number;
  community_id: number;
  removed: boolean;
  locked: boolean;
  published: string;
  updated?: string;
  deleted: boolean;
  nsfw: boolean;
  embed_title?: string;
  embed_description?: string;
  thumbnail_url?: string;
  ap_id: string;
  featured_community?: boolean;
  featured_local?: boolean;
  url_content_type?: string;
}

export interface RawLemmyPostView {
  post: RawLemmyPost;
  creator: RawLemmyPerson;
  community: RawLemmyCommunity;
  creator_is_moderator?: boolean;
  creator_is_admin?: boolean;
  my_vote?: number;
  image_details?: {
    link: string;
    width?: number;
    height?: number;
    content_type?: string;
  };
  counts: {
    post_id: number;
    comments: number;
    score: number;
    upvotes: number;
    downvotes: number;
    published: string;
    newest_comment_time?: string;
  };
}

export interface RawLemmyCommunityView {
  community: RawLemmyCommunity;
  counts: {
    community_id: number;
    subscribers: number;
    posts: number;
    comments: number;
    users_active_day?: number;
    users_active_week?: number;
    users_active_month?: number;
    users_active_half_year?: number;
  };
}

export interface RawLemmyCommentView {
  comment: {
    id: number;
    creator_id: number;
    post_id: number;
    content: string;
    removed: boolean;
    published: string;
    updated?: string;
    deleted: boolean;
    ap_id: string;
    path: string;
    distinguished?: boolean;
  };
  creator: RawLemmyPerson;
  post?: {
    id: number;
    name: string;
  };
  community?: RawLemmyCommunity;
  creator_is_moderator?: boolean;
  creator_is_admin?: boolean;
  my_vote?: number;
  counts: {
    comment_id: number;
    score: number;
    upvotes: number;
    downvotes: number;
    published: string;
    child_count: number;
  };
}

export type PostMediaKind = "text" | "image" | "gallery" | "video" | "link";

export interface PostMedia {
  kind: PostMediaKind;
  images: string[];
  thumbnailUrl?: string;
  externalUrl?: string;
  domain?: string;
  embedTitle?: string;
  embedDescription?: string;
  videoEmbedUrl?: string;
  width?: number;
  height?: number;
}

export interface CleanCommunity {
  id: number;
  /** Clean URL slug, e.g. "gaming" or "gaming~lemmy.ml" */
  slug: string;
  /** Clean handle without @domain, e.g. "c/gaming" */
  handle: string;
  /** Raw community short name, e.g. "gaming" */
  name: string;
  /** Display title */
  title: string;
  description?: string;
  icon?: string;
  banner?: string;
  nsfw: boolean;
  subscribers: number;
  postsCount: number;
  activeWeek?: number;
  activeMonth?: number;
  activeHalfYear?: number;
  /** Tucked inside Community Info disclosure only */
  sourceAddress: string;
}

export interface CleanAuthor {
  id: number;
  /** Clean username without @domain or u/ prefix, e.g. "alex" */
  handle: string;
  displayName: string;
  avatar?: string;
  actorId?: string;
  isBot?: boolean;
  isModerator?: boolean;
  isAdmin?: boolean;
}

export interface FeedPost {
  id: number;
  apId?: string;
  sourceHost?: string;
  platform?: "lemmy" | "piefed";
  title: string;
  body?: string;
  publishedAt: string;
  nsfw: boolean;
  pinned: boolean;
  locked: boolean;
  score: number;
  myVote?: 1 | -1 | 0;
  commentsCount: number;
  community: {
    id: number;
    slug: string;
    handle: string;
    name: string;
    title: string;
    icon?: string;
    nsfw: boolean;
  };
  author: CleanAuthor;
  media: PostMedia;
}

export interface CommentNode {
  id: number;
  postId: number;
  apId?: string;
  sourceHost?: string;
  content: string;
  publishedAt: string;
  updatedAt?: string;
  score: number;
  myVote?: 1 | -1 | 0;
  childCount: number;
  depth: number;
  removed: boolean;
  deleted: boolean;
  distinguished: boolean;
  author: CleanAuthor;
  children: CommentNode[];
}

export interface FeedPage {
  posts: FeedPost[];
  nextPage?: string;
}

export interface PostDetailData {
  post: FeedPost;
  community: CleanCommunity;
  comments: CommentNode[];
}

export interface SearchData {
  posts: FeedPost[];
  communities: CleanCommunity[];
}

export interface ProfileCommentItem extends CommentNode {
  postTitle?: string;
  communitySlug?: string;
  communityHandle?: string;
}

export interface UserProfilePerson extends CleanAuthor {
  bio?: string;
  banner?: string;
  publishedAt: string;
  fullHandle: string;
  instanceHost: string;
  postCount: number;
  commentCount: number;
  isAdmin?: boolean;
}

export interface UserProfileData {
  person: UserProfilePerson;
  posts: FeedPost[];
  comments: ProfileCommentItem[];
}
