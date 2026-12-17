import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SubmitPageClient } from "@/components/post/SubmitPageClient";

export const metadata: Metadata = {
  title: "Create Post",
};

export default function SubmitPostPage() {
  return (
    <AppShell mobileTitle="Create Post">
      <Suspense
        fallback={
          <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-6 animate-pulse h-64" />
        }
      >
        <SubmitPageClient />
      </Suspense>
    </AppShell>
  );
}
