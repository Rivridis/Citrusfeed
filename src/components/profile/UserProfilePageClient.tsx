"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { resolveUserParam } from "@/lib/lemmy/normalizers";
import { ProfileView } from "./ProfileView";

export function UserProfilePageClient() {
  const pathname = usePathname();
  const rawSlug = pathname.startsWith("/u/") ? pathname.split("/")[2] ?? "" : "";
  const slug = rawSlug ? decodeURIComponent(rawSlug) : "";
  const { username } = slug ? resolveUserParam(slug) : { username: "Profile" };

  useEffect(() => {
    if (slug && slug !== "__shell__") {
      document.title = `u/${username} | Citrusfeed`;
    }
  }, [slug, username]);

  if (!slug || slug === "__shell__") {
    return (
      <AppShell mobileTitle="Profile">
        <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-10 animate-pulse space-y-4">
          <div className="h-16 w-16 rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-5 w-40 rounded bg-[var(--bg-subtle)]" />
          <div className="h-24 w-full rounded-xl bg-[var(--bg-subtle)]" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell mobileTitle={`u/${username}`}>
      <ProfileView
        slug={slug}
        initialIncludeNsfw={false}
        initialHasSession={false}
      />
    </AppShell>
  );
}
