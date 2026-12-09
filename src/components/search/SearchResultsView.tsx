"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { PostCard } from "@/components/feed/PostCard";
import type {
  PublicUserProfile,
  SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { FeedSort, SearchData } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";

export function SearchResultsView({
  initialQuery,
  initialData,
  initialAuthenticated = false,
}: {
  initialQuery: string;
  initialData?: SearchData;
  initialAuthenticated?: boolean;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user, setSessionData, openLogin } = useAuthStore();
  const requestAdultConfirmation = usePreferencesStore(
    (s) => s.requestAdultConfirmation
  );
  const [input, setInput] = useState(initialQuery);
  const [tab, setTab] = useState<"posts" | "communities">("posts");
  const [sort, setSort] = useState<FeedSort>("Hot");
  const [localNsfwFilter, setLocalNsfwFilter] = useState(true);
  const [updatingNsfw, setUpdatingNsfw] = useState(false);

  const includeNsfw = user ? (user.showNsfw ?? true) && localNsfwFilter : false;

  const { data, isFetching } = useQuery<SearchData>({
    queryKey: [
      "search",
      initialQuery,
      sort,
      user?.fullHandle ?? "anon",
      includeNsfw,
    ],
    initialData:
      initialQuery &&
      initialData &&
      sort === "Hot" &&
      Boolean(user) === initialAuthenticated &&
      localNsfwFilter
        ? initialData
        : undefined,
    enabled: Boolean(initialQuery.trim()),
    queryFn: async () => {
      const res = await fetch(
        `/api/lemmy/search?q=${encodeURIComponent(
          initialQuery
        )}&sort=${sort}&nsfw=${includeNsfw ? "1" : "0"}`
      );
      if (!res.ok) throw new Error("Search failed");
      return (await res.json()) as SearchData;
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const handleToggleSearchNsfw = async () => {
    if (!user) {
      openLogin();
      return;
    }

    const nextEnabled = !includeNsfw;
    const applyNsfwToggle = async () => {
      setLocalNsfwFilter(nextEnabled);

      if (nextEnabled && user.showNsfw === false) {
        setUpdatingNsfw(true);
        try {
          const res = await fetch("/api/lemmy/auth/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ showNsfw: true }),
          });
          if (res.ok) {
            const updated = (await res.json()) as {
              user: PublicUserProfile;
              subscribedCommunities: SubscribedCommunitySummary[];
            };
            setSessionData(updated.user, updated.subscribedCommunities);
          }
        } finally {
          setUpdatingNsfw(false);
        }
      }

      await queryClient.invalidateQueries({ queryKey: ["search"] });
    };

    if (nextEnabled) {
      requestAdultConfirmation(applyNsfwToggle);
    } else {
      await applyNsfwToggle();
    }
  };

  const posts = data?.posts ?? [];
  const communities = data?.communities ?? [];

  return (
    <div className="space-y-3">
      {/* Search Header Card */}
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-4">
        <form onSubmit={handleSubmit} className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-secondary)]" />
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search posts and communities..."
            className="w-full h-10 pl-10 pr-24 rounded-full bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
          <button
            type="submit"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 px-3.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold transition-colors"
          >
            Search
          </button>
        </form>

        {initialQuery && (
          <div className="mt-3 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab("posts")}
                className={cn(
                  "px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer",
                  tab === "posts"
                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                Posts ({posts.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("communities")}
                className={cn(
                  "px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer",
                  tab === "communities"
                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                Communities ({communities.length})
              </button>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Sort search results"
                value={sort}
                onChange={(e) => setSort(e.target.value as FeedSort)}
                className="h-8 px-2.5 rounded-full bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] cursor-pointer"
              >
                <option value="Hot">Active</option>
                <option value="Top">Top (Month)</option>
                <option value="New">New</option>
              </select>

              <button
                type="button"
                disabled={updatingNsfw}
                onClick={handleToggleSearchNsfw}
                title={
                  user
                    ? "Toggle NSFW items in search results"
                    : "Sign in to include NSFW search results"
                }
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60",
                  includeNsfw
                    ? "bg-rose-500/15 text-rose-500 hover:bg-rose-500/25"
                    : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                )}
              >
                {includeNsfw ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
                <span>
                  {user
                    ? includeNsfw
                      ? "NSFW: Included"
                      : "NSFW: Hidden"
                    : "Include NSFW"}
                </span>
              </button>

              {(isFetching || updatingNsfw) && (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      {!initialQuery ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)] mx-3 lg:mx-0">
          Enter a keyword above to discover communities and discussions.
        </div>
      ) : tab === "posts" ? (
        posts.length === 0 && !isFetching ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)] mx-3 lg:mx-0">
            No posts matched &ldquo;{initialQuery}&rdquo;.
          </div>
        ) : (
          <div className="space-y-0 lg:space-y-3">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        )
      ) : communities.length === 0 && !isFetching ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)] mx-3 lg:mx-0">
          No communities matched &ldquo;{initialQuery}&rdquo;.
        </div>
      ) : (
        <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
          {communities.map((c) => (
            <Link
              key={c.slug}
              href={`/c/${c.slug}`}
              prefetch={false}
              className="flex items-center gap-3.5 p-4 hover:bg-[var(--bg-subtle)]/60 transition-colors"
            >
              <CommunityAvatar name={c.name} icon={c.icon} size="md" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-[var(--text-primary)] truncate">
                    {c.handle}
                  </span>
                  {c.nsfw && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold uppercase">
                      NSFW
                    </span>
                  )}
                </div>
                <div className="text-xs text-[var(--text-secondary)] truncate">
                  {c.title} · {formatCompactNumber(c.subscribers)} members
                  {c.activeMonth ? ` · ${formatCompactNumber(c.activeMonth)} active/mo` : ""}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
