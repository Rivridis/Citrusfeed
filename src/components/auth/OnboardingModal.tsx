"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Loader2,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { TopicIcon } from "@/components/common/TopicIcon";
import { TOPIC_CATEGORIES, type TopicCategory } from "@/config/topics";
import type { SubscribedCommunitySummary } from "@/lib/lemmy/auth-api";
import type { OnboardingTopicGroup } from "@/lib/lemmy/client";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { SearchData } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";

export function OnboardingModal() {
  const queryClient = useQueryClient();
  const {
    onboardingOpen,
    closeOnboarding,
    user,
    subscribedCommunities,
    upsertSubscription,
    setPendingOnboarding,
  } = useAuthStore();

  const [step, setStep] = useState<"topics" | "communities">("topics");
  const [saving, setSaving] = useState(false);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([
    "gaming",
    "tech",
  ]);
  const [selectedOverrides, setSelectedOverrides] = useState<string[] | null>(
    null
  );
  const [extraSearchQuery, setExtraSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(extraSearchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [extraSearchQuery]);

  const handleClose = useCallback(() => {
    setStep("topics");
    setSelectedOverrides(null);
    setExtraSearchQuery("");
    closeOnboarding();
  }, [closeOnboarding]);

  const { data: fetchedGroups, isLoading: loadingGroups } = useQuery<
    OnboardingTopicGroup[]
  >({
    queryKey: ["onboarding-communities", selectedTopics.slice().sort().join(",")],
    enabled:
      onboardingOpen && step === "communities" && selectedTopics.length > 0,
    queryFn: async () => {
      const qs = encodeURIComponent(selectedTopics.join(","));
      const res = await fetch(`/api/lemmy/communities/onboarding?topics=${qs}`);
      if (!res.ok) throw new Error("Failed to load");
      const data = (await res.json()) as { topics?: OnboardingTopicGroup[] };
      return data.topics ?? [];
    },
  });

  const { data: searchResults, isFetching: searchingExtra } =
    useQuery<SearchData>({
      queryKey: ["onboarding-extra-search", debouncedQuery],
      enabled:
        onboardingOpen &&
        step === "communities" &&
        debouncedQuery.length >= 2,
      queryFn: async () => {
        const res = await fetch(
          `/api/lemmy/search?q=${encodeURIComponent(debouncedQuery)}`
        );
        if (!res.ok) return { posts: [], communities: [] };
        return (await res.json()) as SearchData;
      },
    });

  const groups = useMemo(() => fetchedGroups ?? [], [fetchedGroups]);

  // Auto-select existing subscriptions + top 3 active communities per selected topic until user edits
  const defaultSelected = useMemo(() => {
    const set = new Set(
      subscribedCommunities.map((c) => c.lemmyName.toLowerCase())
    );
    const out: string[] = subscribedCommunities.map((c) => c.lemmyName);
    for (const group of groups) {
      for (const c of group.communities.slice(0, 3)) {
        if (!set.has(c.lemmyName.toLowerCase())) {
          set.add(c.lemmyName.toLowerCase());
          out.push(c.lemmyName);
        }
      }
    }
    return out;
  }, [groups, subscribedCommunities]);

  const selectedLemmyNames = selectedOverrides ?? defaultSelected;

  useEffect(() => {
    if (!onboardingOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onboardingOpen, handleClose]);

  if (!onboardingOpen) return null;

  const toggleTopic = (slug: string) => {
    setSelectedOverrides(null);
    setSelectedTopics((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  };

  const toggleCommunity = (lemmyName: string) => {
    const lower = lemmyName.toLowerCase();
    const exists = selectedLemmyNames.some((n) => n.toLowerCase() === lower);
    if (exists) {
      setSelectedOverrides(
        selectedLemmyNames.filter((n) => n.toLowerCase() !== lower)
      );
    } else {
      setSelectedOverrides([...selectedLemmyNames, lemmyName]);
    }
  };

  const selectAllInGroup = (group: OnboardingTopicGroup, selectAll: boolean) => {
    const groupNames = new Set(
      group.communities.map((c) => c.lemmyName.toLowerCase())
    );
    if (selectAll) {
      const merged = [...selectedLemmyNames];
      const existing = new Set(merged.map((n) => n.toLowerCase()));
      for (const c of group.communities) {
        if (!existing.has(c.lemmyName.toLowerCase())) {
          merged.push(c.lemmyName);
        }
      }
      setSelectedOverrides(merged);
    } else {
      setSelectedOverrides(
        selectedLemmyNames.filter((n) => !groupNames.has(n.toLowerCase()))
      );
    }
  };

  const handleFinish = async () => {
    if (selectedLemmyNames.length === 0) {
      handleClose();
      return;
    }

    if (!user) {
      setPendingOnboarding(selectedLemmyNames);
      handleClose();
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/lemmy/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lemmyNames: selectedLemmyNames }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          subscribed?: SubscribedCommunitySummary[];
        };
        for (const c of data.subscribed ?? []) {
          upsertSubscription(c, true);
        }
        await queryClient.invalidateQueries({ queryKey: ["feed"] });
      }
    } finally {
      setSaving(false);
      handleClose();
    }
  };

  const extraCommunities = (searchResults?.communities ?? []).filter(
    (c) => !c.nsfw && c.subscribers >= 50
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Customize your feed"
    >
      <div
        className="w-full max-w-2xl rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            {step === "communities" && (
              <button
                type="button"
                onClick={() => setStep("topics")}
                aria-label="Back to topics"
                className="p-1.5 -ml-1.5 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <h2 className="text-lg font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                {step === "topics"
                  ? "What are you into?"
                  : "Active communities for you"}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {step === "topics"
                  ? "Pick topics to discover the most active communities"
                  : user
                    ? "Your selections sync to your account across devices"
                    : "Your selections will sync automatically on your first sign in"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close onboarding"
            className="p-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {step === "topics" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {TOPIC_CATEGORIES.map((topic) => {
                const active = selectedTopics.includes(topic.slug);
                return (
                  <button
                    key={topic.slug}
                    type="button"
                    onClick={() => toggleTopic(topic.slug)}
                    className={cn(
                      "flex items-center justify-between gap-2 p-3.5 rounded-2xl border text-left transition-all cursor-pointer",
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] shadow-sm"
                        : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TopicIcon
                        icon={topic.icon as TopicCategory["icon"]}
                        className={cn(
                          "h-4 w-4 shrink-0",
                          active
                            ? "text-[var(--accent)]"
                            : "text-[var(--text-secondary)]"
                        )}
                      />
                      <span className="text-xs sm:text-sm font-bold truncate">
                        {topic.title}
                      </span>
                    </div>
                    {active && (
                      <Check className="h-4 w-4 text-[var(--accent)] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              {/* Live Community Search inside Onboarding */}
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-secondary)]" />
                <input
                  type="text"
                  role="searchbox"
                  inputMode="search"
                  enterKeyHint="search"
                  value={extraSearchQuery}
                  onChange={(e) => setExtraSearchQuery(e.target.value)}
                  placeholder="Search any other community across Lemmy…"
                  className="w-full h-10 pl-10 pr-4 rounded-full bg-[var(--bg-subtle)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>

              {debouncedQuery.length >= 2 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>Search Results</span>
                    {searchingExtra && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                    )}
                  </div>
                  {extraCommunities.length === 0 && !searchingExtra ? (
                    <p className="text-xs text-[var(--text-secondary)] py-2">
                      No active communities matched &ldquo;{debouncedQuery}
                      &rdquo;.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {extraCommunities.slice(0, 8).map((c) => {
                        const lemmyName = c.sourceAddress.replace(/^!/, "");
                        const joined = selectedLemmyNames.some(
                          (n) => n.toLowerCase() === lemmyName.toLowerCase()
                        );
                        return (
                          <div
                            key={c.slug}
                            className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CommunityAvatar
                                name={c.name}
                                icon={c.icon}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                                  {c.handle}
                                </div>
                                <div className="text-[11px] text-[var(--text-secondary)]">
                                  {formatCompactNumber(c.subscribers)} members
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleCommunity(lemmyName)}
                              className={cn(
                                "px-3 py-1 rounded-full text-[11px] font-bold transition-colors shrink-0 cursor-pointer",
                                joined
                                  ? "bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]"
                                  : "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white"
                              )}
                            >
                              {joined ? "Joined" : "Join"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {loadingGroups ? (
                <div className="py-12 flex flex-col items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
                  <span>Discovering active communities…</span>
                </div>
              ) : (
                <div className="space-y-5">
                  {groups.map((group) => {
                    const allSelected =
                      group.communities.length > 0 &&
                      group.communities.every((c) =>
                        selectedLemmyNames.some(
                          (n) => n.toLowerCase() === c.lemmyName.toLowerCase()
                        )
                      );

                    return (
                      <div key={group.slug} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            {group.title} ({group.communities.length})
                          </h3>
                          <button
                            type="button"
                            onClick={() =>
                              selectAllInGroup(group, !allSelected)
                            }
                            className="text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            {allSelected ? "Deselect all" : "Select all"}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {group.communities.map((c) => {
                            const joined = selectedLemmyNames.some(
                              (n) =>
                                n.toLowerCase() === c.lemmyName.toLowerCase()
                            );
                            return (
                              <div
                                key={`${group.slug}-${c.lemmyName}`}
                                className="flex items-center justify-between gap-2.5 p-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <CommunityAvatar
                                    name={c.name}
                                    icon={c.icon}
                                    size="md"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                                      {c.handle}
                                    </div>
                                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                                      <Users className="h-3 w-3 shrink-0" />
                                      <span>
                                        {formatCompactNumber(c.subscribers)}
                                      </span>
                                      {c.activeWeek > 0 && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                            {formatCompactNumber(c.activeWeek)}
                                            /wk
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => toggleCommunity(c.lemmyName)}
                                  className={cn(
                                    "px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors shrink-0 cursor-pointer",
                                    joined
                                      ? "bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]"
                                      : "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white"
                                  )}
                                >
                                  {joined ? "Joined" : "Join"}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30 flex items-center justify-between gap-3">
          {step === "topics" ? (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Skip for now
              </button>
              <button
                type="button"
                disabled={selectedTopics.length === 0}
                onClick={() => setStep("communities")}
                className="px-6 h-10 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Continue ({selectedTopics.length})
              </button>
            </>
          ) : (
            <>
              <span className="text-xs text-[var(--text-secondary)] font-medium">
                {selectedLemmyNames.length} communities selected
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={handleFinish}
                className="px-6 h-10 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {user ? "Save & Open Home Feed" : "Save Picks"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
