"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  FeedListing,
  FeedPage,
  FeedPost,
  FeedSort,
  TopPeriod,
} from "@/lib/lemmy/types";
import { useAuthStore } from "@/stores/auth";
import { PostCard } from "./PostCard";
import { SortBar } from "./SortBar";

type FeedSource =
  | { mode: "listing"; listing: FeedListing }
  | { mode: "community"; communitySlug: string }
  | { mode: "topic"; topicSlug: string };

function PostSkeleton() {
  return (
    <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-4 animate-pulse space-y-3">
      <div className="flex items-center gap-2">
        <div className="h-5 w-5 rounded-full bg-[var(--bg-subtle)]" />
        <div className="h-3 w-36 rounded bg-[var(--bg-subtle)]" />
      </div>
      <div className="h-5 w-3/4 rounded bg-[var(--bg-subtle)]" />
      <div className="h-44 w-full rounded-xl bg-[var(--bg-subtle)]" />
      <div className="flex gap-2">
        <div className="h-8 w-20 rounded-full bg-[var(--bg-subtle)]" />
        <div className="h-8 w-16 rounded-full bg-[var(--bg-subtle)]" />
        <div className="h-8 w-16 rounded-full bg-[var(--bg-subtle)]" />
      </div>
    </div>
  );
}

export function PostFeed({
  source,
  initialPage,
  hideCommunity = false,
  initialIncludeNsfw = false,
  initialHasSession = false,
}: {
  source: FeedSource;
  initialPage?: FeedPage;
  hideCommunity?: boolean;
  initialIncludeNsfw?: boolean;
  initialHasSession?: boolean;
}) {
  const user = useAuthStore((s) => s.user);
  const initialized = useAuthStore((s) => s.initialized);
  const [sort, setSort] = useState<FeedSort>("Hot");
  const [topPeriod, setTopPeriod] = useState<TopPeriod>("TopDay");
  const sentinelRef = useRef<HTMLDivElement>(null);

  const includeNsfw = initialized
    ? Boolean(user?.showNsfw)
    : initialHasSession && initialIncludeNsfw;

  const isDefaultView = sort === "Hot" && topPeriod === "TopDay";
  const canUseInitialPage =
    isDefaultView &&
    Boolean(initialPage) &&
    includeNsfw === initialIncludeNsfw &&
    (!initialized || Boolean(user) === initialHasSession);

  const queryKey = [
    "feed",
    source.mode,
    source.mode === "listing"
      ? source.listing
      : source.mode === "community"
        ? source.communitySlug
        : source.topicSlug,
    sort,
    sort === "Top" ? topPeriod : "none",
    includeNsfw ? "nsfw" : "sfw",
    user?.fullHandle ?? "anon",
  ];

  const {
    data,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    refetch,
  } = useInfiniteQuery<FeedPage>({
    queryKey,
    staleTime: 60 * 1000,
    initialPageParam: undefined as string | undefined,
    initialData: canUseInitialPage
      ? {
          pages: [initialPage!],
          pageParams: [undefined],
        }
      : undefined,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({
        sort,
        nsfw: includeNsfw ? "1" : "0",
      });
      if (user) params.set("auth", "1");
      if (sort === "Top") params.set("topPeriod", topPeriod);
      if (typeof pageParam === "string" && pageParam) {
        params.set("cursor", pageParam);
      }

      let endpoint = "/api/lemmy/posts";
      if (source.mode === "listing") {
        params.set("listing", source.listing);
      } else if (source.mode === "community") {
        params.set("community", source.communitySlug);
      } else {
        endpoint = "/api/lemmy/topic";
        params.set("slug", source.topicSlug);
      }

      const res = await fetch(`${endpoint}?${params.toString()}`);
      if (!res.ok) {
        throw new Error("Could not load posts right now.");
      }
      return (await res.json()) as FeedPage;
    },
    getNextPageParam: (lastPage) => lastPage.nextPage || undefined,
  });

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { rootMargin: "400px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  // Deduplicate posts across cursor pages cleanly
  const posts = useMemo(() => {
    const out: FeedPost[] = [];
    const seen = new Set<number>();
    for (const page of data?.pages ?? []) {
      for (const post of page.posts) {
        if (!seen.has(post.id)) {
          seen.add(post.id);
          out.push(post);
        }
      }
    }
    return out;
  }, [data?.pages]);

  return (
    <div>
      <SortBar
        sort={sort}
        topPeriod={topPeriod}
        onSortChange={setSort}
        onTopPeriodChange={setTopPeriod}
      />

      {isLoading ? (
        <div className="space-y-0 lg:space-y-3">
          <PostSkeleton />
          <PostSkeleton />
          <PostSkeleton />
        </div>
      ) : error && posts.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0 mt-3 lg:mt-0">
          <AlertCircle className="h-8 w-8 text-[var(--accent)] mx-auto" />
          <p className="text-sm text-[var(--text-secondary)]">
            Unable to load posts right now.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-semibold hover:bg-[var(--accent-hover)] transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Try Again
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)] mx-3 lg:mx-0 mt-3 lg:mt-0">
          No posts found in this feed yet.
        </div>
      ) : (
        <div className="space-y-0 lg:space-y-3">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              hideCommunity={hideCommunity}
            />
          ))}
        </div>
      )}

      {/* Infinite Scroll Sentinel */}
      <div ref={sentinelRef} className="py-6 flex justify-center">
        {isFetchingNextPage && (
          <div className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            <span>Loading more posts…</span>
          </div>
        )}
        {!hasNextPage && posts.length > 0 && !isLoading && (
          <span className="text-xs text-[var(--text-muted)]">
            You&apos;ve reached the end of this feed
          </span>
        )}
      </div>
    </div>
  );
}
