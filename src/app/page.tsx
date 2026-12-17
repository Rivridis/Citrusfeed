import { HomeFeedClient } from "@/components/feed/HomeFeedClient";
import { AppShell } from "@/components/layout/AppShell";

export default function HomePage() {
  return (
    <AppShell mobileTitle="Popular">
      <HomeFeedClient
        initialWasSubscribed={false}
        initialHasSession={false}
        initialIncludeNsfw={false}
      />
    </AppShell>
  );
}
