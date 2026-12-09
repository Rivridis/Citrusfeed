"use client";

import {
  ChevronDown,
  Compass,
  Flame,
  Home,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { TopicIcon } from "@/components/common/TopicIcon";
import { FEATURED_COMMUNITIES, TOPIC_CATEGORIES } from "@/config/topics";
import { useHydrated } from "@/hooks/useHydrated";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences";

function SidebarNavContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const hydrated = useHydrated();
  const [topicsOpen, setTopicsOpen] = useState(true);
  const [communitiesOpen, setCommunitiesOpen] = useState(true);
  const storedRecent = usePreferencesStore((s) => s.recentCommunities);
  const recentCommunities = hydrated ? storedRecent : [];

  const mainLinks = [
    { href: "/", label: "Home", icon: Home, active: pathname === "/" },
    { href: "/all", label: "All", icon: Flame, active: pathname === "/all" },
    {
      href: "/explore",
      label: "Explore",
      icon: Compass,
      active: pathname === "/explore",
    },
  ];

  return (
    <nav className="flex flex-col gap-4 py-3 px-2.5 text-sm">
      {/* Main Feeds */}
      <div className="space-y-0.5">
        {mainLinks.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg font-medium transition-colors",
                item.active
                  ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>

      <hr className="border-[var(--border-subtle)] mx-2" />

      {/* Topics */}
      <div>
        <button
          type="button"
          onClick={() => setTopicsOpen((v) => !v)}
          className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Topics</span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform",
              !topicsOpen && "-rotate-90"
            )}
          />
        </button>

        {topicsOpen && (
          <div className="mt-1 space-y-0.5">
            {TOPIC_CATEGORIES.map((topic) => {
              const href = `/t/${topic.slug}`;
              const active = pathname === href;
              return (
                <Link
                  key={topic.slug}
                  href={href}
                  prefetch={false}
                  onClick={onNavigate}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2 rounded-lg transition-colors",
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <TopicIcon icon={topic.icon} className="h-4 w-4 shrink-0" />
                  <span className="truncate">{topic.title}</span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <hr className="border-[var(--border-subtle)] mx-2" />

      {/* Featured Communities */}
      <div>
        <button
          type="button"
          onClick={() => setCommunitiesOpen((v) => !v)}
          className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Communities</span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform",
              !communitiesOpen && "-rotate-90"
            )}
          />
        </button>

        {communitiesOpen && (
          <div className="mt-1 space-y-0.5">
            {FEATURED_COMMUNITIES.map((c) => {
              const href = `/c/${c.slug}`;
              const active = pathname === href;
              return (
                <Link
                  key={c.slug}
                  href={href}
                  prefetch={false}
                  onClick={onNavigate}
                  className={cn(
                    "flex items-center gap-2.5 px-3 py-1.5 rounded-lg transition-colors",
                    active
                      ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <CommunityAvatar name={c.name} size="xs" />
                  <span className="truncate">c/{c.name}</span>
                </Link>
              );
            })}
            <Link
              href="/communities"
              onClick={onNavigate}
              className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Browse all communities</span>
            </Link>
          </div>
        )}
      </div>

      {/* Recently Viewed */}
      {recentCommunities.length > 0 && (
        <>
          <hr className="border-[var(--border-subtle)] mx-2" />
          <div>
            <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Recent
            </div>
            <div className="mt-1 space-y-0.5">
              {recentCommunities.map((c) => (
                <Link
                  key={c.slug}
                  href={`/c/${c.slug}`}
                  onClick={onNavigate}
                  className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <CommunityAvatar
                    name={c.handle.replace(/^c\//, "")}
                    icon={c.icon}
                    size="xs"
                  />
                  <span className="truncate">{c.handle}</span>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}
    </nav>
  );
}

export function LeftSidebar() {
  const hydrated = useHydrated();
  const {
    sidebarCollapsed: storedCollapsed,
    mobileDrawerOpen,
    setMobileDrawerOpen,
  } = usePreferencesStore();
  const sidebarCollapsed = hydrated ? storedCollapsed : false;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mobileDrawerOpen) {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawerOpen, setMobileDrawerOpen]);

  return (
    <>
      {/* Desktop collapsible rail */}
      <aside
        aria-label="Primary Navigation"
        className={cn(
          "hidden lg:block shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-[width] duration-200 overflow-hidden",
          sidebarCollapsed ? "w-0 border-r-0" : "w-60"
        )}
      >
        <div className="sticky top-14 h-[calc(100vh-3.5rem)] w-60 overflow-y-auto">
          <SidebarNavContent />
        </div>
      </aside>

      {/* Mobile slide-out drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            aria-label="Mobile Navigation"
            className="relative z-10 w-72 max-w-[85vw] h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] flex flex-col shadow-2xl"
          >
            <div className="flex items-center justify-between h-14 px-4 border-b border-[var(--border-subtle)]">
              <span className="font-extrabold text-base text-[var(--text-primary)]">
                citrusfeed
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto pb-8">
              <SidebarNavContent
                onNavigate={() => setMobileDrawerOpen(false)}
              />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
