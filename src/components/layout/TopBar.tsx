"use client";

import {
  ChevronDown,
  Eye,
  EyeOff,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { findTopicBySlug } from "@/config/topics";
import { useHydrated } from "@/hooks/useHydrated";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences";

function getMobileTitle(pathname: string): string {
  if (pathname === "/") return "Popular";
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
  return "Citrusfeed";
}

export function TopBar({ customTitle }: { customTitle?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);

  const hydrated = useHydrated();
  const {
    theme,
    toggleTheme,
    blurNsfw: storedBlurNsfw,
    toggleBlurNsfw,
    sidebarCollapsed: storedSidebarCollapsed,
    toggleSidebarCollapsed,
    setMobileDrawerOpen,
  } = usePreferencesStore();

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setMobileSearchOpen(false);
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const pageTitle = customTitle || getMobileTitle(pathname);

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
              type="search"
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
              className="flex items-center gap-2 shrink-0 group"
              aria-label="Citrusfeed Home"
            >
              <span className="h-8 w-8 rounded-full bg-[var(--accent)] flex items-center justify-center text-white shadow-sm group-hover:scale-105 transition-transform">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 3v9l6.4 6.4" />
                  <path d="M12 12L5.6 18.4" />
                  <path d="M12 12H3" />
                </svg>
              </span>
              <span className="hidden lg:inline text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                citrusfeed
              </span>
            </Link>

            {/* Mobile feed selector / title */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-hover)] min-w-0"
            >
              <span className="font-bold text-base truncate text-[var(--text-primary)]">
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
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search posts and communities"
                aria-label="Search posts and communities"
                className="w-full h-10 pl-10 pr-16 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-transparent focus:border-[var(--border-strong)] focus:outline-none transition-colors"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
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
              onClick={toggleBlurNsfw}
              aria-label={blurNsfw ? "Unblur NSFW previews" : "Blur NSFW previews"}
              title={
                blurNsfw
                  ? "NSFW blurred (click to show)"
                  : "NSFW visible (click to blur)"
              }
              className={cn(
                "inline-flex items-center gap-1.5 h-9 px-2.5 rounded-full text-xs font-medium transition-colors",
                blurNsfw
                  ? "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                  : "bg-rose-500/15 text-rose-500 hover:bg-rose-500/25"
              )}
            >
              {blurNsfw ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">
                {blurNsfw ? "NSFW Blur" : "NSFW Shown"}
              </span>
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
          </div>
        </div>
      )}
    </header>
  );
}
