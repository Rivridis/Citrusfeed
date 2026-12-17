"use client";

import { QueryClientContext } from "@tanstack/react-query";
import { ArrowBigDown, ArrowBigUp } from "lucide-react";
import { useContext, useState } from "react";
import { formatCompactNumber } from "@/lib/lemmy/normalizers";
import { syncVoteInQueryCaches } from "@/lib/lemmy/query-cache";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { useVoteStore } from "@/stores/votes";

export function VoteControl({
  kind,
  id,
  initialScore,
  initialVote = 0,
  apId,
  sourceHost,
  variant = "pill",
}: {
  kind: "post" | "comment";
  id: number;
  initialScore: number;
  initialVote?: 1 | -1 | 0;
  apId?: string;
  sourceHost?: string;
  variant?: "pill" | "compact";
}) {
  const queryClient = useContext(QueryClientContext);
  const user = useAuthStore((s) => s.user);
  const openLogin = useAuthStore((s) => s.openLogin);
  const recordedVote = useVoteStore(
    (s) =>
      s.votes[`${kind}:${id}`] ??
      (apId ? s.votes[`${kind}:ap:${apId}`] : undefined)
  );
  const recordVote = useVoteStore((s) => s.recordVote);

  const [optimisticVote, setOptimisticVote] = useState<{
    score: number;
    myVote: -1 | 0 | 1;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const activeRecorded = user ? recordedVote : undefined;
  const score =
    optimisticVote?.score ?? activeRecorded?.score ?? initialScore;
  const myVote: -1 | 0 | 1 = user
    ? optimisticVote?.myVote ?? activeRecorded?.myVote ?? initialVote
    : 0;

  const submitVote = async (
    e: React.MouseEvent,
    target: -1 | 1
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (!user) {
      openLogin();
      return;
    }
    if (pending) return;

    const prevScore = score;
    const prevVote = myVote;
    const nextVote: -1 | 0 | 1 = prevVote === target ? 0 : target;
    const nextScore = prevScore + (nextVote - prevVote);

    setErrorMsg(null);
    setOptimisticVote({ score: nextScore, myVote: nextVote });
    setPending(true);

    try {
      const res = await fetch("/api/lemmy/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          id,
          score: nextVote,
          apId,
          sourceHost,
        }),
      });
      const json = (await res.json()) as {
        score?: number;
        myVote?: -1 | 0 | 1;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Could not save vote");
      }
      const finalScore = typeof json.score === "number" ? json.score : nextScore;
      const finalVote =
        json.myVote === 1 || json.myVote === -1 || json.myVote === 0
          ? json.myVote
          : nextVote;

      recordVote({
        kind,
        id,
        apId,
        score: finalScore,
        myVote: finalVote,
      });
      if (queryClient) {
        syncVoteInQueryCaches(queryClient, {
          kind,
          id,
          apId,
          score: finalScore,
          myVote: finalVote,
        });
      }
      setOptimisticVote(null);
    } catch (err) {
      setOptimisticVote(null);
      const msg = err instanceof Error ? err.message : "Vote failed";
      setErrorMsg(msg);
      window.setTimeout(() => setErrorMsg(null), 3500);
    } finally {
      setPending(false);
    }
  };

  if (variant === "compact") {
    return (
      <span className="inline-flex items-center gap-0.5">
        <button
          type="button"
          onClick={(e) => submitVote(e, 1)}
          disabled={pending}
          aria-label="Upvote"
          aria-pressed={myVote === 1}
          className={cn(
            "p-1 rounded-md transition-colors cursor-pointer disabled:opacity-60",
            myVote === 1
              ? "text-[var(--accent)] bg-[var(--accent-soft)]"
              : "text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-subtle)]"
          )}
        >
          <ArrowBigUp className={cn("h-4 w-4", myVote === 1 && "fill-current")} />
        </button>
        <span
          className={cn(
            "text-xs font-semibold tabular-nums px-0.5",
            myVote === 1
              ? "text-[var(--accent)]"
              : myVote === -1
                ? "text-indigo-500"
                : "text-[var(--text-secondary)]"
          )}
        >
          {formatCompactNumber(score)}
        </span>
        <button
          type="button"
          onClick={(e) => submitVote(e, -1)}
          disabled={pending}
          aria-label="Downvote"
          aria-pressed={myVote === -1}
          className={cn(
            "p-1 rounded-md transition-colors cursor-pointer disabled:opacity-60",
            myVote === -1
              ? "text-indigo-500 bg-indigo-500/15"
              : "text-[var(--text-muted)] hover:text-indigo-500 hover:bg-[var(--bg-subtle)]"
          )}
        >
          <ArrowBigDown
            className={cn("h-4 w-4", myVote === -1 && "fill-current")}
          />
        </button>
        {errorMsg && (
          <span className="ml-1 text-[11px] text-rose-500">{errorMsg}</span>
        )}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2">
      <div
        className={cn(
          "inline-flex items-center rounded-full h-8 relative transition-colors",
          myVote === 1
            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
            : myVote === -1
              ? "bg-indigo-500/15 text-indigo-500"
              : "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
        )}
      >
        <button
          type="button"
          onClick={(e) => submitVote(e, 1)}
          disabled={pending}
          aria-label="Upvote"
          aria-pressed={myVote === 1}
          className={cn(
            "h-full px-2 rounded-l-full transition-colors cursor-pointer disabled:opacity-60",
            myVote === 1
              ? "text-[var(--accent)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)]"
          )}
        >
          <ArrowBigUp
            className={cn("h-4 w-4", myVote === 1 && "fill-current")}
          />
        </button>
        <span className="text-xs font-bold px-0.5 tabular-nums">
          {formatCompactNumber(score)}
        </span>
        <button
          type="button"
          onClick={(e) => submitVote(e, -1)}
          disabled={pending}
          aria-label="Downvote"
          aria-pressed={myVote === -1}
          className={cn(
            "h-full px-2 rounded-r-full transition-colors cursor-pointer disabled:opacity-60",
            myVote === -1
              ? "text-indigo-500"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-indigo-500"
          )}
        >
          <ArrowBigDown
            className={cn("h-4 w-4", myVote === -1 && "fill-current")}
          />
        </button>
      </div>
      {errorMsg && (
        <span className="text-[11px] text-rose-500 font-medium">{errorMsg}</span>
      )}
    </span>
  );
}
