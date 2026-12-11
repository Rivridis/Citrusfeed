import type { Metadata } from "next";
import { AppShell } from "@/components/layout/AppShell";
import {
  ProfileSignInPrompt,
  ProfileView,
} from "@/components/profile/ProfileView";
import { getSession } from "@/lib/auth/session";
import { getUserProfile } from "@/lib/lemmy/client";
import type { UserProfileData } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My Profile",
};

export default async function MyProfilePage() {
  const session = await getSession();
  if (!session) {
    return (
      <AppShell mobileTitle="Profile">
        <ProfileSignInPrompt />
      </AppShell>
    );
  }

  const slug = `${session.username}~${session.instanceHost}`;
  const includeNsfw = Boolean(session.showNsfw);
  let initialProfile: UserProfileData | undefined;

  try {
    initialProfile = await getUserProfile({
      slug,
      sort: "New",
      includeNsfw,
      auth: { jwt: session.jwt, instanceHost: session.instanceHost },
    });
  } catch {
    initialProfile = undefined;
  }

  return (
    <AppShell mobileTitle={`u/${session.username}`}>
      <ProfileView
        slug={slug}
        initialProfile={initialProfile}
        initialIncludeNsfw={includeNsfw}
        initialHasSession={true}
      />
    </AppShell>
  );
}
