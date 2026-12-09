import { HomeFeedClient } from "@/components/feed/HomeFeedClient";
import { AppShell } from "@/components/layout/AppShell";
import { getSession } from "@/lib/auth/session";
import { getFeedPosts } from "@/lib/lemmy/client";
import type { FeedPage } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSession();
  let initialPage: FeedPage | undefined;
  let initialWasSubscribed = false;

  if (session) {
    try {
      const subPage = await getFeedPosts({
        listing: "Subscribed",
        sort: "Hot",
        auth: { jwt: session.jwt, instanceHost: session.instanceHost },
      });
      if (subPage.posts.length > 0) {
        initialPage = subPage;
        initialWasSubscribed = true;
      }
    } catch {
      initialPage = undefined;
    }
  }

  if (!initialPage) {
    try {
      initialPage = await getFeedPosts({ listing: "Popular", sort: "Hot" });
    } catch {
      initialPage = undefined;
    }
  }

  return (
    <AppShell mobileTitle={initialWasSubscribed ? "Home" : "Popular"}>
      <HomeFeedClient
        initialPage={initialPage}
        initialWasSubscribed={initialWasSubscribed}
      />
    </AppShell>
  );
}
