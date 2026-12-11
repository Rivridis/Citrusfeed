import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { SearchResultsView } from "@/components/search/SearchResultsView";
import { getSession } from "@/lib/auth/session";
import { raceWithTimeout, searchAll } from "@/lib/lemmy/client";
import type { CleanCommunity } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Search",
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; nsfw?: string }>;
}) {
  const { q = "", nsfw } = await searchParams;
  const query = q.trim();
  const session = await getSession();
  const initialAuthenticated = Boolean(session);
  const includeNsfw = session
    ? nsfw === "1" || (nsfw !== "0" && Boolean(session.showNsfw))
    : false;

  let initialCommunities: CleanCommunity[] | undefined;
  if (query) {
    try {
      // Resolve fast community matches within a short 800ms SSR budget; never block navigation on slow Posts FTS
      const fastResult = await raceWithTimeout(
        searchAll({
          query,
          mode: "communities",
          includeNsfw,
          auth: session
            ? { jwt: session.jwt, instanceHost: session.instanceHost }
            : undefined,
        }),
        800
      );
      if (fastResult) {
        initialCommunities = fastResult.communities;
      }
    } catch {
      initialCommunities = undefined;
    }
  }

  return (
    <AppShell mobileTitle={query ? `Search: ${query}` : "Search"}>
      <SearchResultsView
        key={query}
        initialQuery={query}
        initialCommunities={initialCommunities}
        initialAuthenticated={initialAuthenticated}
        initialIncludeNsfw={includeNsfw}
      />
    </AppShell>
  );
}
