"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemePreference = "system" | "light" | "dark";

export interface RecentCommunityItem {
  slug: string;
  handle: string;
  title: string;
  icon?: string;
}

interface PreferencesState {
  theme: ThemePreference;
  blurNsfw: boolean;
  adultConfirmed: boolean;
  adultPromptOpen: boolean;
  adultModalMounted: boolean;
  pendingAdultCallback: (() => void | Promise<void>) | null;
  sidebarCollapsed: boolean;
  mobileDrawerOpen: boolean;
  recentCommunities: RecentCommunityItem[];
  setTheme: (theme: ThemePreference) => void;
  toggleTheme: () => void;
  setBlurNsfw: (blur: boolean) => void;
  toggleBlurNsfw: () => void;
  setAdultModalMounted: (mounted: boolean) => void;
  requestAdultConfirmation: (onConfirm: () => void | Promise<void>) => void;
  confirmAdultAge: () => void;
  cancelAdultAge: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setMobileDrawerOpen: (open: boolean) => void;
  addRecentCommunity: (item: RecentCommunityItem) => void;
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set, get) => ({
      theme: "system",
      blurNsfw: true,
      adultConfirmed: false,
      adultPromptOpen: false,
      adultModalMounted: false,
      pendingAdultCallback: null,
      sidebarCollapsed: false,
      mobileDrawerOpen: false,
      recentCommunities: [],

      setTheme: (theme) => set({ theme }),
      toggleTheme: () => {
        const current = get().theme;
        if (current === "dark") {
          set({ theme: "light" });
        } else if (current === "light") {
          set({ theme: "dark" });
        } else {
          const isDark =
            typeof window !== "undefined" &&
            window.matchMedia("(prefers-color-scheme: dark)").matches;
          set({ theme: isDark ? "light" : "dark" });
        }
      },

      setBlurNsfw: (blurNsfw) => set({ blurNsfw }),
      toggleBlurNsfw: () => set({ blurNsfw: !get().blurNsfw }),

      setAdultModalMounted: (adultModalMounted) => set({ adultModalMounted }),

      requestAdultConfirmation: (onConfirm) => {
        if (get().adultConfirmed || !get().adultModalMounted) {
          void onConfirm();
          return;
        }
        set({
          adultPromptOpen: true,
          pendingAdultCallback: onConfirm,
        });
      },

      confirmAdultAge: () => {
        const cb = get().pendingAdultCallback;
        set({
          adultConfirmed: true,
          adultPromptOpen: false,
          pendingAdultCallback: null,
        });
        if (cb) void cb();
      },

      cancelAdultAge: () => {
        set({
          adultPromptOpen: false,
          pendingAdultCallback: null,
        });
      },

      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebarCollapsed: () =>
        set({ sidebarCollapsed: !get().sidebarCollapsed }),

      setMobileDrawerOpen: (mobileDrawerOpen) => set({ mobileDrawerOpen }),

      addRecentCommunity: (item) => {
        const filtered = get().recentCommunities.filter(
          (c) => c.slug !== item.slug
        );
        set({
          recentCommunities: [item, ...filtered].slice(0, 6),
        });
      },
    }),
    {
      name: "citrusfeed-preferences",
      partialize: (state) => ({
        theme: state.theme,
        blurNsfw: state.blurNsfw,
        sidebarCollapsed: state.sidebarCollapsed,
        recentCommunities: state.recentCommunities,
      }),
    }
  )
);
