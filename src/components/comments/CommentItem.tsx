"use client";

import { ArrowBigUp, ChevronRight, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import {
  formatCompactNumber,
  formatRelativeTime,
} from "@/lib/lemmy/normalizers";
import type { CommentNode } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";

const THREAD_COLORS = [
  "bg-[var(--border-strong)]",
  "bg-sky-500/40",
  "bg-orange-500/40",
  "bg-emerald-500/40",
  "bg-violet-500/40",
  "bg-amber-500/40",
];

function countDescendants(node: CommentNode): number {
  let total = node.children.length;
  for (const child of node.children) {
    total += countDescendants(child);
  }
  return total;
}

export function CommentItem({
  comment,
  postAuthorId,
  depth = 0,
}: {
  comment: CommentNode;
  postAuthorId: number;
  depth?: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandDeep, setExpandDeep] = useState(false);

  const isOp = comment.author.id === postAuthorId && !comment.deleted;
  const totalChildren = countDescendants(comment);
  const lineColor = THREAD_COLORS[depth % THREAD_COLORS.length];

  if (collapsed) {
    return (
      <div className="py-1.5">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-expanded={false}
          className="flex items-center gap-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1 px-2 -ml-1 rounded-md hover:bg-[var(--bg-subtle)] transition-colors w-full text-left"
        >
          <span className="h-4 w-4 rounded-full border border-[var(--border-strong)] flex items-center justify-center shrink-0">
            <Plus className="h-2.5 w-2.5" />
          </span>
          <span className="font-semibold text-[var(--text-primary)]">
            {comment.author.handle}
          </span>
          {isOp && (
            <span className="px-1 py-0.2 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[10px] font-bold">
              OP
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span>{formatRelativeTime(comment.publishedAt)}</span>
          {totalChildren > 0 && (
            <span className="text-[var(--text-muted)]">
              ({totalChildren} {totalChildren === 1 ? "reply" : "replies"})
            </span>
          )}
        </button>
      </div>
    );
  }

  const shouldCapDepth = depth >= 6 && !expandDeep && comment.children.length > 0;

  return (
    <div className="pt-2">
      {/* Author Header */}
      <div className="flex items-center flex-wrap gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-expanded={true}
          aria-label={`Collapse thread by ${comment.author.handle}`}
          className="h-4 w-4 rounded-full border border-[var(--border-strong)] hover:border-[var(--accent)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors shrink-0"
        >
          <Minus className="h-2.5 w-2.5" />
        </button>

        <span
          className={cn(
            "font-semibold",
            isOp ? "text-sky-600 dark:text-sky-400" : "text-[var(--text-primary)]"
          )}
        >
          {comment.author.handle}
        </span>

        {isOp && (
          <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[10px] font-bold">
            OP
          </span>
        )}
        {(comment.author.isModerator || comment.distinguished) && (
          <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
            MOD
          </span>
        )}
        {comment.author.isBot && (
          <span className="px-1.5 py-0.2 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)] text-[10px] font-bold">
            BOT
          </span>
        )}

        <span className="text-[var(--text-muted)]" aria-hidden="true">
          ·
        </span>
        <time
          dateTime={comment.publishedAt}
          suppressHydrationWarning
          className="text-[var(--text-secondary)]"
        >
          {formatRelativeTime(comment.publishedAt)}
        </time>
      </div>

      {/* Body + Children with clickable vertical guide line */}
      <div className="flex mt-1">
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse comment branch"
          title="Collapse thread"
          className="group/line w-4 shrink-0 flex justify-center cursor-pointer py-1"
        >
          <span
            className={cn(
              "w-[2px] h-full rounded-full transition-colors group-hover/line:bg-[var(--accent)]",
              lineColor
            )}
          />
        </button>

        <div className="flex-1 min-w-0 pl-1.5">
          <div className="text-sm">
            <MarkdownContent content={comment.content} compact />
          </div>

          <div className="mt-1.5 flex items-center gap-3 text-xs text-[var(--text-secondary)]">
            <span
              className="inline-flex items-center gap-1 font-semibold tabular-nums"
              title="Read-only score"
            >
              <ArrowBigUp className="h-4 w-4 text-[var(--text-muted)]" />
              {formatCompactNumber(comment.score)}
            </span>
          </div>

          {/* Child Comments */}
          {comment.children.length > 0 && (
            <div className="mt-1">
              {shouldCapDepth ? (
                <button
                  type="button"
                  onClick={() => setExpandDeep(true)}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  <span>
                    Continue this thread ({totalChildren}{" "}
                    {totalChildren === 1 ? "reply" : "replies"})
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                comment.children.map((child) => (
                  <CommentItem
                    key={child.id}
                    comment={child}
                    postAuthorId={postAuthorId}
                    depth={depth + 1}
                  />
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
