import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getSession } from "@/lib/auth/session";
import { resolveExternalLemmyUrl } from "@/lib/lemmy/client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Open Link",
};

function isSafeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export default async function OpenLemmyLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ url?: string }>;
}) {
  const { url } = await searchParams;
  const safeUrl = isSafeHttpUrl(url);

  let resolvedPath: string | null = null;
  if (safeUrl) {
    try {
      const session = await getSession();
      resolvedPath = await resolveExternalLemmyUrl(
        safeUrl,
        session
          ? { jwt: session.jwt, instanceHost: session.instanceHost }
          : undefined
      );
    } catch {
      resolvedPath = null;
    }
  }

  if (resolvedPath) {
    redirect(resolvedPath);
  }

  return (
    <AppShell mobileTitle="Open Link">
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-4 mx-3 lg:mx-0">
        <h1 className="text-lg font-bold text-[var(--text-primary)]">
          Could not open link inside Citrusfeed
        </h1>
        <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
          This link could not be resolved on the network right now. You can open
          the original page or return home.
        </p>
        <div className="flex items-center justify-center gap-2.5 flex-wrap">
          {safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold transition-colors"
            >
              <span>Open original link</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          <Link
            href="/"
            prefetch={false}
            className="inline-flex items-center h-9 px-4 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
