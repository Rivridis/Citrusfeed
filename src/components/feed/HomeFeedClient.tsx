"use client";

import { Sparkles } from "lucide-react";
import { PostFeed } from "@/components/feed/PostFeed";
import type { FeedPage } from "@/lib/lemmy/types";
import { useAuthStore } from "@/stores/auth";

export function HomeFeedClient({
  initialPage,
  initialWasSubscribed,
  initialHasSession = false,
  initialIncludeNsfw = false,
}: {
  initialPage?: FeedPage;
  initialWasSubscribed: boolean;
  initialHasSession?: boolean;
  initialIncludeNsfw?: boolean;
}) {
  const { user, initialized, subscribedCommunities, openOnboarding } =
    useAuthStore();

  // Keep SSR's Subscribed choice until client auth hydration finishes so we never flash or double-fetch Popular
  const useSubscribed = initialized
    ? Boolean(user && subscribedCommunities.length > 0)
    : initialHasSession && initialWasSubscribed;

  const showPersonalizeBanner = Boolean(
    initialized && user && subscribedCommunities.length === 0
  );

  return (
    <div className="space-y-3">
      {showPersonalizeBanner && (
        <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--text-primary)]">
              Personalize your Home feed
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Pick topics and communities to see posts tailored to your
              interests.
            </p>
          </div>
          <button
            type="button"
            onClick={openOnboarding}
            className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold shrink-0 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Pick Topics</span>
          </button>
        </div>
      )}

      <PostFeed
        source={{
          mode: "listing",
          listing: useSubscribed ? "Subscribed" : "Popular",
        }}
        initialPage={
          useSubscribed === initialWasSubscribed ? initialPage : undefined
        }
        initialIncludeNsfw={initialIncludeNsfw}
        initialHasSession={initialHasSession}
      />
    </div>
  );
}
