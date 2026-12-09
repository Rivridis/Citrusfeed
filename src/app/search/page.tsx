import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { SearchResultsView } from "@/components/search/SearchResultsView";
import { searchAll } from "@/lib/lemmy/client";
import type { SearchData } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Search",
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const query = q.trim();

  let initialData: SearchData | undefined;
  if (query) {
    try {
      initialData = await searchAll({ query });
    } catch {
      initialData = undefined;
    }
  }

  return (
    <AppShell mobileTitle={query ? `Search: ${query}` : "Search"}>
      <SearchResultsView initialQuery={query} initialData={initialData} />
    </AppShell>
  );
}
