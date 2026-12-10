"use client";

import { useState } from "react";

export function CommentComposer({
  initialValue = "",
  placeholder = "Add a comment...",
  submitLabel = "Comment",
  autoFocus = false,
  compact = false,
  onCancel,
  onSubmit,
}: {
  initialValue?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  compact?: boolean;
  onCancel?: () => void;
  onSubmit: (content: string) => Promise<void>;
}) {
  const [content, setContent] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(trimmed);
      if (!onCancel) {
        setContent("");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not submit comment."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            void handleSubmit();
          }
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        rows={compact ? 3 : 3}
        disabled={submitting}
        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 focus:bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] resize-y transition-colors disabled:opacity-60"
      />
      {error && (
        <p className="text-xs font-medium text-rose-500">{error}</p>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--text-muted)]">
          Markdown supported · Ctrl+Enter to submit
        </span>
        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="h-8 px-3 rounded-full text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting || !content.trim()}
            className="h-8 px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "Posting..." : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
