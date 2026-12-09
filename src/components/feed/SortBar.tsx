"use client";

import { Clock, Flame, TrendingUp } from "lucide-react";
import type { FeedSort, TopPeriod } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";

const SORT_OPTIONS: { value: FeedSort; label: string; icon: typeof Flame }[] = [
  { value: "Hot", label: "Hot", icon: Flame },
  { value: "Top", label: "Top", icon: TrendingUp },
  { value: "New", label: "New", icon: Clock },
];

const TOP_PERIODS: { value: TopPeriod; label: string }[] = [
  { value: "TopDay", label: "Today" },
  { value: "TopWeek", label: "This Week" },
  { value: "TopMonth", label: "This Month" },
  { value: "TopAll", label: "All Time" },
];

export function SortBar({
  sort,
  topPeriod,
  onSortChange,
  onTopPeriodChange,
}: {
  sort: FeedSort;
  topPeriod: TopPeriod;
  onSortChange: (sort: FeedSort) => void;
  onTopPeriodChange: (period: TopPeriod) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 lg:px-0 lg:py-0 lg:mb-3 border-b lg:border-b-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:bg-transparent">
      <div className="flex items-center gap-1.5" role="tablist" aria-label="Sort posts">
        {SORT_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = sort === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSortChange(opt.value)}
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-colors",
                active
                  ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4",
                  active && opt.value === "Hot" && "text-[var(--accent)]"
                )}
              />
              <span>{opt.label}</span>
            </button>
          );
        })}

        {sort === "Top" && (
          <select
            aria-label="Top timeframe"
            value={topPeriod}
            onChange={(e) => onTopPeriodChange(e.target.value as TopPeriod)}
            className="ml-1 h-8 px-2.5 rounded-full bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] cursor-pointer"
          >
            {TOP_PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
