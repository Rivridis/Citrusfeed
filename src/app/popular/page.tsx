import type { Metadata } from "next";
import { PostFeed } from "@/components/feed/PostFeed";
import { AppShell } from "@/components/layout/AppShell";
import { getSession } from "@/lib/auth/session";
import { getFeedPosts, raceWithTimeout } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Popular",
};

export default async function PopularFeedPage() {
  const session = await getSession();
  const includeNsfw = Boolean(session?.showNsfw);
  const initialPage: FeedPage | undefined = await raceWithTimeout(
    getFeedPosts({
      listing: "Popular",
      sort: "Hot",
      includeNsfw,
      auth: session
        ? { jwt: session.jwt, instanceHost: session.instanceHost }
        : undefined,
    }),
    350
  );

  return (
    <AppShell mobileTitle="Popular">
      <PostFeed
        source={{ mode: "listing", listing: "Popular" }}
        initialPage={initialPage}
        initialIncludeNsfw={includeNsfw}
        initialHasSession={Boolean(session)}
      />
    </AppShell>
  );
}
