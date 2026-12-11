import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { ProfileView } from "@/components/profile/ProfileView";
import { getSession } from "@/lib/auth/session";
import { getUserProfile } from "@/lib/lemmy/client";
import { resolveUserParam } from "@/lib/lemmy/normalizers";
import type { UserProfileData } from "@/lib/lemmy/types";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { username } = resolveUserParam(slug);
  return {
    title: `u/${username}`,
  };
}

export default async function UserProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { username } = resolveUserParam(slug);
  const session = await getSession();
  const includeNsfw = Boolean(session?.showNsfw);

  let initialProfile: UserProfileData | undefined;
  try {
    initialProfile = await getUserProfile({
      slug,
      sort: "New",
      includeNsfw,
      auth: session
        ? { jwt: session.jwt, instanceHost: session.instanceHost }
        : undefined,
    });
  } catch {
    initialProfile = undefined;
  }

  if (!initialProfile) {
    return (
      <AppShell mobileTitle={`u/${username}`}>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0">
          <h1 className="text-lg font-bold">Profile unavailable</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            We couldn&apos;t load this user profile right now.
          </p>
          <Link
            href="/"
            className="inline-block px-4 py-2 rounded-full bg-[var(--accent)] text-white text-xs font-semibold"
          >
            Back to Home
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell mobileTitle={`u/${initialProfile.person.handle}`}>
      <ProfileView
        slug={slug}
        initialProfile={initialProfile}
        initialIncludeNsfw={includeNsfw}
        initialHasSession={Boolean(session)}
      />
    </AppShell>
  );
}
