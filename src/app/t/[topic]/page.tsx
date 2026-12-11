import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { TopicIcon } from "@/components/common/TopicIcon";
import { PostFeed } from "@/components/feed/PostFeed";
import { AppShell } from "@/components/layout/AppShell";
import { findTopicBySlug } from "@/config/topics";
import { getSession } from "@/lib/auth/session";
import { getTopicFeed } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ topic: string }>;
}): Promise<Metadata> {
  const { topic } = await params;
  const found = findTopicBySlug(topic);
  return {
    title: found ? found.title : "Topic",
  };
}

export default async function TopicFeedPage({
  params,
}: {
  params: Promise<{ topic: string }>;
}) {
  const { topic: slug } = await params;
  const topic = findTopicBySlug(slug);
  if (!topic) notFound();

  let initialPage: FeedPage | undefined;
  let includeNsfw = false;
  let hasSession = false;
  try {
    const session = await getSession();
    hasSession = Boolean(session);
    includeNsfw = Boolean(session?.showNsfw);
    initialPage = await getTopicFeed({
      topicSlug: topic.slug,
      sort: "Hot",
      includeNsfw,
      auth: session
        ? { jwt: session.jwt, instanceHost: session.instanceHost }
        : undefined,
    });
  } catch {
    initialPage = undefined;
  }

  return (
    <AppShell
      mobileTitle={topic.title}
      rightSidebar={
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "h-8 w-8 rounded-lg bg-gradient-to-br flex items-center justify-center",
                topic.accent
              )}
            >
              <TopicIcon icon={topic.icon} className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-bold text-sm text-[var(--text-primary)]">
                {topic.title}
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Curated communities
              </p>
            </div>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {topic.description}
          </p>
          <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
            {topic.communities.map((c) => (
              <Link
                key={c.slug}
                href={`/c/${c.slug}`}
                prefetch={false}
                className="flex items-center gap-2.5 p-1.5 -mx-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors"
              >
                <CommunityAvatar name={c.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    c/{c.name}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">
                    {c.tagline}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      }
    >
      {/* Topic Banner */}
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-4 lg:mb-3">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "h-11 w-11 rounded-xl bg-gradient-to-br flex items-center justify-center shrink-0",
              topic.accent
            )}
          >
            <TopicIcon icon={topic.icon} className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)]">
              {topic.title}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {topic.description}
            </p>
          </div>
        </div>

        {/* Community quick chips */}
        <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
          {topic.communities.map((c) => (
            <Link
              key={c.slug}
              href={`/c/${c.slug}`}
              prefetch={false}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0 transition-colors"
            >
              <CommunityAvatar name={c.name} size="xs" />
              <span>c/{c.name}</span>
            </Link>
          ))}
        </div>
      </div>

      <PostFeed
        source={{ mode: "topic", topicSlug: topic.slug }}
        initialPage={initialPage}
        initialIncludeNsfw={includeNsfw}
        initialHasSession={hasSession}
      />
    </AppShell>
  );
}
