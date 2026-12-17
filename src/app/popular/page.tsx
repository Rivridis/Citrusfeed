import type { Metadata } from "next";
import { PostFeed } from "@/components/feed/PostFeed";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "Popular",
};

export default function PopularFeedPage() {
  return (
    <AppShell mobileTitle="Popular">
      <PostFeed
        source={{ mode: "listing", listing: "Popular" }}
        initialIncludeNsfw={false}
        initialHasSession={false}
      />
    </AppShell>
  );
}
