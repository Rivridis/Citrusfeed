"use client";

import { ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

function isSafeHttpUrl(raw: string | null): string | null {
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

export function OpenLinkClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const safeUrl = isSafeHttpUrl(searchParams.get("url"));
  const [failed, setFailed] = useState(!safeUrl);

  useEffect(() => {
    if (!safeUrl) {
      return;
    }
    let active = true;
    fetch(`/api/lemmy/open?url=${encodeURIComponent(safeUrl)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { path?: string | null } | null) => {
        if (!active) return;
        if (data?.path) {
          router.replace(data.path);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [safeUrl, router]);

  if (!failed && safeUrl) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center space-y-3 mx-3 lg:mx-0">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)] mx-auto" />
        <p className="text-sm text-[var(--text-secondary)]">
          Opening link inside Citrusfeed…
        </p>
      </div>
    );
  }

  return (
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
  );
}
