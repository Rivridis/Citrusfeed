"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, ShieldAlert, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FeedPost } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences";

export function PostActionsControl({
  post,
  onPostUpdated,
  onPostDeleted,
}: {
  post: FeedPost;
  onPostUpdated?: (updated: FeedPost) => void;
  onPostDeleted?: (postId: number) => void;
}) {
  const queryClient = useQueryClient();
  const requestAdultConfirmation = usePreferencesStore(
    (s) => s.requestAdultConfirmation
  );

  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body ?? "");
  const [nsfw, setNsfw] = useState(post.nsfw);
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || saving) return;

    setSaving(true);
    setActionError(null);
    try {
      const res = await fetch("/api/lemmy/posts/manage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post.id,
          title: trimmedTitle,
          body: body.trim(),
          url: post.media.externalUrl,
          nsfw: post.community.nsfw ? true : nsfw,
          apId: post.apId,
          sourceHost: post.sourceHost,
        }),
      });
      const json = (await res.json()) as { post?: FeedPost; error?: string };
      if (!res.ok || !json.post) {
        throw new Error(json.error || "Could not update post.");
      }
      setEditing(false);
      onPostUpdated?.(json.post);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["feed"] }),
        queryClient.invalidateQueries({
          queryKey: ["profile"],
          refetchType: "inactive",
        }),
      ]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not update post."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setActionError(null);
    try {
      const res = await fetch("/api/lemmy/posts/manage", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post.id,
          apId: post.apId,
          sourceHost: post.sourceHost,
        }),
      });
      const json = (await res.json()) as { deleted?: boolean; error?: string };
      if (!res.ok || !json.deleted) {
        throw new Error(json.error || "Could not delete post.");
      }
      setConfirmDelete(false);
      onPostDeleted?.(post.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["feed"] }),
        queryClient.invalidateQueries({
          queryKey: ["profile"],
          refetchType: "inactive",
        }),
      ]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete post."
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setTitle(post.title);
          setBody(post.body ?? "");
          setNsfw(post.nsfw);
          setActionError(null);
          setEditing((v) => !v);
          setConfirmDelete(false);
        }}
        className="inline-flex items-center gap-1 h-8 px-3 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
      >
        <Pencil className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
        <span>Edit</span>
      </button>

      {confirmDelete ? (
        <span
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-rose-500/10 text-xs font-semibold text-rose-500"
          onClick={(e) => e.stopPropagation()}
        >
          <span>Delete?</span>
          <button
            type="button"
            disabled={deleting}
            onClick={handleDelete}
            className="font-bold underline cursor-pointer disabled:opacity-50"
          >
            {deleting ? "Deleting..." : "Yes"}
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => setConfirmDelete(false)}
            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
        </span>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setActionError(null);
            setConfirmDelete(true);
            setEditing(false);
          }}
          className="inline-flex items-center gap-1 h-8 px-3 rounded-full bg-[var(--bg-subtle)] hover:bg-rose-500/10 text-xs font-semibold text-[var(--text-secondary)] hover:text-rose-500 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete</span>
        </button>
      )}

      {actionError && (
        <p className="w-full text-xs font-medium text-rose-500 mt-1">
          {actionError}
        </p>
      )}

      {editing && (
        <form
          onSubmit={handleSaveEdit}
          onClick={(e) => e.stopPropagation()}
          className="w-full mt-2 p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 space-y-3"
        >
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
              Title
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={saving}
              className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
              Body (Markdown)
            </label>
            <textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={saving}
              placeholder="Write your post body..."
              className="w-full p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] resize-y"
            />
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <button
              type="button"
              disabled={post.community.nsfw || saving}
              onClick={() => {
                if (post.community.nsfw) return;
                if (!nsfw) {
                  requestAdultConfirmation(() => setNsfw(true));
                } else {
                  setNsfw(false);
                }
              }}
              className={cn(
                "inline-flex items-center gap-1 px-3 h-8 rounded-full text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60",
                nsfw
                  ? "bg-rose-500/15 border-rose-500/30 text-rose-500"
                  : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
              )}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>{nsfw ? "NSFW: On" : "NSFW: Off"}</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(false)}
                className="h-8 px-3 rounded-full text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !title.trim()}
                className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </>
  );
}
