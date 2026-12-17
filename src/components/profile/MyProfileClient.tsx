"use client";

import { Loader2 } from "lucide-react";
import { useAuthStore } from "@/stores/auth";
import { ProfileSignInPrompt, ProfileView } from "./ProfileView";

export function MyProfileClient() {
  const { user, initialized } = useAuthStore();

  if (!initialized) {
    return (
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-10 flex items-center justify-center gap-2 text-sm text-[var(--text-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
        <span>Loading profile…</span>
      </div>
    );
  }

  if (!user) {
    return <ProfileSignInPrompt />;
  }

  const slug = `${user.username}~${user.instanceHost}`;
  const includeNsfw = Boolean(user.showNsfw);

  return (
    <ProfileView
      slug={slug}
      initialIncludeNsfw={includeNsfw}
      initialHasSession={true}
    />
  );
}
