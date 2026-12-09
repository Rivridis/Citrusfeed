import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { PostFeed } from "@/components/feed/PostFeed";
import { getFeedPosts } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "All Feeds",
};

export default async function AllFeedPage() {
  let initialPage: FeedPage | undefined;
  try {
    initialPage = await getFeedPosts({ listing: "All", sort: "Hot" });
  } catch {
    initialPage = undefined;
  }

  return (
    <AppShell mobileTitle="All">
      <PostFeed
        source={{ mode: "listing", listing: "All" }}
        initialPage={initialPage}
      />
    </AppShell>
  );
}
