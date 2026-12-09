"use client";

import {
  ArrowBigDown,
  ArrowBigUp,
  Check,
  MessageSquare,
  Pin,
  Share2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import {
  formatCompactNumber,
  formatRelativeTime,
} from "@/lib/lemmy/normalizers";
import type { FeedPost } from "@/lib/lemmy/types";
import { PostMediaPreview } from "./PostMediaPreview";

export function PostCard({
  post,
  hideCommunity = false,
}: {
  post: FeedPost;
  hideCommunity?: boolean;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [voteNotice, setVoteNotice] = useState(false);

  const postUrl = `/post/${post.id}`;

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

  const handleReadOnlyVote = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setVoteNotice(true);
    setTimeout(() => setVoteNotice(false), 2000);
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
        <span>Posted by {post.author.handle}</span>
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
        <div
          className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] h-8 relative"
          title="Read-only score"
        >
          <button
            type="button"
            onClick={handleReadOnlyVote}
            aria-label="Upvote (read-only preview)"
            className="h-full px-2 rounded-l-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors"
          >
            <ArrowBigUp className="h-4 w-4" />
          </button>
          <span className="text-xs font-bold px-0.5 tabular-nums">
            {formatCompactNumber(post.score)}
          </span>
          <button
            type="button"
            onClick={handleReadOnlyVote}
            aria-label="Downvote (read-only preview)"
            className="h-full px-2 rounded-r-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-indigo-500 transition-colors"
          >
            <ArrowBigDown className="h-4 w-4" />
          </button>
        </div>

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

        {voteNotice && (
          <span className="text-[11px] text-[var(--text-muted)] animate-pulse">
            Read-only mode
          </span>
        )}
      </div>
    </article>
  );
}
