"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useEffect, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { OnboardingModal } from "@/components/auth/OnboardingModal";
import { AdultConfirmModal } from "@/components/common/AdultConfirmModal";
import { TopLoadingRibbon } from "@/components/layout/TopLoadingRibbon";
import type {
  PublicUserProfile,
  SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import {
  syncPendingSubscriptionsIfAny,
  useAuthStore,
} from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            gcTime: 10 * 60 * 1000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  );

  const theme = usePreferencesStore((s) => s.theme);

  useEffect(() => {
    const root = document.documentElement;
    const apply = (dark: boolean) => {
      root.classList.toggle("dark", dark);
    };

    if (theme === "dark") {
      apply(true);
      return;
    }
    if (theme === "light") {
      apply(false);
      return;
    }

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    apply(mq.matches);
    const handler = (e: MediaQueryListEvent) => apply(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [theme]);

  useEffect(() => {
    const hasSessionHint =
      typeof document !== "undefined" &&
      document.cookie
        .split(";")
        .some((c) => c.trim().startsWith("citrusfeed_has_session="));

    if (!hasSessionHint) {
      useAuthStore.getState().setSessionData(null, []);
      return;
    }

    let active = true;
    fetch("/api/lemmy/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        async (
          data: {
            user: PublicUserProfile | null;
            subscribedCommunities: SubscribedCommunitySummary[];
          } | null
        ) => {
          if (!active) return;
          if (data?.user) {
            useAuthStore
              .getState()
              .setSessionData(data.user, data.subscribedCommunities ?? []);
            await syncPendingSubscriptionsIfAny();
          } else {
            useAuthStore.getState().setSessionData(null, []);
          }
        }
      )
      .catch(() => {
        if (active) useAuthStore.getState().setInitialized(true);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={null}>
        <TopLoadingRibbon />
      </Suspense>
      {children}
      <AuthModal />
      <OnboardingModal />
      <AdultConfirmModal />
    </QueryClientProvider>
  );
}
