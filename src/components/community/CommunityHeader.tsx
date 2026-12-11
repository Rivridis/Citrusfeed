"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import type { CleanCommunity, FeedPage } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { PostFeed } from "@/components/feed/PostFeed";
import { CommunityInfoPanel } from "./CommunityInfoPanel";
import { SubscribeButton } from "./SubscribeButton";

export function CommunityView({
  community,
  initialPage,
  initialIncludeNsfw = false,
  initialHasSession = false,
}: {
  community: CleanCommunity;
  initialPage?: FeedPage;
  initialIncludeNsfw?: boolean;
  initialHasSession?: boolean;
}) {
  const [mobileTab, setMobileTab] = useState<"posts" | "about">("posts");

  return (
    <div>
      {/* Community Header */}
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] overflow-hidden lg:mb-3">
        {/* Banner */}
        <div className="h-24 sm:h-32 bg-gradient-to-r from-[var(--accent)]/85 via-lime-600/70 to-yellow-500/65 relative">
          {community.banner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={community.banner}
              alt=""
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="px-4 pb-3">
          <div className="flex items-end gap-3 -mt-6 sm:-mt-8 relative z-10">
            <CommunityAvatar
              name={community.name}
              icon={community.icon}
              size="lg"
              className="ring-4 ring-[var(--bg-surface)]"
            />
            <div className="pt-7 sm:pt-9 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] truncate">
                  {community.title}
                </h1>
                {community.nsfw && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold uppercase">
                    NSFW
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                {community.handle} · {formatCompactNumber(community.subscribers)}{" "}
                members
              </p>
            </div>
            <div className="pt-7 sm:pt-9 shrink-0 flex items-center gap-2">
              <Link
                href={`/submit?community=${encodeURIComponent(community.slug)}`}
                prefetch={false}
                className="inline-flex items-center gap-1 h-8 px-3 sm:px-3.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-bold text-[var(--text-primary)] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Post</span>
              </Link>
              <SubscribeButton
                community={{
                  ...community,
                  lemmyName: community.sourceAddress.replace(/^!/, ""),
                }}
              />
            </div>
          </div>

          {/* Mobile/Tablet Posts vs About Tabs (hidden on xl where RightSidebar shows About) */}
          <div className="xl:hidden mt-3 flex gap-2 border-t border-[var(--border-subtle)] pt-2.5">
            <button
              type="button"
              onClick={() => setMobileTab("posts")}
              className={cn(
                "px-4 py-1.5 rounded-full text-xs font-semibold transition-colors",
                mobileTab === "posts"
                  ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              )}
            >
              Posts
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("about")}
              className={cn(
                "px-4 py-1.5 rounded-full text-xs font-semibold transition-colors",
                mobileTab === "about"
                  ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              )}
            >
              About &amp; Rules
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className={cn(mobileTab === "about" ? "block xl:hidden px-3 lg:px-0 mt-3" : "hidden")}>
        <CommunityInfoPanel community={community} />
      </div>

      <div className={cn(mobileTab === "posts" ? "block" : "hidden xl:block")}>
        <PostFeed
          source={{ mode: "community", communitySlug: community.slug }}
          initialPage={initialPage}
          hideCommunity
          initialIncludeNsfw={initialIncludeNsfw}
          initialHasSession={initialHasSession}
        />
      </div>
    </div>
  );
}
