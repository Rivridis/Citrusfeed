import type { Metadata } from "next";
import { Suspense } from "react";
import { FeedSkeletonCards } from "@/components/feed/FeedLoadingSkeleton";
import { AppShell } from "@/components/layout/AppShell";
import { SearchPageClient } from "@/components/search/SearchPageClient";

export const metadata: Metadata = {
  title: "Search",
};

export default function SearchPage() {
  return (
    <AppShell mobileTitle="Search">
      <Suspense fallback={<FeedSkeletonCards count={3} />}>
        <SearchPageClient />
      </Suspense>
    </AppShell>
  );
}
