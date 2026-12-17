"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { PostFeed } from "@/components/feed/PostFeed";
import { AppShell } from "@/components/layout/AppShell";
import { formatCommunityHandle } from "@/lib/lemmy/normalizers";
import type { CleanCommunity } from "@/lib/lemmy/types";
import { CommunityView } from "./CommunityHeader";
import { CommunityInfoPanel } from "./CommunityInfoPanel";

function CommunityHeaderSkeleton() {
  return (
    <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] overflow-hidden lg:mb-3 animate-pulse">
      <div className="h-24 sm:h-32 bg-[var(--bg-subtle)]" />
      <div className="px-4 pb-4">
        <div className="flex items-end gap-3 -mt-6 sm:-mt-8">
          <div className="h-14 w-14 rounded-full bg-[var(--bg-hover)] ring-4 ring-[var(--bg-surface)]" />
          <div className="pt-8 space-y-2 flex-1">
            <div className="h-5 w-44 rounded bg-[var(--bg-subtle)]" />
            <div className="h-3 w-28 rounded bg-[var(--bg-subtle)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function CommunityPageClient() {
  const pathname = usePathname();
  const rawSlug = pathname.startsWith("/c/") ? pathname.split("/")[2] ?? "" : "";
  const slug = rawSlug ? decodeURIComponent(rawSlug) : "";
  const cleanName = slug.split("~")[0];
  const fallbackHandle = cleanName ? formatCommunityHandle(cleanName) : "Community";
  const hasRealSlug = Boolean(slug) && slug !== "__shell__";

  const {
    data: community,
    isLoading,
    isError,
  } = useQuery<CleanCommunity>({
    queryKey: ["community-detail", slug],
    enabled: hasRealSlug,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch(
        `/api/lemmy/community?slug=${encodeURIComponent(slug)}`
      );
      if (!res.ok) {
        throw new Error("Community unavailable");
      }
      return (await res.json()) as CleanCommunity;
    },
  });

  useEffect(() => {
    if (community) {
      document.title = `${community.handle} | Citrusfeed`;
    } else if (hasRealSlug && cleanName) {
      document.title = `${fallbackHandle} | Citrusfeed`;
    }
  }, [community, hasRealSlug, cleanName, fallbackHandle]);

  if (isError && !community) {
    return (
      <AppShell mobileTitle={fallbackHandle}>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0">
          <h1 className="text-lg font-bold">Community unavailable</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            We couldn&apos;t load this community right now.
          </p>
          <Link
            href="/explore"
            prefetch={false}
            className="inline-block px-4 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-semibold"
          >
            Browse Topics
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      mobileTitle={community?.handle ?? fallbackHandle}
      rightSidebar={
        community ? <CommunityInfoPanel community={community} /> : undefined
      }
    >
      {!hasRealSlug || isLoading || !community ? (
        <div>
          <CommunityHeaderSkeleton />
          {hasRealSlug && (
            <PostFeed
              source={{ mode: "community", communitySlug: slug }}
              hideCommunity
              initialIncludeNsfw={false}
              initialHasSession={false}
            />
          )}
        </div>
      ) : (
        <CommunityView
          community={community}
          initialIncludeNsfw={false}
          initialHasSession={false}
        />
      )}
    </AppShell>
  );
}
