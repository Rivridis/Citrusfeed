import { AppShell } from "@/components/layout/AppShell";

export default function PostDetailLoading() {
  return (
    <AppShell mobileTitle="Discussion">
      <div className="space-y-3">
        <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-5 animate-pulse space-y-4">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-full bg-[var(--bg-subtle)]" />
            <div className="space-y-1.5">
              <div className="h-3 w-28 rounded bg-[var(--bg-subtle)]" />
              <div className="h-2.5 w-40 rounded bg-[var(--bg-subtle)]" />
            </div>
          </div>
          <div className="h-6 w-4/5 rounded bg-[var(--bg-subtle)]" />
          <div className="h-64 w-full rounded-xl bg-[var(--bg-subtle)]" />
        </div>
        <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-5 animate-pulse space-y-3">
          <div className="h-4 w-32 rounded bg-[var(--bg-subtle)]" />
          <div className="h-16 w-full rounded bg-[var(--bg-subtle)]" />
          <div className="h-16 w-5/6 rounded bg-[var(--bg-subtle)]" />
        </div>
      </div>
    </AppShell>
  );
}
