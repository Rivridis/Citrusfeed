import type { Metadata } from "next";
import Link from "next/link";
import { CommunityInfoPanel } from "@/components/community/CommunityInfoPanel";
import { AppShell } from "@/components/layout/AppShell";
import { PostThreadView } from "@/components/post/PostThreadView";
import { getSession } from "@/lib/auth/session";
import { getPostDetail } from "@/lib/lemmy/client";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const postId = Number(id);
  if (!Number.isInteger(postId) || postId <= 0) {
    return { title: "Post not found" };
  }
  try {
    const detail = await getPostDetail({ postId });
    return {
      title: detail.post.title,
      description: `${detail.post.community.handle} · ${detail.post.commentsCount} comments`,
    };
  } catch {
    return { title: "Discussion" };
  }
}

export default async function PostDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const postId = Number(id);

  if (!Number.isInteger(postId) || postId <= 0) {
    return (
      <AppShell>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
          <p className="text-sm text-[var(--text-secondary)]">
            Invalid post link.
          </p>
        </div>
      </AppShell>
    );
  }

  let data: Awaited<ReturnType<typeof getPostDetail>> | null = null;
  let hasSession = false;
  try {
    const session = await getSession();
    hasSession = Boolean(session);
    data = await getPostDetail({
      postId,
      auth: session
        ? { jwt: session.jwt, instanceHost: session.instanceHost }
        : undefined,
    });
  } catch {
    data = null;
  }

  if (!data) {
    return (
      <AppShell>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0">
          <h1 className="text-lg font-bold">Discussion unavailable</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            This post could not be loaded right now.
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
    <AppShell
      mobileTitle={data.community.handle}
      rightSidebar={
        <CommunityInfoPanel community={data.community} showVisitButton />
      }
    >
      <PostThreadView data={data} initialHasSession={hasSession} />
    </AppShell>
  );
}
