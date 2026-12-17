import type { Metadata } from "next";
import { UserProfilePageClient } from "@/components/profile/UserProfilePageClient";

export const metadata: Metadata = {
  title: "Profile",
};

export function generateStaticParams() {
  return [{ slug: "__shell__" }];
}

export default function UserProfilePage() {
  return <UserProfilePageClient />;
}
