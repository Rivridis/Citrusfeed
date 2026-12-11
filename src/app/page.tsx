import { HomeFeedClient } from "@/components/feed/HomeFeedClient";
import { AppShell } from "@/components/layout/AppShell";
import { getSession } from "@/lib/auth/session";
import { getFeedPosts, raceWithTimeout } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSession();
  const hasSession = Boolean(session);
  const includeNsfw = Boolean(session?.showNsfw);
  let initialPage: FeedPage | undefined;
  let initialWasSubscribed = false;

  if (session) {
    const subPage = await raceWithTimeout(
      getFeedPosts({
        listing: "Subscribed",
        sort: "Hot",
        includeNsfw,
        auth: { jwt: session.jwt, instanceHost: session.instanceHost },
      }),
      350
    );

    if (subPage) {
      if (subPage.posts.length > 0) {
        initialPage = subPage;
        initialWasSubscribed = true;
      } else {
        // User has a session with 0 posts in Following; race Popular fallback briefly
        initialPage = await raceWithTimeout(
          getFeedPosts({
            listing: "Popular",
            sort: "Hot",
            includeNsfw,
            auth: { jwt: session.jwt, instanceHost: session.instanceHost },
          }),
          250
        );
      }
    } else {
      // Upstream exceeded 350ms: render Following immediately while background promise warms cache
      initialWasSubscribed = true;
    }
  } else {
    initialPage = await raceWithTimeout(
      getFeedPosts({ listing: "Popular", sort: "Hot", includeNsfw: false }),
      350
    );
  }

  return (
    <AppShell mobileTitle={initialWasSubscribed ? "Home" : "Popular"}>
      <HomeFeedClient
        initialPage={initialPage}
        initialWasSubscribed={initialWasSubscribed}
        initialHasSession={hasSession}
        initialIncludeNsfw={includeNsfw}
      />
    </AppShell>
  );
}
