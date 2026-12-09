"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import type { SubscribedCommunitySummary } from "@/lib/lemmy/auth-api";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";

export function SubscribeButton({
  community,
  className,
}: {
  community: {
    id: number;
    slug: string;
    handle: string;
    name: string;
    title: string;
    icon?: string;
    nsfw: boolean;
    lemmyName: string;
  };
  className?: string;
}) {
  const queryClient = useQueryClient();
  const { user, subscribedCommunities, upsertSubscription, openLogin } =
    useAuthStore();
  const [busy, setBusy] = useState(false);

  const isJoined = subscribedCommunities.some(
    (c) =>
      c.lemmyName.toLowerCase() === community.lemmyName.toLowerCase() ||
      c.slug === community.slug
  );

  const handleClick = async () => {
    if (!user) {
      openLogin();
      return;
    }

    const nextFollow = !isJoined;
    const optimisticItem: SubscribedCommunitySummary = {
      id: community.id,
      slug: community.slug,
      handle: community.handle,
      name: community.name,
      title: community.title,
      icon: community.icon,
      nsfw: community.nsfw,
      lemmyName: community.lemmyName,
    };

    setBusy(true);
    upsertSubscription(optimisticItem, nextFollow);

    try {
      const res = await fetch("/api/lemmy/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lemmyName: community.lemmyName,
          follow: nextFollow,
        }),
      });

      if (!res.ok) {
        upsertSubscription(optimisticItem, !nextFollow);
        return;
      }

      const data = (await res.json()) as {
        community?: SubscribedCommunitySummary;
      };
      if (data.community) {
        upsertSubscription(data.community, nextFollow);
      }
      await queryClient.invalidateQueries({ queryKey: ["feed"] });
    } catch {
      upsertSubscription(optimisticItem, !nextFollow);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={handleClick}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 h-8 px-4 rounded-full text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 shrink-0",
        isJoined
          ? "bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]"
          : "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white",
        className
      )}
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : isJoined ? (
        <Check className="h-3.5 w-3.5" />
      ) : (
        <Plus className="h-3.5 w-3.5" />
      )}
      <span>{isJoined ? "Joined" : "Join"}</span>
    </button>
  );
}
