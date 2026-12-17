import type { Metadata } from "next";
import { CommunityPageClient } from "@/components/community/CommunityPageClient";

export const metadata: Metadata = {
  title: "Community",
};

export function generateStaticParams() {
  return [{ slug: "__shell__" }];
}

export default function CommunityPage() {
  return <CommunityPageClient />;
}
