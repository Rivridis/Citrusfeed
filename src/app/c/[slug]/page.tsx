import type { Metadata } from "next";
import Link from "next/link";
import { CommunityView } from "@/components/community/CommunityHeader";
import { CommunityInfoPanel } from "@/components/community/CommunityInfoPanel";
import { AppShell } from "@/components/layout/AppShell";
import { getSession } from "@/lib/auth/session";
import { getCommunityDetail, getFeedPosts } from "@/lib/lemmy/client";
import { formatCommunityHandle } from "@/lib/lemmy/normalizers";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const cleanName = decodeURIComponent(slug).split("~")[0];
  return {
    title: formatCommunityHandle(cleanName),
  };
}

export default async function CommunityPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  let loaded: Awaited<
    ReturnType<
      typeof Promise.all<
        [ReturnType<typeof getCommunityDetail>, ReturnType<typeof getFeedPosts>]
      >
    >
  > | null = null;

  let includeNsfw = false;
  let hasSession = false;
  try {
    const session = await getSession();
    hasSession = Boolean(session);
    includeNsfw = Boolean(session?.showNsfw);
    loaded = await Promise.all([
      getCommunityDetail(slug),
      getFeedPosts({
        communitySlug: slug,
        sort: "Hot",
        includeNsfw,
        auth: session
          ? { jwt: session.jwt, instanceHost: session.instanceHost }
          : undefined,
      }),
    ]);
  } catch {
    loaded = null;
  }

  if (!loaded) {
    return (
      <AppShell>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0">
          <h1 className="text-lg font-bold">Community unavailable</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            We couldn&apos;t load this community right now.
          </p>
          <Link
            href="/explore"
            className="inline-block px-4 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-semibold"
          >
            Browse Topics
          </Link>
        </div>
      </AppShell>
    );
  }

  const [community, initialPage] = loaded;

  return (
    <AppShell
      mobileTitle={community.handle}
      rightSidebar={<CommunityInfoPanel community={community} />}
    >
      <CommunityView
        community={community}
        initialPage={initialPage}
        initialIncludeNsfw={includeNsfw}
        initialHasSession={hasSession}
      />
    </AppShell>
  );
}
