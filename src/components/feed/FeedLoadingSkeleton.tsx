import { AppShell } from "@/components/layout/AppShell";

export function FeedSkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-0 lg:space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-4 animate-pulse space-y-3"
        >
          <div className="flex items-center gap-2">
            <div className="h-5 w-5 rounded-full bg-[var(--bg-subtle)]" />
            <div className="h-3 w-36 rounded bg-[var(--bg-subtle)]" />
          </div>
          <div className="h-5 w-3/4 rounded bg-[var(--bg-subtle)]" />
          <div className="h-44 w-full rounded-xl bg-[var(--bg-subtle)]" />
          <div className="flex gap-2">
            <div className="h-8 w-20 rounded-full bg-[var(--bg-subtle)]" />
            <div className="h-8 w-16 rounded-full bg-[var(--bg-subtle)]" />
            <div className="h-8 w-16 rounded-full bg-[var(--bg-subtle)]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DefaultPageLoading() {
  return (
    <AppShell>
      <FeedSkeletonCards />
    </AppShell>
  );
}
