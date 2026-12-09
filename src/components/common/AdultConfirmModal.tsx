"use client";

import { ShieldAlert, X } from "lucide-react";
import { useEffect } from "react";
import { usePreferencesStore } from "@/stores/preferences";

export const UNDER_18_REDIRECT_URL =
  "https://www.youtube.com/watch?v=020g-0hhCAU";

export function AdultConfirmModal({
  onUnder18,
}: {
  onUnder18?: (url: string) => void;
}) {
  const adultPromptOpen = usePreferencesStore((s) => s.adultPromptOpen);
  const setAdultModalMounted = usePreferencesStore(
    (s) => s.setAdultModalMounted
  );
  const confirmAdultAge = usePreferencesStore((s) => s.confirmAdultAge);
  const cancelAdultAge = usePreferencesStore((s) => s.cancelAdultAge);

  useEffect(() => {
    setAdultModalMounted(true);
    return () => setAdultModalMounted(false);
  }, [setAdultModalMounted]);

  useEffect(() => {
    if (!adultPromptOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelAdultAge();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [adultPromptOpen, cancelAdultAge]);

  if (!adultPromptOpen) return null;

  const handleUnder18 = () => {
    cancelAdultAge();
    if (onUnder18) {
      onUnder18(UNDER_18_REDIRECT_URL);
      return;
    }
    if (typeof window !== "undefined") {
      window.location.assign(UNDER_18_REDIRECT_URL);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={cancelAdultAge}
      role="dialog"
      aria-modal="true"
      aria-labelledby="adult-confirm-title"
    >
      <div
        className="relative w-full max-w-[400px] rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={cancelAdultAge}
          aria-label="Close age confirmation"
          className="absolute right-4 top-4 p-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="h-12 w-12 rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center mb-4">
            <ShieldAlert className="h-6 w-6" />
          </div>

          <h2
            id="adult-confirm-title"
            className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]"
          >
            Are you 18 or older?
          </h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            You must be at least 18 years old to enable NSFW or mature content.
          </p>

          <div className="mt-6 w-full grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleUnder18}
              className="h-10 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-sm font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              No
            </button>
            <button
              type="button"
              onClick={confirmAdultAge}
              className="h-10 px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-sm font-bold text-white transition-colors cursor-pointer"
            >
              Yes, I&apos;m 18+
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
