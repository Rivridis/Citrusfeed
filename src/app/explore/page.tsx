import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { TopicIcon } from "@/components/common/TopicIcon";
import { SubscribeButton } from "@/components/community/SubscribeButton";
import { AppShell } from "@/components/layout/AppShell";
import { TOPIC_CATEGORIES } from "@/config/topics";
import { getPopularCommunities } from "@/lib/lemmy/client";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { CleanCommunity } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore",
};

export default async function ExplorePage() {
  const curatedNames = new Set(
    TOPIC_CATEGORIES.flatMap((t) =>
      t.communities.map((c) => c.name.toLowerCase())
    )
  );

  let trending: CleanCommunity[] = [];
  try {
    const allPopular = await getPopularCommunities(24);
    trending = allPopular
      .filter((c) => !curatedNames.has(c.name.toLowerCase()))
      .slice(0, 12);
  } catch {
    trending = [];
  }

  return (
    <AppShell mobileTitle="Explore">
      <div className="px-3.5 py-4 lg:p-0 space-y-5">
        <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-subtle)] p-4 sm:p-5">
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
            Explore
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Browse topic feeds and trending active communities—no account
            required.
          </p>
        </div>

        {/* Topics Directory */}
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] px-1">
            Browse by Topic
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {TOPIC_CATEGORIES.map((topic) => (
              <div
                key={topic.slug}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--border-strong)] transition-colors"
              >
                <div>
                  <Link
                    href={`/t/${topic.slug}`}
                    prefetch={false}
                    className="flex items-center justify-between gap-2 group"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "h-9 w-9 rounded-lg bg-gradient-to-br flex items-center justify-center shrink-0",
                          topic.accent
                        )}
                      >
                        <TopicIcon icon={topic.icon} className="h-4 w-4" />
                      </span>
                      <h3 className="font-bold text-base text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {topic.title}
                      </h3>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[var(--text-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all" />
                  </Link>
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    {topic.description}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
                  {topic.communities.map((c) => (
                    <Link
                      key={c.slug}
                      href={`/c/${c.slug}`}
                      prefetch={false}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--text-primary)] transition-colors"
                    >
                      <CommunityAvatar name={c.name} size="xs" />
                      <span>c/{c.name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Trending Communities */}
        {trending.length > 0 && (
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
        )}
      </div>
    </AppShell>
  );
}
