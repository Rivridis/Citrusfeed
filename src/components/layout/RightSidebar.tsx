"use client";

import Link from "next/link";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { TopicIcon } from "@/components/common/TopicIcon";
import { FEATURED_COMMUNITIES, TOPIC_CATEGORIES } from "@/config/topics";

export function DefaultRightSidebar() {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-3">
          Popular Communities
        </h2>
        <div className="space-y-2">
          {FEATURED_COMMUNITIES.slice(0, 6).map((c) => (
            <Link
              key={c.slug}
              href={`/c/${c.slug}`}
              prefetch={false}
              className="flex items-center gap-3 p-1.5 -mx-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors"
            >
              <CommunityAvatar name={c.name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  c/{c.name}
                </div>
                <div className="text-xs text-[var(--text-secondary)] truncate">
                  {c.tagline}
                </div>
              </div>
            </Link>
          ))}
        </div>
        <Link
          href="/explore"
          prefetch={false}
          className="mt-3 block text-center text-xs font-semibold py-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
        >
          Explore All Topics &amp; Communities
        </Link>
      </section>

      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-3">
          Browse by Topic
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {TOPIC_CATEGORIES.map((t) => (
            <Link
              key={t.slug}
              href={`/t/${t.slug}`}
              prefetch={false}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
            >
              <TopicIcon icon={t.icon} className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>{t.title}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export function RightSidebar({ children }: { children?: React.ReactNode }) {
  return (
    <aside
      aria-label="Contextual Information"
      className="hidden xl:block w-[312px] shrink-0"
    >
      <div className="sticky top-[4.5rem] max-h-[calc(100vh-5.5rem)] overflow-y-auto space-y-4">
        {children ?? <DefaultRightSidebar />}
      </div>
    </aside>
  );
}
