import type { Metadata } from "next";
import { PostDetailPageClient } from "@/components/post/PostDetailPageClient";

export const metadata: Metadata = {
  title: "Discussion",
};

export function generateStaticParams() {
  return [{ id: "__shell__" }];
}

export default function PostDetailPage() {
  return <PostDetailPageClient />;
}
