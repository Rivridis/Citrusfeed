"use client";

import {
  ChevronDown,
  Compass,
  ExternalLink,
  Flame,
  Globe,
  Heart,
  HelpCircle,
  Home,
  Info,
  Plus,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { DiscordIcon, GitHubIcon } from "@/components/common/BrandIcons";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { TopicIcon } from "@/components/common/TopicIcon";
import {
  DISCORD_URL,
  GITHUB_URL,
  WEBSITE_VISITS_COUNT,
} from "@/config/links";
import { TOPIC_CATEGORIES } from "@/config/topics";
import { useHydrated } from "@/hooks/useHydrated";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";

function SidebarNavContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const hydrated = useHydrated();
  const [topicsOpen, setTopicsOpen] = useState(true);
  const [mySubsOpen, setMySubsOpen] = useState(true);
  const [resourcesOpen, setResourcesOpen] = useState(true);
  const storedRecent = usePreferencesStore((s) => s.recentCommunities);
  const recentCommunities = hydrated ? storedRecent : [];
  const { user, subscribedCommunities, openOnboarding } = useAuthStore();

  const mainLinks = [
    {
      href: "/",
      label: user ? "Following" : "Home",
      icon: Home,
      active: pathname === "/",
    },
    {
      href: "/popular",
      label: "Popular",
      icon: Flame,
      active: pathname === "/popular",
    },
    { href: "/all", label: "All", icon: Globe, active: pathname === "/all" },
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
              prefetch={false}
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

      {/* Synced User Communities (shown when signed in) */}
      {user && (
        <>
          <hr className="border-[var(--border-subtle)] mx-2" />
          <div>
            <div className="flex items-center justify-between px-3 py-1.5">
              <button
                type="button"
                onClick={() => setMySubsOpen((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <span>My Communities</span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform",
                    !mySubsOpen && "-rotate-90"
                  )}
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate?.();
                  openOnboarding();
                }}
                aria-label="Add communities"
                title="Pick topics & communities"
                className="p-1 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {mySubsOpen && (
              <div className="mt-1 space-y-0.5">
                {subscribedCommunities.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate?.();
                      openOnboarding();
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs text-[var(--accent)] font-semibold hover:bg-[var(--bg-hover)]"
                  >
                    + Pick topics to follow
                  </button>
                ) : (
                  subscribedCommunities.map((c) => {
                    const href = `/c/${c.slug}`;
                    return (
                      <Link
                        key={c.lemmyName}
                        href={href}
                        prefetch={false}
                        onClick={onNavigate}
                        className={cn(
                          "flex items-center gap-2.5 px-3 py-1.5 rounded-lg transition-colors",
                          pathname === href
                            ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        <CommunityAvatar
                          name={c.name}
                          icon={c.icon}
                          size="xs"
                        />
                        <span className="truncate">{c.handle}</span>
                      </Link>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Recently Viewed Communities */}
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
                  prefetch={false}
                  onClick={onNavigate}
                  className={cn(
                    "flex items-center gap-2.5 px-3 py-1.5 rounded-lg transition-colors",
                    pathname === `/c/${c.slug}`
                      ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  )}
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

      {/* Topics (shown before login; after login all topics land in Following) */}
      {!user && (
        <>
          <hr className="border-[var(--border-subtle)] mx-2" />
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
                      <TopicIcon
                        icon={topic.icon}
                        className="h-4 w-4 shrink-0"
                      />
                      <span className="truncate">{topic.title}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      <hr className="border-[var(--border-subtle)] mx-2" />

      {/* Resources (Reddit-style footer links) */}
      <div>
        <button
          type="button"
          onClick={() => setResourcesOpen((v) => !v)}
          className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Resources</span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform",
              !resourcesOpen && "-rotate-90"
            )}
          />
        </button>

        {resourcesOpen && (
          <div className="mt-1 space-y-0.5">
            <Link
              href="/about"
              prefetch={false}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg transition-colors",
                pathname === "/about"
                  ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              )}
            >
              <Info className="h-4 w-4 shrink-0" />
              <span>About Citrusfeed</span>
            </Link>

            <Link
              href="/about#donate"
              prefetch={false}
              onClick={onNavigate}
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <Heart className="h-4 w-4 shrink-0 text-rose-500" />
              <span>Donate</span>
            </Link>

            <Link
              href="/about#help"
              prefetch={false}
              onClick={onNavigate}
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <HelpCircle className="h-4 w-4 shrink-0" />
              <span>Help &amp; FAQ</span>
            </Link>

            <a
              href={DISCORD_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onNavigate}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <span className="flex items-center gap-3 min-w-0">
                <DiscordIcon className="h-4 w-4 shrink-0 text-[#5865F2]" />
                <span>Discord</span>
              </span>
              <ExternalLink className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
            </a>

            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onNavigate}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <span className="flex items-center gap-3 min-w-0">
                <GitHubIcon className="h-4 w-4 shrink-0" />
                <span>GitHub</span>
              </span>
              <ExternalLink className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
            </a>

            <div className="lg:hidden flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs text-[var(--text-secondary)]">
              <span className="flex items-center gap-3 min-w-0">
                <Users className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span>website visits</span>
              </span>
              <strong className="font-bold text-[var(--text-primary)] tabular-nums">
                {WEBSITE_VISITS_COUNT}
              </strong>
            </div>
          </div>
        )}
      </div>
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
          "hidden lg:block sticky top-14 self-start h-[calc(100vh-3.5rem)] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-[width] duration-200 overflow-x-hidden overflow-y-auto",
          sidebarCollapsed ? "w-0 border-r-0" : "w-60"
        )}
      >
        <div className="w-60">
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
