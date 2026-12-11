"use client";

import {
  ArrowLeft,
  Check,
  Info,
  Lock,
  MessageSquare,
  Share2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CommentSection } from "@/components/comments/CommentSection";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { VoteControl } from "@/components/common/VoteControl";
import { CommunityInfoPanel } from "@/components/community/CommunityInfoPanel";
import { PostMediaPreview } from "@/components/feed/PostMediaPreview";
import { PostActionsControl } from "@/components/post/PostActionsControl";
import {
  formatCompactNumber,
  formatRelativeTime,
  isOwnContent,
  toUserSlug,
} from "@/lib/lemmy/normalizers";
import type { FeedPost, PostDetailData } from "@/lib/lemmy/types";
import { useAuthStore } from "@/stores/auth";

export function PostThreadView({
  data,
  initialHasSession = false,
}: {
  data: PostDetailData;
  initialHasSession?: boolean;
}) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { community, comments } = data;
  const [post, setPost] = useState<FeedPost>(data.post);
  const [deleted, setDeleted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mobileAboutOpen, setMobileAboutOpen] = useState(false);

  const isOwnPost = isOwnContent({
    user,
    author: post.author,
    sourceHost: post.sourceHost,
  });

  const handleShare = async () => {
    const fullUrl =
      typeof window !== "undefined" ? window.location.href : `/post/${post.id}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: post.title, url: fullUrl });
        return;
      } catch {
        // Fallback
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  if (deleted) {
    return (
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-8 text-center space-y-3">
        <h1 className="text-lg font-bold text-[var(--text-primary)]">
          Post deleted
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          This post has been removed.
        </p>
        <div className="flex items-center justify-center gap-2">
          <Link
            href={`/c/${community.slug}`}
            prefetch={false}
            className="px-4 py-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)]"
          >
            Back to {community.handle}
          </Link>
          <Link
            href="/profile"
            prefetch={false}
            className="px-4 py-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold"
          >
            Go to Profile
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Main Post Card */}
      <article className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-3.5 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label="Back to feed"
              className="p-1.5 -ml-1 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <Link
                href={`/c/${community.slug}`}
                prefetch={false}
                className="shrink-0"
              >
                <CommunityAvatar
                  name={community.name}
                  icon={community.icon}
                  size="sm"
                />
              </Link>
              <div className="min-w-0">
                <Link
                  href={`/c/${community.slug}`}
                  prefetch={false}
                  className="block text-xs font-bold text-[var(--text-primary)] hover:underline truncate"
                >
                  {community.handle}
                </Link>
                <div
                  className="text-[11px] text-[var(--text-secondary)] truncate"
                  suppressHydrationWarning
                >
                  Posted by{" "}
                  <Link
                    href={`/u/${toUserSlug(post.author)}`}
                    prefetch={false}
                    className="hover:underline font-medium text-[var(--text-primary)]"
                  >
                    {post.author.handle}
                  </Link>{" "}
                  · {formatRelativeTime(post.publishedAt)}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileAboutOpen((v) => !v)}
            className="xl:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
          >
            <Info className="h-3.5 w-3.5" />
            <span>About</span>
          </button>
        </div>

        {/* Mobile inline Community Info */}
        {mobileAboutOpen && (
          <div className="xl:hidden mb-4">
            <CommunityInfoPanel community={community} showVisitButton />
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          {post.nsfw && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold uppercase">
              NSFW
            </span>
          )}
          {post.locked && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-bold uppercase">
              <Lock className="h-2.5 w-2.5" />
              Locked
            </span>
          )}
        </div>

        <h1 className="text-lg sm:text-xl font-bold leading-snug text-[var(--text-primary)] mt-1">
          {post.title}
        </h1>

        <PostMediaPreview post={post} expanded />

        {/* Action Bar */}
        <div className="mt-4 flex items-center gap-2 flex-wrap">
          <VoteControl
            kind="post"
            id={post.id}
            initialScore={post.score}
            initialVote={post.myVote}
            apId={post.apId}
            sourceHost={post.sourceHost}
            variant="pill"
          />

          <div className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--bg-subtle)] text-xs font-semibold">
            <MessageSquare className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>{formatCompactNumber(post.commentsCount)}</span>
          </div>

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold transition-colors"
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
              onPostUpdated={(updated) => setPost(updated)}
              onPostDeleted={() => setDeleted(true)}
            />
          )}
        </div>
      </article>

      <CommentSection
        postId={post.id}
        postApId={post.apId}
        sourceHost={post.sourceHost}
        postLocked={post.locked}
        postAuthorId={post.author.id}
        initialComments={comments}
        commentsCount={post.commentsCount}
        initialHasSession={initialHasSession}
      />
    </div>
  );
}
