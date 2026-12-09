import type { Metadata } from "next";
import Link from "next/link";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { TopicIcon } from "@/components/common/TopicIcon";
import { AppShell } from "@/components/layout/AppShell";
import { TOPIC_CATEGORIES } from "@/config/topics";
import { getPopularCommunities } from "@/lib/lemmy/client";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { CleanCommunity } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Communities",
};

export default async function CommunitiesDirectoryPage() {
  const curatedNames = new Set(
    TOPIC_CATEGORIES.flatMap((t) =>
      t.communities.map((c) => c.name.toLowerCase())
    )
  );

  let popular: CleanCommunity[] = [];
  try {
    const allPopular = await getPopularCommunities(24);
    popular = allPopular
      .filter((c) => !curatedNames.has(c.name.toLowerCase()))
      .slice(0, 12);
  } catch {
    popular = [];
  }

  return (
    <AppShell mobileTitle="Communities">
      <div className="px-3.5 py-4 lg:p-0 space-y-5">
        <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-subtle)] p-4 sm:p-5">
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
            Communities
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Discover active communities organized by interest.
          </p>
        </div>

        {/* Curated by Topic */}
        <div className="space-y-4">
          {TOPIC_CATEGORIES.map((topic) => (
            <section
              key={topic.slug}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex items-center justify-between mb-3">
                <Link
                  href={`/t/${topic.slug}`}
                  className="inline-flex items-center gap-2 font-bold text-sm text-[var(--text-primary)] hover:text-[var(--accent)]"
                >
                  <TopicIcon icon={topic.icon} className="h-4 w-4 text-[var(--accent)]" />
                  <span>{topic.title}</span>
                </Link>
                <Link
                  href={`/t/${topic.slug}`}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  View topic feed
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {topic.communities.map((c) => (
                  <Link
                    key={c.slug}
                    href={`/c/${c.slug}`}
                    prefetch={false}
                    className="flex items-center gap-3 p-2.5 rounded-lg bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-hover)] transition-colors"
                  >
                    <CommunityAvatar name={c.name} size="md" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                        c/{c.name}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] truncate">
                        {c.tagline}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* Trending Public Communities */}
        {popular.length > 0 && (
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <h2 className="font-bold text-sm text-[var(--text-primary)] mb-3">
              Trending Now
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {popular.map((c) => (
                <Link
                  key={c.slug}
                  href={`/c/${c.slug}`}
                  prefetch={false}
                  className="flex items-center gap-3 p-2.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <CommunityAvatar name={c.name} icon={c.icon} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                      {c.handle}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] truncate">
                      {formatCompactNumber(c.subscribers)} members
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
