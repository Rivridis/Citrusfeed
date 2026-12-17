import type { Metadata } from "next";
import { PostFeed } from "@/components/feed/PostFeed";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "All Feeds",
};

export default function AllFeedPage() {
  return (
    <AppShell mobileTitle="All">
      <PostFeed
        source={{ mode: "listing", listing: "All" }}
        initialIncludeNsfw={false}
        initialHasSession={false}
      />
    </AppShell>
  );
}
