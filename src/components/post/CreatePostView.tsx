"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Eye,
  FileText,
  ImagePlus,
  Loader2,
  PenSquare,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CommunityAvatar } from "@/components/common/CommunityAvatar";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import type { CleanCommunity, FeedPost, SearchData } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";

interface CommunityOption {
  slug: string;
  handle: string;
  name: string;
  title: string;
  icon?: string;
  nsfw: boolean;
  lemmyName: string;
}

function toCommunityOption(c: CleanCommunity): CommunityOption {
  return {
    slug: c.slug,
    handle: c.handle,
    name: c.name,
    title: c.title,
    icon: c.icon,
    nsfw: c.nsfw,
    lemmyName: c.sourceAddress.replace(/^!/, ""),
  };
}

export function CreatePostView({
  initialCommunity,
}: {
  initialCommunity?: CleanCommunity;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, initialized, subscribedCommunities, openLogin, openSignup } =
    useAuthStore();
  const requestAdultConfirmation = usePreferencesStore(
    (s) => s.requestAdultConfirmation
  );

  const [selectedCommunity, setSelectedCommunity] =
    useState<CommunityOption | null>(() =>
      initialCommunity ? toCommunityOption(initialCommunity) : null
    );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [communitySearch, setCommunitySearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [postType, setPostType] = useState<"text" | "image">("text");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [previewMarkdown, setPreviewMarkdown] = useState(false);
  const [nsfw, setNsfw] = useState(Boolean(initialCommunity?.nsfw));

  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [pickerOpen]);

  useEffect(() => {
    const q = communitySearch.trim();
    const timer = setTimeout(() => {
      setDebouncedSearch(pickerOpen ? q : "");
    }, 220);
    return () => clearTimeout(timer);
  }, [communitySearch, pickerOpen]);

  const { data: searchedCommunities = [], isFetching: searchingCommunities } =
    useQuery<CommunityOption[]>({
      queryKey: ["community-picker-search", debouncedSearch, Boolean(user?.showNsfw)],
      enabled: pickerOpen && Boolean(debouncedSearch),
      staleTime: 30 * 1000,
      queryFn: async () => {
        const nsfwParam = user?.showNsfw ? "1" : "0";
        const res = await fetch(
          `/api/lemmy/search?q=${encodeURIComponent(
            debouncedSearch
          )}&mode=communities&nsfw=${nsfwParam}`
        );
        if (!res.ok) return [];
        const json = (await res.json()) as SearchData;
        return (json.communities ?? []).map(toCommunityOption);
      },
    });

  const myCommunityOptions = useMemo<CommunityOption[]>(
    () =>
      subscribedCommunities.map((c) => ({
        slug: c.slug,
        handle: c.handle,
        name: c.name,
        title: c.title,
        icon: c.icon,
        nsfw: c.nsfw,
        lemmyName: c.lemmyName,
      })),
    [subscribedCommunities]
  );

  const displayedOptions = useMemo(() => {
    const q = communitySearch.trim().toLowerCase();
    if (!q) return myCommunityOptions;
    const combined = new Map<string, CommunityOption>();
    for (const c of myCommunityOptions) {
      if (
        c.name.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.handle.toLowerCase().includes(q)
      ) {
        combined.set(c.lemmyName.toLowerCase(), c);
      }
    }
    for (const c of searchedCommunities) {
      const key = c.lemmyName.toLowerCase();
      if (!combined.has(key)) combined.set(key, c);
    }
    return Array.from(combined.values());
  }, [communitySearch, myCommunityOptions, searchedCommunities]);

  const handleSelectCommunity = (opt: CommunityOption) => {
    setSelectedCommunity(opt);
    if (opt.nsfw) {
      setNsfw(true);
    }
    setPickerOpen(false);
    setError(null);
  };

  const handleImageFile = async (file: File) => {
    setError(null);
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await fetch("/api/lemmy/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        throw new Error(json.error || "Could not upload image.");
      }
      setUploadedImageUrl(json.url);
      setUploadedFileName(file.name);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not upload image."
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleToggleNsfw = () => {
    if (selectedCommunity?.nsfw) return;
    if (!nsfw) {
      requestAdultConfirmation(() => setNsfw(true));
    } else {
      setNsfw(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || uploadingImage) return;

    if (!selectedCommunity) {
      setError("Please select a community to post in.");
      return;
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Please enter a post title.");
      return;
    }
    if (postType === "image" && !uploadedImageUrl) {
      setError("Please upload an image before submitting.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/lemmy/posts/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lemmyName: selectedCommunity.lemmyName,
          title: trimmedTitle,
          body: body.trim() || undefined,
          url: postType === "image" ? uploadedImageUrl ?? undefined : undefined,
          nsfw,
        }),
      });
      const json = (await res.json()) as { post?: FeedPost; error?: string };
      if (!res.ok || !json.post) {
        throw new Error(json.error || "Could not create post.");
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["feed"] }),
        queryClient.invalidateQueries({ queryKey: ["profile"] }),
      ]);
      router.push(`/post/${json.post.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create post.");
    } finally {
      setSubmitting(false);
    }
  };

  if (initialized && !user) {
    return (
      <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-6 sm:p-8 text-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mx-auto">
          <PenSquare className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-extrabold text-[var(--text-primary)]">
            Sign in to create a post
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-md mx-auto">
            Log in or create a free account to publish text discussions and
            images in any community.
          </p>
        </div>
        <div className="flex items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={openLogin}
            className="h-9 px-5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            Log In
          </button>
          <button
            type="button"
            onClick={openSignup}
            className="h-9 px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            Sign Up
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[var(--bg-surface)] lg:rounded-xl border-b lg:border border-[var(--border-subtle)] p-4 sm:p-6 space-y-5">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <h1 className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)]">
          Create post
        </h1>
        {user && (
          <span className="text-xs text-[var(--text-secondary)]">
            Posting as{" "}
            <strong className="text-[var(--text-primary)]">
              {user.handle}
            </strong>
          </span>
        )}
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Community Selector */}
        <div className="relative" ref={pickerRef}>
          <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            Community
          </label>
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            aria-expanded={pickerOpen}
            className="w-full sm:w-80 h-11 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2 text-sm text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {selectedCommunity ? (
              <span className="flex items-center gap-2.5 min-w-0">
                <CommunityAvatar
                  name={selectedCommunity.name}
                  icon={selectedCommunity.icon}
                  size="xs"
                />
                <span className="font-semibold truncate">
                  {selectedCommunity.handle}
                </span>
                {selectedCommunity.nsfw && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold uppercase">
                    NSFW
                  </span>
                )}
              </span>
            ) : (
              <span className="text-[var(--text-muted)]">
                Choose a community
              </span>
            )}
            <ChevronDown
              className={cn(
                "h-4 w-4 text-[var(--text-secondary)] shrink-0 transition-transform",
                pickerOpen && "rotate-180"
              )}
            />
          </button>

          {pickerOpen && (
            <div className="absolute left-0 mt-1.5 w-full sm:w-96 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl z-30 overflow-hidden">
              <div className="p-2.5 border-b border-[var(--border-subtle)]">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={communitySearch}
                    onChange={(e) => setCommunitySearch(e.target.value)}
                    placeholder="Search communities..."
                    autoFocus
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[var(--bg-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border-subtle)]/60">
                {searchingCommunities && displayedOptions.length === 0 ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                    <span>Searching communities…</span>
                  </div>
                ) : displayedOptions.length === 0 ? (
                  <div className="py-6 px-4 text-center text-xs text-[var(--text-muted)]">
                    {communitySearch.trim()
                      ? "No matching communities found."
                      : "Type a community name above to search."}
                  </div>
                ) : (
                  displayedOptions.map((opt) => (
                    <button
                      key={opt.lemmyName}
                      type="button"
                      onClick={() => handleSelectCommunity(opt)}
                      className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <CommunityAvatar
                        name={opt.name}
                        icon={opt.icon}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {opt.handle}
                          </span>
                          {opt.nsfw && (
                            <span className="px-1 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[9px] font-bold uppercase">
                              NSFW
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {opt.title}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Post Type Tabs */}
        <div className="grid grid-cols-2 p-1 rounded-full bg-[var(--bg-subtle)] text-xs font-bold max-w-xs">
          <button
            type="button"
            onClick={() => {
              setPostType("text");
              setError(null);
            }}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 py-2 rounded-full transition-all cursor-pointer",
              postType === "text"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Text</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPostType("image");
              setError(null);
            }}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 py-2 rounded-full transition-all cursor-pointer",
              postType === "image"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Image</span>
          </button>
        </div>

        {/* Title */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="create-post-title"
              className="block text-xs font-semibold text-[var(--text-secondary)]"
            >
              Title
            </label>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {title.length}/200
            </span>
          </div>
          <input
            id="create-post-title"
            type="text"
            maxLength={200}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="An interesting title..."
            className="w-full h-11 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        {/* Image Uploader */}
        {postType === "image" && (
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">
              Upload Image
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              aria-label="Choose image file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageFile(file);
                e.target.value = "";
              }}
            />

            {uploadedImageUrl ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 overflow-hidden">
                <div className="relative bg-black/5 dark:bg-black/40 flex items-center justify-center p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={uploadedImageUrl}
                    alt={title || "Uploaded preview"}
                    className="max-h-80 w-auto object-contain rounded-lg"
                  />
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] text-xs">
                  <span className="text-[var(--text-secondary)] truncate">
                    {uploadedFileName || "Image uploaded"}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingImage}
                      className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedImageUrl(null);
                        setUploadedFileName(null);
                      }}
                      aria-label="Remove uploaded image"
                      className="inline-flex items-center gap-1 font-semibold text-rose-500 hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImageFile(file);
                }}
                className={cn(
                  "rounded-xl border-2 border-dashed p-8 text-center transition-colors",
                  dragActive
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]/40"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40"
                )}
              >
                {uploadingImage ? (
                  <div className="flex flex-col items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
                    <span>Uploading image…</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2.5">
                    <div className="h-10 w-10 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
                      <Upload className="h-5 w-5" />
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Drag and drop an image here, or{" "}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="font-bold text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        choose a file
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      JPG, PNG, WebP, or GIF up to 10 MB
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Markdown Body / Optional Caption */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="create-post-body"
              className="block text-xs font-semibold text-[var(--text-secondary)]"
            >
              {postType === "image" ? "Caption / Body (optional)" : "Body (Markdown)"}
            </label>
            <div className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setPreviewMarkdown(false)}
                className={cn(
                  "px-2.5 py-1 rounded-full transition-colors cursor-pointer",
                  !previewMarkdown
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)]"
                )}
              >
                Write
              </button>
              <button
                type="button"
                onClick={() => setPreviewMarkdown(true)}
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition-colors cursor-pointer",
                  previewMarkdown
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)]"
                )}
              >
                <Eye className="h-3 w-3" />
                <span>Preview</span>
              </button>
            </div>
          </div>

          {previewMarkdown ? (
            <div className="min-h-[160px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 p-3.5 text-sm">
              {body.trim() ? (
                <MarkdownContent content={body} />
              ) : (
                <span className="text-xs text-[var(--text-muted)]">
                  Nothing to preview yet.
                </span>
              )}
            </div>
          ) : (
            <textarea
              id="create-post-body"
              rows={postType === "image" ? 3 : 7}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                postType === "image"
                  ? "Add an optional caption or context (Markdown supported)..."
                  : "Write your post (Markdown supported)..."
              }
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 focus:bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] resize-y"
            />
          )}
        </div>

        {/* NSFW & Submit Row */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={handleToggleNsfw}
            disabled={Boolean(selectedCommunity?.nsfw)}
            aria-pressed={nsfw}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-bold border transition-colors cursor-pointer disabled:opacity-70",
              nsfw
                ? "bg-rose-500/15 border-rose-500/30 text-rose-500"
                : "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            )}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{nsfw ? "NSFW: On" : "Mark as NSFW"}</span>
          </button>

          <button
            type="submit"
            disabled={submitting || uploadingImage}
            className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? "Posting…" : "Post"}</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs font-medium text-rose-500"
          >
            {error}
          </div>
        )}
      </form>
    </div>
  );
}
