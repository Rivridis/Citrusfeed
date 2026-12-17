"use client";

import { useSearchParams } from "next/navigation";
import { SearchResultsView } from "./SearchResultsView";

export function SearchPageClient() {
  const searchParams = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();

  return <SearchResultsView key={query} initialQuery={query} />;
}
