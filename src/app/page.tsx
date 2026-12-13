import { HomeFeedClient } from "@/components/feed/HomeFeedClient";
import { AppShell } from "@/components/layout/AppShell";
import { getFeedPosts, raceWithTimeout } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const revalidate = 60;

export default async function HomePage() {
  const initialPage: FeedPage | undefined = await raceWithTimeout(
    getFeedPosts({ listing: "Popular", sort: "Hot", includeNsfw: false }),
    800
  );

  return (
    <AppShell mobileTitle="Popular">
      <HomeFeedClient
        initialPage={initialPage}
        initialWasSubscribed={false}
        initialHasSession={false}
        initialIncludeNsfw={false}
      />
    </AppShell>
  );
}
