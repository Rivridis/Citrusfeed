"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  PublicUserProfile,
  SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import { useVoteStore } from "./votes";

interface AuthState {
  user: PublicUserProfile | null;
  subscribedCommunities: SubscribedCommunitySummary[];
  pendingSubscriptions: string[];
  pendingHandle: string | null;
  authModalOpen: boolean;
  authModalTab: "login" | "signup";
  onboardingOpen: boolean;
  initialized: boolean;

  openLogin: () => void;
  openSignup: () => void;
  closeAuthModal: () => void;
  openOnboarding: () => void;
  closeOnboarding: () => void;

  setSessionData: (
    user: PublicUserProfile | null,
    subscribedCommunities: SubscribedCommunitySummary[]
  ) => void;
  setInitialized: (initialized: boolean) => void;
  setPendingOnboarding: (lemmyNames: string[], fullHandle?: string) => void;
  clearPendingOnboarding: () => void;
  upsertSubscription: (
    community: SubscribedCommunitySummary,
    follow: boolean
  ) => void;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      subscribedCommunities: [],
      pendingSubscriptions: [],
      pendingHandle: null,
      authModalOpen: false,
      authModalTab: "login",
      onboardingOpen: false,
      initialized: false,

      openLogin: () => set({ authModalOpen: true, authModalTab: "login" }),
      openSignup: () => set({ authModalOpen: true, authModalTab: "signup" }),
      closeAuthModal: () => set({ authModalOpen: false }),
      openOnboarding: () => set({ onboardingOpen: true }),
      closeOnboarding: () => set({ onboardingOpen: false }),

      setSessionData: (user, subscribedCommunities) => {
        const prevHandle = get().user?.fullHandle;
        if ((user?.fullHandle ?? null) !== (prevHandle ?? null)) {
          useVoteStore.getState().clearVotes();
        }
        set({ user, subscribedCommunities, initialized: true });
      },

      setInitialized: (initialized) => set({ initialized }),

      setPendingOnboarding: (lemmyNames, fullHandle) =>
        set({
          pendingSubscriptions: Array.from(new Set(lemmyNames)),
          ...(fullHandle ? { pendingHandle: fullHandle } : {}),
        }),

      clearPendingOnboarding: () =>
        set({ pendingSubscriptions: [], pendingHandle: null }),

      upsertSubscription: (community, follow) => {
        const current = get().subscribedCommunities;
        const targetAddr = community.lemmyName.toLowerCase();
        const filtered = current.filter(
          (c) =>
            c.lemmyName.toLowerCase() !== targetAddr &&
            c.slug !== community.slug
        );
        if (follow) {
          set({ subscribedCommunities: [community, ...filtered] });
        } else {
          set({ subscribedCommunities: filtered });
        }
      },

      logout: async () => {
        try {
          await fetch("/api/lemmy/auth/logout", { method: "POST" });
        } finally {
          useVoteStore.getState().clearVotes();
          set({ user: null, subscribedCommunities: [] });
        }
      },
    }),
    {
      name: "citrusfeed-auth-pending",
      partialize: (state) => ({
        pendingSubscriptions: state.pendingSubscriptions,
        pendingHandle: state.pendingHandle,
      }),
    }
  )
);

export async function syncPendingSubscriptionsIfAny(): Promise<void> {
  const state = useAuthStore.getState();
  if (!state.user || state.pendingSubscriptions.length === 0) return;

  try {
    const res = await fetch("/api/lemmy/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lemmyNames: state.pendingSubscriptions }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      subscribed?: SubscribedCommunitySummary[];
    };
    for (const c of data.subscribed ?? []) {
      useAuthStore.getState().upsertSubscription(c, true);
    }
    useAuthStore.getState().clearPendingOnboarding();
  } catch {
    // Keep pendingSubscriptions so next session retries gracefully
  }
}
