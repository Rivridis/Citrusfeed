"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { PostCard } from "@/components/feed/PostCard";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { SearchData } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";

export function SearchResultsView({
  initialQuery,
  initialData,
}: {
  initialQuery: string;
  initialData?: SearchData;
}) {
  const router = useRouter();
  const [input, setInput] = useState(initialQuery);
  const [tab, setTab] = useState<"posts" | "communities">("posts");

  const { data, isFetching } = useQuery<SearchData>({
    queryKey: ["search", initialQuery],
    initialData: initialQuery ? initialData : { posts: [], communities: [] },
    enabled: Boolean(initialQuery.trim()),
    queryFn: async () => {
      const res = await fetch(
        `/api/lemmy/search?q=${encodeURIComponent(initialQuery)}`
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
          <div className="mt-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab("posts")}
                className={cn(
                  "px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors",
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
                  "px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors",
                  tab === "communities"
                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                Communities ({communities.length})
              </button>
            </div>
            {isFetching && (
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            )}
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
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
