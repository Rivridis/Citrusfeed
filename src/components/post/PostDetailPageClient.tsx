"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { CommunityInfoPanel } from "@/components/community/CommunityInfoPanel";
import { AppShell } from "@/components/layout/AppShell";
import type { PostDetailData } from "@/lib/lemmy/types";
import { useAuthStore } from "@/stores/auth";
import { PostThreadView } from "./PostThreadView";

function PostThreadSkeleton() {
  return (
    <div className="space-y-3">
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-5 animate-pulse space-y-4">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-full bg-[var(--bg-subtle)]" />
          <div className="space-y-1.5">
            <div className="h-3 w-28 rounded bg-[var(--bg-subtle)]" />
            <div className="h-2.5 w-40 rounded bg-[var(--bg-subtle)]" />
          </div>
        </div>
        <div className="h-6 w-4/5 rounded bg-[var(--bg-subtle)]" />
        <div className="h-64 w-full rounded-xl bg-[var(--bg-subtle)]" />
      </div>
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-5 animate-pulse space-y-3">
        <div className="h-4 w-32 rounded bg-[var(--bg-subtle)]" />
        <div className="h-16 w-full rounded bg-[var(--bg-subtle)]" />
        <div className="h-16 w-5/6 rounded bg-[var(--bg-subtle)]" />
      </div>
    </div>
  );
}

export function PostDetailPageClient() {
  const pathname = usePathname();
  const rawId = pathname.startsWith("/post/")
    ? pathname.split("/")[2] ?? ""
    : "";
  const postId = Number(rawId);
  const isValidId = Number.isInteger(postId) && postId > 0;
  const user = useAuthStore((s) => s.user);
  const initialized = useAuthStore((s) => s.initialized);
  const hasSessionCookieHint =
    typeof document !== "undefined" &&
    document.cookie
      .split(";")
      .some((c) => c.trim().startsWith("citrusfeed_has_session="));
  const readyToFetch = initialized || !hasSessionCookieHint;

  const { data, isLoading, isError } = useQuery<PostDetailData>({
    queryKey: ["post-detail", postId, user?.fullHandle ?? "anon"],
    enabled: isValidId && readyToFetch,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const authParam = user ? "&auth=1" : "";
      const res = await fetch(
        `/api/lemmy/post?id=${postId}&sort=Top${authParam}`
      );
      if (!res.ok) {
        throw new Error("Post unavailable");
      }
      return (await res.json()) as PostDetailData;
    },
  });

  useEffect(() => {
    if (data?.post?.title) {
      document.title = `${data.post.title} | Citrusfeed`;
    }
  }, [data?.post?.title]);

  if (rawId && rawId !== "__shell__" && !isValidId) {
    return (
      <AppShell mobileTitle="Discussion">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
          <p className="text-sm text-[var(--text-secondary)]">
            Invalid post link.
          </p>
        </div>
      </AppShell>
    );
  }

  if (!rawId || rawId === "__shell__" || !readyToFetch || isLoading) {
    return (
      <AppShell mobileTitle="Discussion">
        <PostThreadSkeleton />
      </AppShell>
    );
  }

  if (isError || !data) {
    return (
      <AppShell mobileTitle="Discussion">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0">
          <h1 className="text-lg font-bold">Discussion unavailable</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            This post could not be loaded right now.
          </p>
          <Link
            href="/"
            prefetch={false}
            className="inline-block px-4 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-semibold"
          >
            Back to Home
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      mobileTitle={data.community.handle}
      rightSidebar={
        <CommunityInfoPanel community={data.community} showVisitButton />
      }
    >
      <PostThreadView data={data} initialHasSession={Boolean(user)} />
    </AppShell>
  );
}
