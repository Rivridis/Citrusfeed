import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { SearchResultsView } from "@/components/search/SearchResultsView";
import { getSession } from "@/lib/auth/session";
import { searchAll } from "@/lib/lemmy/client";
import type { SearchData } from "@/lib/lemmy/types";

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
  const includeNsfw = nsfw !== "0";

  let initialData: SearchData | undefined;
  let initialAuthenticated = false;
  if (query) {
    try {
      const session = await getSession();
      initialAuthenticated = Boolean(session);
      initialData = await searchAll({
        query,
        includeNsfw,
        auth: session
          ? { jwt: session.jwt, instanceHost: session.instanceHost }
          : undefined,
      });
    } catch {
      initialData = undefined;
    }
  }

  return (
    <AppShell mobileTitle={query ? `Search: ${query}` : "Search"}>
      <SearchResultsView
        initialQuery={query}
        initialData={initialData}
        initialAuthenticated={initialAuthenticated}
      />
    </AppShell>
  );
}
