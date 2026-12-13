"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Loader2,
  MessageSquare,
  PenSquare,
  Plus,
  User,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { PostCard } from "@/components/feed/PostCard";
import {
  formatCompactNumber,
  formatRelativeTime,
} from "@/lib/lemmy/normalizers";
import type { FeedPost, FeedSort, UserProfileData } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";

export function ProfileSignInPrompt() {
  const { openLogin, openSignup } = useAuthStore();
  return (
    <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-6 sm:p-8 text-center space-y-4">
      <div className="h-12 w-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mx-auto">
        <User className="h-6 w-6" />
      </div>
      <div className="space-y-1">
        <h1 className="text-lg font-extrabold text-[var(--text-primary)]">
          Sign in to view your profile
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-md mx-auto">
          View your posts and comments, and edit or delete your submissions from
          your profile page.
        </p>
      </div>
      <div className="flex items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={openLogin}
          className="h-9 px-5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          Log In
        </button>
        <button
          type="button"
          onClick={openSignup}
          className="h-9 px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold transition-colors cursor-pointer"
        >
          Sign Up
        </button>
      </div>
    </div>
  );
}

export function ProfileView({
  slug,
  initialProfile,
  initialIncludeNsfw = false,
  initialHasSession = false,
}: {
  slug: string;
  initialProfile?: UserProfileData;
  initialIncludeNsfw?: boolean;
  initialHasSession?: boolean;
}) {
  const queryClient = useQueryClient();
  const { user, initialized } = useAuthStore();
  const [tab, setTab] = useState<"posts" | "comments">("posts");
  const [sort, setSort] = useState<FeedSort>("New");

  const includeNsfw = initialized
    ? Boolean(user?.showNsfw)
    : initialHasSession && initialIncludeNsfw;

  const queryKey = [
    "profile",
    slug,
    sort,
    includeNsfw ? "nsfw" : "sfw",
    user?.fullHandle ?? "anon",
  ];
  const canUseInitialProfile =
    sort === "New" &&
    Boolean(initialProfile) &&
    includeNsfw === initialIncludeNsfw &&
    (!initialized || Boolean(user) === initialHasSession);

  const { data, isLoading, isFetching, error, refetch } =
    useQuery<UserProfileData>({
      queryKey,
      staleTime: 30 * 1000,
      initialData: canUseInitialProfile ? initialProfile : undefined,
      queryFn: async () => {
        const authParam = user ? "&auth=1" : "";
        const res = await fetch(
          `/api/lemmy/profile?slug=${encodeURIComponent(
            slug
          )}&sort=${sort}&nsfw=${includeNsfw ? "1" : "0"}${authParam}`
        );
        if (!res.ok) {
          throw new Error("Could not load profile.");
        }
        return (await res.json()) as UserProfileData;
      },
    });

  if (isLoading && !data) {
    return (
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-10 flex items-center justify-center gap-2 text-sm text-[var(--text-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
        <span>Loading profile…</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-8 text-center space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Could not load this user profile right now.
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="h-9 px-4 rounded-full bg-[var(--accent)] text-white text-xs font-bold cursor-pointer"
        >
          Try Again
        </button>
      </div>
    );
  }

  const { person, posts, comments } = data;
  const isOwnProfile = Boolean(
    user &&
      (user.fullHandle.toLowerCase() === person.fullHandle.toLowerCase() ||
        (user.instanceHost.toLowerCase() ===
          person.instanceHost.toLowerCase() &&
          user.id === person.id))
  );

  const handlePostUpdated = (updated: FeedPost) => {
    queryClient.setQueryData<UserProfileData>(queryKey, (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        posts: prev.posts.map((p) => (p.id === updated.id ? updated : p)),
      };
    });
  };

  const handlePostDeleted = (postId: number) => {
    queryClient.setQueryData<UserProfileData>(queryKey, (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        person: {
          ...prev.person,
          postCount: Math.max(0, prev.person.postCount - 1),
        },
        posts: prev.posts.filter((p) => p.id !== postId),
      };
    });
  };

  return (
    <div className="space-y-3">
      {/* Profile Header */}
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] overflow-hidden">
        <div className="h-24 sm:h-28 bg-gradient-to-r from-[var(--accent)]/85 via-lime-600/70 to-amber-500/60 relative">
          {person.banner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={person.banner}
              alt=""
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="px-4 pb-4">
          <div className="flex items-end justify-between gap-3 -mt-8 relative z-10 flex-wrap">
            <div className="flex items-end gap-3 min-w-0">
              {person.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={person.avatar}
                  alt={person.displayName}
                  className="h-16 w-16 rounded-full object-cover ring-4 ring-[var(--bg-surface)] bg-[var(--bg-surface)] shrink-0"
                />
              ) : (
                <span className="h-16 w-16 rounded-full bg-[var(--accent)] text-white flex items-center justify-center ring-4 ring-[var(--bg-surface)] shrink-0">
                  <User className="h-7 w-7" />
                </span>
              )}
              <div className="pt-9 min-w-0">
                <h1 className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)] truncate">
                  {person.displayName}
                </h1>
                <p className="text-xs text-[var(--text-secondary)] truncate">
                  {person.instanceHost}
                </p>
              </div>
            </div>

            {isOwnProfile && (
              <Link
                href="/submit"
                prefetch={false}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold transition-colors shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Post</span>
              </Link>
            )}
          </div>

          {person.bio && (
            <div className="mt-3 text-xs sm:text-sm text-[var(--text-secondary)]">
              <MarkdownContent content={person.bio} compact />
            </div>
          )}

          <div className="mt-3 flex items-center flex-wrap gap-4 text-xs text-[var(--text-secondary)] pt-3 border-t border-[var(--border-subtle)]">
            <span className="inline-flex items-center gap-1">
              <PenSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
              <strong className="text-[var(--text-primary)] tabular-nums">
                {formatCompactNumber(person.postCount)}
              </strong>{" "}
              posts
            </span>
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
              <strong className="text-[var(--text-primary)] tabular-nums">
                {formatCompactNumber(person.commentCount)}
              </strong>{" "}
              comments
            </span>
            <span
              className="inline-flex items-center gap-1"
              suppressHydrationWarning
            >
              <Calendar className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Joined {formatRelativeTime(person.publishedAt)}
            </span>
          </div>

          {/* Tabs & Sort */}
          <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab("posts")}
                className={cn(
                  "px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer",
                  tab === "posts"
                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                Posts ({posts.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("comments")}
                className={cn(
                  "px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer",
                  tab === "comments"
                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                Comments ({comments.length})
              </button>
            </div>

            <div className="flex items-center gap-2">
              {isFetching && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              )}
              <select
                aria-label="Sort profile items"
                value={sort}
                onChange={(e) => setSort(e.target.value as FeedSort)}
                className="h-8 px-2.5 rounded-full bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] cursor-pointer"
              >
                <option value="New">New</option>
                <option value="Hot">Hot</option>
                <option value="Top">Top</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Tab Content */}
      {tab === "posts" ? (
        posts.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0">
            <p className="text-sm text-[var(--text-secondary)]">
              No posts yet.
            </p>
            {isOwnProfile && (
              <Link
                href="/submit"
                prefetch={false}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create your first post</span>
              </Link>
            )}
          </div>
        ) : (
          <div className="space-y-0 lg:space-y-3">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                showOwnerActions={isOwnProfile}
                onPostUpdated={handlePostUpdated}
                onPostDeleted={handlePostDeleted}
              />
            ))}
          </div>
        )
      ) : comments.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)] mx-3 lg:mx-0">
          No comments yet.
        </div>
      ) : (
        <div className="space-y-0 lg:space-y-3">
          {comments.map((comment) => (
            <div
              key={comment.id}
              className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-4 space-y-2"
            >
              <div className="flex items-center flex-wrap gap-1.5 text-xs text-[var(--text-secondary)]">
                {comment.communityHandle && comment.communitySlug && (
                  <>
                    <Link
                      href={`/c/${comment.communitySlug}`}
                      prefetch={false}
                      className="font-semibold text-[var(--text-primary)] hover:underline"
                    >
                      {comment.communityHandle}
                    </Link>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <Link
                  href={`/post/${comment.postId}`}
                  prefetch={false}
                  className="hover:underline truncate max-w-md font-medium text-[var(--text-primary)]"
                >
                  {comment.postTitle || `Post #${comment.postId}`}
                </Link>
                <span aria-hidden="true">·</span>
                <span suppressHydrationWarning>
                  {formatRelativeTime(comment.publishedAt)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-semibold">
                  {comment.score} {comment.score === 1 ? "point" : "points"}
                </span>
              </div>
              <div className="text-sm text-[var(--text-primary)]">
                <MarkdownContent content={comment.content} compact />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
