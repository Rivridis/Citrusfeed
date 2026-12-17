import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import { MyProfileClient } from "@/components/profile/MyProfileClient";

export const metadata: Metadata = {
  title: "My Profile",
};

export default function MyProfilePage() {
  return (
    <AppShell mobileTitle="Profile">
      <MyProfileClient />
    </AppShell>
  );
}
