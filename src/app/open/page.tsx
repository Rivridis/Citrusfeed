import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { OpenLinkClient } from "@/components/open/OpenLinkClient";

export const metadata: Metadata = {
  title: "Open Link",
};

export default function OpenLemmyLinkPage() {
  return (
    <AppShell mobileTitle="Open Link">
      <Suspense
        fallback={
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            Opening link inside Citrusfeed…
          </div>
        }
      >
        <OpenLinkClient />
      </Suspense>
    </AppShell>
  );
}
