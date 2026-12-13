"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock, MessageSquare } from "lucide-react";
import { useState } from "react";
import type {
  CommentNode,
  CommentSort,
  PostDetailData,
} from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { useVoteStore } from "@/stores/votes";
import { CommentComposer } from "./CommentComposer";
import { CommentItem } from "./CommentItem";

const COMMENT_SORTS: { value: CommentSort; label: string }[] = [
  { value: "Top", label: "Top" },
  { value: "Hot", label: "Best" },
  { value: "New", label: "New" },
  { value: "Old", label: "Old" },
];

function insertReplyInTree(
  nodes: CommentNode[],
  parentId: number,
  reply: CommentNode
): CommentNode[] {
  return nodes.map((node) => {
    if (node.id === parentId) {
      return {
        ...node,
        childCount: node.childCount + 1,
        children: [{ ...reply, depth: node.depth + 1 }, ...node.children],
      };
    }
    if (node.children.length > 0) {
      return {
        ...node,
        children: insertReplyInTree(node.children, parentId, reply),
      };
    }
    return node;
  });
}

function updateCommentInTree(
  nodes: CommentNode[],
  updated: CommentNode
): CommentNode[] {
  return nodes.map((node) => {
    if (node.id === updated.id) {
      return {
        ...updated,
        depth: node.depth,
        children: node.children,
      };
    }
    if (node.children.length > 0) {
      return {
        ...node,
        children: updateCommentInTree(node.children, updated),
      };
    }
    return node;
  });
}

const INITIAL_VISIBLE_ROOTS = 20;

export function CommentSection({
  postId,
  postApId,
  sourceHost,
  postLocked = false,
  postAuthorId,
  initialComments,
  commentsCount,
  initialHasSession,
}: {
  postId: number;
  postApId?: string;
  sourceHost?: string;
  postLocked?: boolean;
  postAuthorId: number;
  initialComments: CommentNode[];
  commentsCount: number;
  initialHasSession?: boolean;
}) {
  const queryClient = useQueryClient();
  const { user, initialized, openLogin } = useAuthStore();
  const reconcileFetchedComments = useVoteStore(
    (s) => s.reconcileFetchedComments
  );
  const [sort, setSort] = useState<CommentSort>("Top");
  const [extraCount, setExtraCount] = useState(0);
  const [visibleRoots, setVisibleRoots] = useState(INITIAL_VISIBLE_ROOTS);

  const queryKey = ["post-comments", postId, sort, user?.fullHandle ?? "anon"];
  const canUseInitialComments =
    sort === "Top" &&
    (initialHasSession === undefined ||
      !initialized ||
      Boolean(user) === initialHasSession);

  const { data: comments, isFetching } = useQuery<CommentNode[]>({
    queryKey,
    staleTime: 60 * 1000,
    initialData: canUseInitialComments ? initialComments : undefined,
    queryFn: async () => {
      const fetchStartedAt = Date.now();
      const authParam = user ? "&auth=1" : "";
      const res = await fetch(
        `/api/lemmy/post?id=${postId}&sort=${sort}${authParam}`
      );
      if (!res.ok) throw new Error("Failed to sort comments");
      const json = (await res.json()) as PostDetailData;
      reconcileFetchedComments(json.comments, fetchStartedAt);
      return json.comments;
    },
  });

  const handleCreateRootComment = async (content: string) => {
    const res = await fetch("/api/lemmy/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        postId,
        content,
        postApId,
        sourceHost,
      }),
    });
    const json = (await res.json()) as {
      comment?: CommentNode;
      error?: string;
    };
    if (!res.ok || !json.comment) {
      throw new Error(json.error || "Could not post comment.");
    }
    const created = { ...json.comment, depth: 0 };
    queryClient.setQueryData<CommentNode[]>(queryKey, (prev) => [
      created,
      ...(prev ?? []),
    ]);
    setExtraCount((c) => c + 1);
  };

  const handleReplyAdded = (parentId: number, reply: CommentNode) => {
    queryClient.setQueryData<CommentNode[]>(queryKey, (prev) =>
      insertReplyInTree(prev ?? [], parentId, reply)
    );
    setExtraCount((c) => c + 1);
  };

  const handleCommentUpdated = (updated: CommentNode) => {
    queryClient.setQueryData<CommentNode[]>(queryKey, (prev) =>
      updateCommentInTree(prev ?? [], updated)
    );
  };

  const list = comments ?? [];

  return (
    <section
      aria-label="Comments"
      className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-3.5 sm:p-5 mt-2 lg:mt-3"
    >
      {/* Top-level Comment Composer */}
      <div className="mb-4">
        {postLocked ? (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-4 py-3 text-xs font-medium text-[var(--text-secondary)]">
            <Lock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
            <span>Comments are locked on this post.</span>
          </div>
        ) : user ? (
          <CommentComposer
            placeholder="Add a comment..."
            submitLabel="Comment"
            onSubmit={handleCreateRootComment}
          />
        ) : (
          <button
            type="button"
            onClick={openLogin}
            className="w-full text-left rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] px-4 py-2.5 text-sm text-[var(--text-muted)] transition-colors cursor-pointer"
          >
            Join the conversation — sign in to comment
          </button>
        )}
      </div>

      {/* Header & Sort */}
      <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <MessageSquare className="h-4 w-4 text-[var(--text-secondary)]" />
          <span>{commentsCount + extraCount} Comments</span>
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
          No comments yet. Be the first to share a thought!
        </div>
      ) : (
        <div className="mt-2 divide-y divide-[var(--border-subtle)]/50">
          {list.slice(0, visibleRoots).map((comment) => (
            <div key={comment.id} className="py-1.5">
              <CommentItem
                comment={comment}
                postAuthorId={postAuthorId}
                postApId={postApId}
                sourceHost={sourceHost}
                postLocked={postLocked}
                onReplyAdded={handleReplyAdded}
                onCommentUpdated={handleCommentUpdated}
                depth={0}
              />
            </div>
          ))}
          {list.length > visibleRoots && (
            <div className="pt-3 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleRoots((v) => v + 40)}
                className="px-4 py-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                Show {Math.min(40, list.length - visibleRoots)} more comments (
                {list.length - visibleRoots} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
