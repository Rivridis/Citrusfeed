"use client";

import {
  Check,
  MessageSquare,
  Pin,
  Share2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { VoteControl } from "@/components/common/VoteControl";
import { PostActionsControl } from "@/components/post/PostActionsControl";
import {
  formatCompactNumber,
  formatRelativeTime,
  isOwnContent,
  toUserSlug,
} from "@/lib/lemmy/normalizers";
import type { FeedPost } from "@/lib/lemmy/types";
import { useAuthStore } from "@/stores/auth";
import { PostMediaPreview } from "./PostMediaPreview";

export const PostCard = memo(function PostCard({
  post,
  hideCommunity = false,
  showOwnerActions = false,
  onPostUpdated,
  onPostDeleted,
}: {
  post: FeedPost;
  hideCommunity?: boolean;
  showOwnerActions?: boolean;
  onPostUpdated?: (updated: FeedPost) => void;
  onPostDeleted?: (postId: number) => void;
}) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [copied, setCopied] = useState(false);

  const activeReadHost = user?.instanceHost?.toLowerCase() ?? "lemmy.world";
  const isCrossHostPost =
    Boolean(post.sourceHost) &&
    post.sourceHost!.toLowerCase() !== activeReadHost;
  const postUrl = isCrossHostPost
    ? `/post/${post.id}?host=${encodeURIComponent(post.sourceHost!)}${
        post.apId ? `&ap=${encodeURIComponent(post.apId)}` : ""
      }`
    : `/post/${post.id}`;
  const isOwnPost =
    showOwnerActions &&
    isOwnContent({ user, author: post.author, sourceHost: post.sourceHost });

  const handleShare = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${postUrl}`
        : postUrl;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: post.title, url: fullUrl });
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleCardNavigation = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("a, button, video, iframe")) return;
    router.push(postUrl);
  };

  return (
    <article className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] lg:hover:border-[var(--border-strong)] transition-colors px-3.5 py-3 sm:px-4 sm:py-3.5">
      {/* Meta Header */}
      <div className="flex items-center flex-wrap gap-x-1.5 gap-y-1 text-xs text-[var(--text-secondary)]">
        {!hideCommunity && (
          <>
            <Link
              href={`/c/${post.community.slug}`}
              prefetch={false}
              className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] hover:underline"
            >
              <CommunityAvatar
                name={post.community.name}
                icon={post.community.icon}
                size="xs"
              />
              <span>{post.community.handle}</span>
            </Link>
            <span aria-hidden="true">·</span>
          </>
        )}
        <Link
          href={`/u/${toUserSlug(post.author)}`}
          prefetch={false}
          onClick={(e) => e.stopPropagation()}
          className="hover:underline"
        >
          Posted by {post.author.handle}
        </Link>
        <span aria-hidden="true">·</span>
        <time dateTime={post.publishedAt} suppressHydrationWarning>
          {formatRelativeTime(post.publishedAt)}
        </time>

        {post.pinned && (
          <span className="inline-flex items-center gap-0.5 ml-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase">
            <Pin className="h-2.5 w-2.5" />
            Pinned
          </span>
        )}
        {post.nsfw && (
          <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[10px] font-bold uppercase">
            NSFW
          </span>
        )}
      </div>

      {/* Post Title */}
      <Link href={postUrl} prefetch={false} className="block mt-1.5 group">
        <h2 className="text-[16px] sm:text-[17px] font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
          {post.title}
        </h2>
      </Link>

      {/* Media / Body Preview (non-<a> container prevents invalid nested links) */}
      <div onClick={handleCardNavigation} className="cursor-pointer">
        <PostMediaPreview post={post} />
      </div>

      {/* Action Pills */}
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <VoteControl
          kind="post"
          id={post.id}
          initialScore={post.score}
          initialVote={post.myVote}
          apId={post.apId}
          sourceHost={post.sourceHost}
          variant="pill"
        />

        <Link
          href={postUrl}
          prefetch={false}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors"
        >
          <MessageSquare className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <span className="tabular-nums">
            {formatCompactNumber(post.commentsCount)}
          </span>
        </Link>

        <button
          type="button"
          onClick={handleShare}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Share2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>Share</span>
            </>
          )}
        </button>

        {isOwnPost && (
          <PostActionsControl
            post={post}
            onPostUpdated={onPostUpdated}
            onPostDeleted={onPostDeleted}
          />
        )}
      </div>
    </article>
  );
});
