import type { Metadata } from "next";
import { PostFeed } from "@/components/feed/PostFeed";
import { AppShell } from "@/components/layout/AppShell";
import { getFeedPosts } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Popular",
};

export default async function PopularFeedPage() {
  let initialPage: FeedPage | undefined;
  try {
    initialPage = await getFeedPosts({ listing: "Popular", sort: "Hot" });
  } catch {
    initialPage = undefined;
  }

  return (
    <AppShell mobileTitle="Popular">
      <PostFeed
        source={{ mode: "listing", listing: "Popular" }}
        initialPage={initialPage}
      />
    </AppShell>
  );
}
