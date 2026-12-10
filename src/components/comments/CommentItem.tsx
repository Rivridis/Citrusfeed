"use client";

import {
  ChevronRight,
  MessageSquare,
  Minus,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { VoteControl } from "@/components/common/VoteControl";
import {
  extractHost,
  formatRelativeTime,
  stripDomain,
} from "@/lib/lemmy/normalizers";
import type { CommentNode } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { CommentComposer } from "./CommentComposer";

const THREAD_COLORS = [
  "bg-[var(--border-strong)]",
  "bg-sky-500/40",
  "bg-lime-600/40",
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
  postApId,
  sourceHost,
  postLocked = false,
  onReplyAdded,
  onCommentUpdated,
  depth = 0,
}: {
  comment: CommentNode;
  postAuthorId: number;
  postApId?: string;
  sourceHost?: string;
  postLocked?: boolean;
  onReplyAdded?: (parentId: number, reply: CommentNode) => void;
  onCommentUpdated?: (updated: CommentNode) => void;
  depth?: number;
}) {
  const { user, openLogin } = useAuthStore();
  const [collapsed, setCollapsed] = useState(false);
  const [expandDeep, setExpandDeep] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isOp = comment.author.id === postAuthorId && !comment.deleted;
  const authorActorHost = extractHost(comment.author.actorId);
  const authorFullHandle = authorActorHost
    ? `${stripDomain(comment.author.handle)}@${authorActorHost}`.toLowerCase()
    : undefined;
  const isOwnComment = Boolean(
    user &&
      !comment.removed &&
      !comment.deleted &&
      ((comment.sourceHost === user.instanceHost &&
        comment.author.id === user.id) ||
        (authorFullHandle &&
          user.fullHandle.toLowerCase() === authorFullHandle))
  );
  const totalChildren = countDescendants(comment);
  const lineColor = THREAD_COLORS[depth % THREAD_COLORS.length];

  const handleReplySubmit = async (content: string) => {
    const res = await fetch("/api/lemmy/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        postId: comment.postId,
        parentId: comment.id,
        content,
        postApId,
        parentApId: comment.apId,
        sourceHost: comment.sourceHost ?? sourceHost,
      }),
    });
    const json = (await res.json()) as {
      comment?: CommentNode;
      error?: string;
    };
    if (!res.ok || !json.comment) {
      throw new Error(json.error || "Could not post reply.");
    }
    onReplyAdded?.(comment.id, json.comment);
    setReplyOpen(false);
  };

  const handleEditSubmit = async (content: string) => {
    const res = await fetch("/api/lemmy/comments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commentId: comment.id,
        content,
        apId: comment.apId,
        sourceHost: comment.sourceHost ?? sourceHost,
      }),
    });
    const json = (await res.json()) as {
      comment?: CommentNode;
      error?: string;
    };
    if (!res.ok || !json.comment) {
      throw new Error(json.error || "Could not update comment.");
    }
    onCommentUpdated?.(json.comment);
    setEditing(false);
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setActionError(null);
    try {
      const res = await fetch("/api/lemmy/comments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commentId: comment.id,
          apId: comment.apId,
          sourceHost: comment.sourceHost ?? sourceHost,
        }),
      });
      const json = (await res.json()) as {
        comment?: CommentNode;
        error?: string;
      };
      if (!res.ok || !json.comment) {
        throw new Error(json.error || "Could not delete comment.");
      }
      onCommentUpdated?.(json.comment);
      setConfirmDelete(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete comment."
      );
    } finally {
      setDeleting(false);
    }
  };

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
          {editing ? (
            <div className="my-1.5">
              <CommentComposer
                initialValue={comment.content}
                placeholder="Edit your comment..."
                submitLabel="Save"
                autoFocus
                compact
                onCancel={() => setEditing(false)}
                onSubmit={handleEditSubmit}
              />
            </div>
          ) : (
            <div className="text-sm">
              <MarkdownContent content={comment.content} compact />
            </div>
          )}

          <div className="mt-1.5 flex items-center flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
            <VoteControl
              kind="comment"
              id={comment.id}
              initialScore={comment.score}
              initialVote={comment.myVote}
              apId={comment.apId}
              sourceHost={comment.sourceHost ?? sourceHost}
              variant="compact"
            />

            {!postLocked && !comment.removed && !comment.deleted && (
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    openLogin();
                    return;
                  }
                  setEditing(false);
                  setConfirmDelete(false);
                  setReplyOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] font-semibold transition-colors cursor-pointer"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Reply</span>
              </button>
            )}

            {isOwnComment && !editing && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setReplyOpen(false);
                    setConfirmDelete(false);
                    setEditing(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] font-semibold transition-colors cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                  <span>Edit</span>
                </button>

                {confirmDelete ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-rose-500 font-semibold">Delete?</span>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDelete}
                      className="px-2 py-0.5 rounded-full bg-rose-500 hover:bg-rose-600 text-white font-bold transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {deleting ? "..." : "Yes"}
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                      className="px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setReplyOpen(false);
                      setConfirmDelete(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-rose-500/10 hover:text-rose-500 font-semibold transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Delete</span>
                  </button>
                )}
              </>
            )}
          </div>

          {actionError && (
            <p className="mt-1 text-xs text-rose-500">{actionError}</p>
          )}

          {replyOpen && (
            <div className="mt-2.5">
              <CommentComposer
                placeholder={`Reply to ${comment.author.handle}...`}
                submitLabel="Reply"
                autoFocus
                compact
                onCancel={() => setReplyOpen(false)}
                onSubmit={handleReplySubmit}
              />
            </div>
          )}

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
                    postApId={postApId}
                    sourceHost={sourceHost}
                    postLocked={postLocked}
                    onReplyAdded={onReplyAdded}
                    onCommentUpdated={onCommentUpdated}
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
