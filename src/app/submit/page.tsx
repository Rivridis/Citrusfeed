import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { CreatePostView } from "@/components/post/CreatePostView";
import { getCommunityDetail } from "@/lib/lemmy/client";
import type { CleanCommunity } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Create Post",
};

export default async function SubmitPostPage({
  searchParams,
}: {
  searchParams: Promise<{ community?: string }>;
}) {
  const { community: communitySlug } = await searchParams;
  let initialCommunity: CleanCommunity | undefined;

  if (communitySlug?.trim()) {
    try {
      initialCommunity = await getCommunityDetail(communitySlug.trim());
    } catch {
      initialCommunity = undefined;
    }
  }

  return (
    <AppShell mobileTitle="Create Post">
      <CreatePostView initialCommunity={initialCommunity} />
    </AppShell>
  );
}
