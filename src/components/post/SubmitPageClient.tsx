"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import type { CleanCommunity } from "@/lib/lemmy/types";
import { CreatePostView } from "./CreatePostView";

export function SubmitPageClient() {
  const searchParams = useSearchParams();
  const communitySlug = (searchParams.get("community") ?? "").trim();

  const { data: initialCommunity } = useQuery<CleanCommunity | undefined>({
    queryKey: ["community-detail", communitySlug],
    enabled: Boolean(communitySlug),
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch(
        `/api/lemmy/community?slug=${encodeURIComponent(communitySlug)}`
      );
      if (!res.ok) return undefined;
      return (await res.json()) as CleanCommunity;
    },
  });

  return (
    <CreatePostView
      key={initialCommunity?.slug ?? "default"}
      initialCommunity={initialCommunity}
    />
  );
}
