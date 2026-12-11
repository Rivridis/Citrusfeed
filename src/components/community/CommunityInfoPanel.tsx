"use client";

import { ChevronDown, Info, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { CleanCommunity } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences";
import { SubscribeButton } from "./SubscribeButton";

export function CommunityInfoPanel({
  community,
  showVisitButton = false,
}: {
  community: CleanCommunity;
  showVisitButton?: boolean;
}) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const addRecentCommunity = usePreferencesStore((s) => s.addRecentCommunity);

  useEffect(() => {
    addRecentCommunity({
      slug: community.slug,
      handle: community.handle,
      title: community.title,
      icon: community.icon,
    });
  }, [
    community.slug,
    community.handle,
    community.title,
    community.icon,
    addRecentCommunity,
  ]);

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-3">
          <CommunityAvatar
            name={community.name}
            icon={community.icon}
            size="md"
          />
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-base text-[var(--text-primary)] truncate">
              {community.title}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {community.handle}
            </p>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-2 py-2.5 border-y border-[var(--border-subtle)] text-center">
          <div>
            <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
              {formatCompactNumber(community.subscribers)}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Members
            </div>
          </div>
          <div>
            <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
              {formatCompactNumber(community.postsCount)}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Posts
            </div>
          </div>
        </div>

        {/* Community Description & Rules */}
        {community.description ? (
          <div className="max-h-72 overflow-y-auto pr-1 text-xs text-[var(--text-secondary)]">
            <MarkdownContent content={community.description} compact />
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            Welcome to {community.handle}.
          </p>
        )}

        {showVisitButton ? (
          <div className="flex items-center gap-2">
            <SubscribeButton
              community={{
                ...community,
                lemmyName: community.sourceAddress.replace(/^!/, ""),
              }}
              className="flex-1"
            />
            <Link
              href={`/c/${community.slug}`}
              prefetch={false}
              className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-bold transition-colors"
            >
              <Users className="h-3.5 w-3.5" />
              Open
            </Link>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <SubscribeButton
              community={{
                ...community,
                lemmyName: community.sourceAddress.replace(/^!/, ""),
              }}
              className="flex-1"
            />
            <Link
              href={`/submit?community=${encodeURIComponent(community.slug)}`}
              prefetch={false}
              className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-bold transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Post
            </Link>
          </div>
        )}

        {/* Quiet disclosure for underlying source address */}
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setSourceOpen((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] transition-colors"
          >
            <span className="inline-flex items-center gap-1">
              <Info className="h-3 w-3" />
              Community details
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                sourceOpen && "rotate-180"
              )}
            />
          </button>
          {sourceOpen && (
            <div className="mt-2 p-2.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] text-[var(--text-secondary)] space-y-1 break-all">
              <div>
                <span className="font-semibold">Address:</span>{" "}
                <span className="font-mono">{community.sourceAddress}</span>
              </div>
              {community.activeWeek !== undefined && (
                <div>
                  <span className="font-semibold">Weekly active:</span>{" "}
                  {formatCompactNumber(community.activeWeek)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
