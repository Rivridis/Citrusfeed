"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Eye,
  EyeOff,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Sparkles,
  Sun,
  User,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { findTopicBySlug } from "@/config/topics";
import { WEBSITE_VISITS_COUNT } from "@/config/links";
import { useHydrated } from "@/hooks/useHydrated";
import type {
  PublicUserProfile,
  SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";

function getMobileTitle(pathname: string): string {
  if (pathname === "/") return "Home";
  if (pathname === "/popular") return "Popular";
  if (pathname === "/all") return "All Feeds";
  if (pathname === "/explore") return "Explore";
  if (pathname === "/communities") return "Communities";
  if (pathname === "/search") return "Search";
  if (pathname.startsWith("/t/")) {
    const slug = pathname.split("/")[2] ?? "";
    return findTopicBySlug(slug)?.title ?? "Topic";
  }
  if (pathname.startsWith("/c/")) {
    const raw = decodeURIComponent(pathname.split("/")[2] ?? "");
    const clean = raw.split("~")[0];
    return `c/${clean}`;
  }
  if (pathname.startsWith("/post/")) return "Discussion";
  if (pathname === "/submit") return "Create Post";
  if (pathname === "/profile") return "Profile";
  if (pathname.startsWith("/u/")) {
    const raw = decodeURIComponent(pathname.split("/")[2] ?? "");
    const clean = raw.split("~")[0];
    return `u/${clean}`;
  }
  return "Citrusfeed";
}

export function TopBar({ customTitle }: { customTitle?: string }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const { user, openLogin, openSignup, openOnboarding, setSessionData, logout } =
    useAuthStore();

  const hydrated = useHydrated();
  const {
    theme,
    toggleTheme,
    blurNsfw: storedBlurNsfw,
    setBlurNsfw,
    requestAdultConfirmation,
    sidebarCollapsed: storedSidebarCollapsed,
    toggleSidebarCollapsed,
    setMobileDrawerOpen,
  } = usePreferencesStore();
  const [savingNsfw, setSavingNsfw] = useState(false);

  const blurNsfw = hydrated ? storedBlurNsfw : true;
  const sidebarCollapsed = hydrated ? storedSidebarCollapsed : false;
  const safeTheme = hydrated ? theme : "system";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)
      ) {
        e.preventDefault();
        desktopInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [userMenuOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setMobileSearchOpen(false);
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const pageTitle = customTitle || getMobileTitle(pathname);
  const currentCommunitySlug = pathname.startsWith("/c/")
    ? pathname.split("/")[2]
    : undefined;
  const submitHref = currentCommunitySlug
    ? `/submit?community=${encodeURIComponent(currentCommunitySlug)}`
    : "/submit";

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md">
      {/* Mobile expanded search bar */}
      {mobileSearchOpen ? (
        <form
          onSubmit={handleSubmit}
          className="flex lg:hidden items-center gap-2 h-full px-3"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-secondary)]" />
            <input
              ref={mobileInputRef}
              type="text"
              role="searchbox"
              inputMode="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search posts & communities"
              className="w-full h-9 pl-9 pr-3 rounded-full bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileSearchOpen(false)}
            aria-label="Close search"
            className="p-2 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </form>
      ) : (
        <div className="flex items-center justify-between h-full px-3 lg:px-4 gap-3">
          {/* Left: Mobile drawer + Mobile selector / Desktop collapse + Logo */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden lg:inline-flex p-2 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-5 w-5" />
              ) : (
                <PanelLeftClose className="h-5 w-5" />
              )}
            </button>

            <Link
              href="/"
              prefetch={false}
              className="flex items-center gap-2 shrink-0 group"
              aria-label="Citrusfeed Home"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.jpg"
                alt="Citrusfeed logo"
                className="h-8 w-8 rounded-full object-cover shadow-sm ring-1 ring-[var(--border-subtle)] group-hover:scale-105 transition-transform"
              />
              <span className="hidden lg:inline text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                citrusfeed
              </span>
            </Link>

            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0">
              <span>website visits:</span>
              <strong className="font-bold text-[var(--text-primary)] tabular-nums">
                {WEBSITE_VISITS_COUNT}
              </strong>
            </span>

            {/* Mobile feed selector / title */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-hover)] min-w-0"
            >
              <span
                suppressHydrationWarning
                className="font-bold text-base truncate text-[var(--text-primary)]"
              >
                {pageTitle}
              </span>
              <ChevronDown className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
            </button>
          </div>

          {/* Center: Desktop global search bar */}
          <form
            onSubmit={handleSubmit}
            className="hidden lg:flex flex-1 max-w-xl mx-auto"
          >
            <div className="relative w-full">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-secondary)] pointer-events-none" />
              <input
                ref={desktopInputRef}
                type="text"
                role="searchbox"
                inputMode="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search posts and communities"
                aria-label="Search posts and communities"
                className="w-full h-10 pl-10 pr-16 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-transparent focus:border-[var(--border-strong)] focus:outline-none transition-colors"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    desktopInputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="absolute right-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[11px] font-mono rounded bg-[var(--bg-surface)] text-[var(--text-muted)] border border-[var(--border-subtle)] pointer-events-none">
                  /
                </kbd>
              )}
            </div>
          </form>

          {/* Right: Display & search controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setMobileSearchOpen(true)}
              aria-label="Search"
              className="lg:hidden p-2 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
            >
              <Search className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light/dark theme"
              title={`Theme: ${safeTheme}`}
              className="p-2 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors"
            >
              <Sun className="h-5 w-5 hidden dark:block" />
              <Moon className="h-5 w-5 block dark:hidden" />
            </button>

            {user ? (
              <Link
                href={submitHref}
                prefetch={false}
                aria-label="Create post"
                title="Create post"
                className="inline-flex items-center gap-1 h-9 px-2.5 sm:px-3.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-bold text-[var(--text-primary)] transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Create</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={openLogin}
                aria-label="Create post"
                title="Sign in to create post"
                className="inline-flex items-center gap-1 h-9 px-2.5 sm:px-3.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Create</span>
              </button>
            )}

            {user ? (
              <div className="relative ml-1" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-9 pl-2 pr-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {user.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.avatar}
                      alt={user.handle}
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : (
                    <span className="h-5 w-5 rounded-full bg-[var(--accent)] text-white flex items-center justify-center">
                      <User className="h-3 w-3" />
                    </span>
                  )}
                  <span className="hidden sm:inline max-w-28 truncate">
                    {user.handle}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl py-1.5 z-50 text-xs">
                    <div className="px-3 py-2 border-b border-[var(--border-subtle)]">
                      <div className="font-bold text-[var(--text-primary)] truncate">
                        {user.handle}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {user.fullHandle}
                      </div>
                    </div>
                    <Link
                      href="/profile"
                      prefetch={false}
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium"
                    >
                      <User className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>My Profile</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        openOnboarding();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Customize Interests</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingNsfw}
                      title="Enable or disable NSFW content across feeds and search"
                      onClick={() => {
                        const nextShow = !Boolean(user.showNsfw);
                        const applyShowNsfw = async () => {
                          setSavingNsfw(true);
                          try {
                            const res = await fetch("/api/lemmy/auth/settings", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ showNsfw: nextShow }),
                            });
                            if (res.ok) {
                              const data = (await res.json()) as {
                                user: PublicUserProfile;
                                subscribedCommunities: SubscribedCommunitySummary[];
                              };
                              setSessionData(
                                data.user,
                                data.subscribedCommunities
                              );
                              await queryClient.invalidateQueries({
                                queryKey: ["search"],
                              });
                              await queryClient.invalidateQueries({
                                queryKey: ["feed"],
                              });
                            }
                          } finally {
                            setSavingNsfw(false);
                          }
                        };
                        if (nextShow) {
                          requestAdultConfirmation(applyShowNsfw);
                        } else {
                          void applyShowNsfw();
                        }
                      }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium disabled:opacity-60"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Eye className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        <span>Show NSFW</span>
                      </span>
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[10px] font-bold uppercase",
                          Boolean(user.showNsfw)
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                        )}
                      >
                        {Boolean(user.showNsfw) ? "On" : "Off"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextBlur = !blurNsfw;
                        const applyBlurChange = async () => {
                          setBlurNsfw(nextBlur);
                          try {
                            await fetch("/api/lemmy/auth/settings", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ blurNsfw: nextBlur }),
                            });
                          } catch {
                            // Local preference already updated
                          }
                        };
                        if (!nextBlur) {
                          requestAdultConfirmation(applyBlurChange);
                        } else {
                          void applyBlurChange();
                        }
                      }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium"
                    >
                      <span className="inline-flex items-center gap-2">
                        <EyeOff className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        <span>Blur NSFW Media</span>
                      </span>
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[10px] font-bold uppercase",
                          blurNsfw
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                        )}
                      >
                        {blurNsfw ? "On" : "Off"}
                      </span>
                    </button>
                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                    <button
                      type="button"
                      onClick={async () => {
                        setUserMenuOpen(false);
                        await logout();
                        await queryClient.invalidateQueries({
                          queryKey: ["feed"],
                        });
                        await queryClient.invalidateQueries({
                          queryKey: ["search"],
                        });
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-[var(--bg-hover)] text-rose-500 font-medium"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Log Out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 ml-1">
                <button
                  type="button"
                  onClick={openLogin}
                  className="h-9 px-3 sm:px-3.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Log In
                </button>
                <button
                  type="button"
                  onClick={openSignup}
                  className="h-9 px-3 sm:px-3.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sign Up
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
