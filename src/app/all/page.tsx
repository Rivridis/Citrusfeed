import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { PostFeed } from "@/components/feed/PostFeed";
import { getFeedPosts, raceWithTimeout } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "All Feeds",
};

export default async function AllFeedPage() {
  const initialPage: FeedPage | undefined = await raceWithTimeout(
    getFeedPosts({
      listing: "All",
      sort: "Hot",
      includeNsfw: false,
    }),
    800
  );

  return (
    <AppShell mobileTitle="All">
      <PostFeed
        source={{ mode: "listing", listing: "All" }}
        initialPage={initialPage}
        initialIncludeNsfw={false}
        initialHasSession={false}
      />
    </AppShell>
  );
}
