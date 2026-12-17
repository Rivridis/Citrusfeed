"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { SubscribeButton } from "@/components/community/SubscribeButton";
import { TOPIC_CATEGORIES } from "@/config/topics";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { CleanCommunity } from "@/lib/lemmy/types";

const CURATED_NAMES = new Set(
  TOPIC_CATEGORIES.flatMap((t) =>
    t.communities.map((c) => c.name.toLowerCase())
  )
);

export function TrendingCommunitiesSection() {
  const { data } = useQuery<CleanCommunity[]>({
    queryKey: ["popular-communities"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch("/api/lemmy/communities/popular");
      if (!res.ok) return [];
      const json = (await res.json()) as { communities?: CleanCommunity[] };
      return (json.communities ?? []).filter(
        (c) => !CURATED_NAMES.has(c.name.toLowerCase())
      );
    },
  });

  const trending = (data ?? []).slice(0, 12);
  if (trending.length === 0) return null;

  return (
    <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
      <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
        Trending Communities
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {trending.map((c) => (
          <div
            key={c.slug}
            className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 hover:border-[var(--border-strong)] transition-colors"
          >
            <Link
              href={`/c/${c.slug}`}
              prefetch={false}
              className="flex items-center gap-3 min-w-0 flex-1 group"
            >
              <CommunityAvatar name={c.name} icon={c.icon} size="md" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] truncate transition-colors">
                  {c.handle}
                </div>
                <div className="text-xs text-[var(--text-secondary)] truncate">
                  {formatCompactNumber(c.subscribers)} members
                </div>
              </div>
            </Link>
            <SubscribeButton
              community={{
                ...c,
                lemmyName: c.sourceAddress.replace(/^!/, ""),
              }}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
