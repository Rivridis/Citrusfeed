"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, MessageSquare } from "lucide-react";
import { useState } from "react";
import type {
  CommentNode,
  CommentSort,
  PostDetailData,
} from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { CommentItem } from "./CommentItem";

const COMMENT_SORTS: { value: CommentSort; label: string }[] = [
  { value: "Top", label: "Top" },
  { value: "Hot", label: "Best" },
  { value: "New", label: "New" },
  { value: "Old", label: "Old" },
];

export function CommentSection({
  postId,
  postAuthorId,
  initialComments,
  commentsCount,
}: {
  postId: number;
  postAuthorId: number;
  initialComments: CommentNode[];
  commentsCount: number;
}) {
  const [sort, setSort] = useState<CommentSort>("Top");

  const { data: comments, isFetching } = useQuery<CommentNode[]>({
    queryKey: ["post-comments", postId, sort],
    initialData: sort === "Top" ? initialComments : undefined,
    queryFn: async () => {
      const res = await fetch(`/api/lemmy/post?id=${postId}&sort=${sort}`);
      if (!res.ok) throw new Error("Failed to sort comments");
      const json = (await res.json()) as PostDetailData;
      return json.comments;
    },
  });

  const list = comments ?? [];

  return (
    <section
      aria-label="Comments"
      className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-3.5 sm:p-5 mt-2 lg:mt-3"
    >
      {/* Header & Sort */}
      <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <MessageSquare className="h-4 w-4 text-[var(--text-secondary)]" />
          <span>{commentsCount} Comments</span>
          {isFetching && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
          )}
        </div>

        <div className="flex items-center gap-1">
          <span className="text-xs text-[var(--text-muted)] mr-1">Sort by:</span>
          {COMMENT_SORTS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setSort(opt.value)}
              className={cn(
                "px-2.5 py-1 rounded-full text-xs font-semibold transition-colors",
                sort === opt.value
                  ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tree */}
      {list.length === 0 && !isFetching ? (
        <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
          No comments yet.
        </div>
      ) : (
        <div className="mt-2 divide-y divide-[var(--border-subtle)]/50">
          {list.map((comment) => (
            <div key={comment.id} className="py-1.5">
              <CommentItem
                comment={comment}
                postAuthorId={postAuthorId}
                depth={0}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
