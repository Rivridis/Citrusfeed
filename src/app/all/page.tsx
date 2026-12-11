import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { PostFeed } from "@/components/feed/PostFeed";
import { getSession } from "@/lib/auth/session";
import { getFeedPosts, raceWithTimeout } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "All Feeds",
};

export default async function AllFeedPage() {
  const session = await getSession();
  const includeNsfw = Boolean(session?.showNsfw);
  const initialPage: FeedPage | undefined = await raceWithTimeout(
    getFeedPosts({
      listing: "All",
      sort: "Hot",
      includeNsfw,
      auth: session
        ? { jwt: session.jwt, instanceHost: session.instanceHost }
        : undefined,
    }),
    350
  );

  return (
    <AppShell mobileTitle="All">
      <PostFeed
        source={{ mode: "listing", listing: "All" }}
        initialPage={initialPage}
        initialIncludeNsfw={includeNsfw}
        initialHasSession={Boolean(session)}
      />
    </AppShell>
  );
}
