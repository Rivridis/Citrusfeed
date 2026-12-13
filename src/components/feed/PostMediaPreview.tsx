"use client";

import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  EyeOff,
  Globe,
  Play,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { useHydrated } from "@/hooks/useHydrated";
import { resolveInAppHref } from "@/lib/lemmy/normalizers";
import type { FeedPost } from "@/lib/lemmy/types";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences";

function truncatePreviewBody(body: string, maxChars = 600): string {
  if (body.length <= maxChars) return body;
  return `${body.slice(0, maxChars).trimEnd()}…`;
}

export function PostMediaPreview({
  post,
  expanded = false,
}: {
  post: FeedPost;
  expanded?: boolean;
}) {
  const hydrated = useHydrated();
  const storedBlurNsfw = usePreferencesStore((s) => s.blurNsfw);
  const requestAdultConfirmation = usePreferencesStore(
    (s) => s.requestAdultConfirmation
  );
  const blurNsfw = hydrated ? storedBlurNsfw : true;

  const [revealed, setRevealed] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [imgFallbackStage, setImgFallbackStage] = useState<0 | 1 | 2>(0);

  const shouldBlur = post.nsfw && blurNsfw && !revealed;
  const { media } = post;

  const wrapNsfw = (content: React.ReactNode) => {
    if (!shouldBlur) return content;
    return (
      <div className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)]">
        <div className="blur-2xl scale-105 pointer-events-none select-none opacity-80">
          {content}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            requestAdultConfirmation(() => setRevealed(true));
          }}
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45 text-white hover:bg-black/55 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/75 border border-white/20 text-xs font-bold tracking-wide">
            <EyeOff className="h-3.5 w-3.5 text-rose-400" />
            NSFW · Tap to reveal
          </span>
        </button>
      </div>
    );
  };

  // Text-only post
  if (media.kind === "text") {
    if (!post.body) return null;
    if (expanded) {
      return (
        <div className="mt-2">
          <MarkdownContent content={post.body} />
        </div>
      );
    }
    return wrapNsfw(
      <div className="mt-1.5 relative max-h-24 overflow-hidden text-sm text-[var(--text-secondary)]">
        <MarkdownContent content={truncatePreviewBody(post.body)} compact />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[var(--bg-surface)] to-transparent" />
      </div>
    );
  }

  // Single image or Gallery
  if (media.kind === "image" || media.kind === "gallery") {
    const fullSrc = media.images[galleryIndex] ?? media.images[0];
    if (!fullSrc) return null;

    // Prefer fast cached thumbnail in feed cards when index is 0; full image on expanded/lightbox/gallery slides
    const primarySrc =
      !expanded && galleryIndex === 0 && media.thumbnailUrl
        ? media.thumbnailUrl
        : fullSrc;
    const activeSrc =
      imgFallbackStage === 0
        ? primarySrc
        : imgFallbackStage === 1 && primarySrc !== fullSrc
          ? fullSrc
          : undefined;

    const imageEl =
      imgFallbackStage === 2 || !activeSrc ? (
        <a
          href={fullSrc}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="mt-2 flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] transition-colors"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)] truncate">
            Open image ({media.domain || "external"})
          </span>
          <ExternalLink className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
        </a>
      ) : (
        <div className="relative mt-2 overflow-hidden rounded-xl bg-black/5 dark:bg-black/40 border border-[var(--border-subtle)] flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={activeSrc}
            alt={post.title}
            loading="lazy"
            decoding="async"
            onError={() => {
              if (imgFallbackStage === 0 && primarySrc !== fullSrc) {
                setImgFallbackStage(1);
              } else {
                setImgFallbackStage(2);
              }
            }}
            onClick={(e) => {
              if (!shouldBlur) {
                e.preventDefault();
                e.stopPropagation();
                setLightboxOpen(true);
              }
            }}
            className={cn(
              "w-full object-contain cursor-zoom-in",
              expanded ? "max-h-[75vh]" : "max-h-[510px]"
            )}
          />

          {media.kind === "gallery" && media.images.length > 1 && (
            <>
              <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/70 text-white text-[11px] font-semibold">
                {galleryIndex + 1} / {media.images.length}
              </span>
              {galleryIndex > 0 && (
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setImgFallbackStage(0);
                    setGalleryIndex((i) => Math.max(0, i - 1));
                  }}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/65 text-white hover:bg-black/85"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              {galleryIndex < media.images.length - 1 && (
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setImgFallbackStage(0);
                    setGalleryIndex((i) =>
                      Math.min(media.images.length - 1, i + 1)
                    );
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/65 text-white hover:bg-black/85"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </>
          )}
        </div>
      );

    return (
      <>
        {wrapNsfw(imageEl)}
        {expanded && post.body && (
          <div className="mt-3">
            <MarkdownContent content={post.body} />
          </div>
        )}
        {lightboxOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(false);
            }}
          >
            <button
              type="button"
              aria-label="Close image viewer"
              onClick={() => setLightboxOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-6 w-6" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={fullSrc}
              alt={post.title}
              className="max-h-[90vh] max-w-[95vw] object-contain rounded-lg"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
      </>
    );
  }

  // Video / YouTube embed
  if (media.kind === "video") {
    const videoEl = media.videoEmbedUrl ? (
      <div className="mt-2 aspect-video w-full overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-black">
        <iframe
          src={media.videoEmbedUrl}
          title={post.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="w-full h-full"
        />
      </div>
    ) : media.externalUrl &&
      /\.(mp4|webm|mov)(\?.*)?$/i.test(media.externalUrl) ? (
      <div className="mt-2 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-black">
        <video
          src={media.externalUrl}
          poster={media.thumbnailUrl}
          controls
          playsInline
          preload="metadata"
          className="w-full max-h-[500px]"
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    ) : (
      <a
        href={media.externalUrl}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="mt-2 flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="h-10 w-10 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Play className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--text-primary)] truncate">
              {media.embedTitle || post.title}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              {media.domain}
            </div>
          </div>
        </div>
        <ExternalLink className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
      </a>
    );

    return (
      <>
        {wrapNsfw(videoEl)}
        {expanded && post.body && (
          <div className="mt-3">
            <MarkdownContent content={post.body} />
          </div>
        )}
      </>
    );
  }

  // External link preview (or in-app Lemmy link preview)
  const inAppLinkHref = resolveInAppHref(
    media.externalUrl,
    post.sourceHost ? [post.sourceHost] : undefined
  );
  const linkCardClassName =
    "mt-2 flex items-stretch justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-subtle)] overflow-hidden transition-colors group";
  const linkCardInner = (
    <>
      <div className="flex-1 min-w-0 p-3 flex flex-col justify-center gap-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          <span className="truncate">{media.domain || "External link"}</span>
        </div>
        {(media.embedTitle || media.embedDescription) && (
          <div className="text-xs text-[var(--text-secondary)] line-clamp-2">
            {media.embedDescription || media.embedTitle}
          </div>
        )}
      </div>
      {media.thumbnailUrl && !thumbFailed ? (
        <div className="w-28 sm:w-36 shrink-0 bg-black/5 dark:bg-black/30 relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={media.thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setThumbFailed(true)}
            className="w-full h-full min-h-[76px] max-h-28 object-cover"
          />
        </div>
      ) : (
        <div className="w-20 sm:w-24 shrink-0 bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-muted)]">
          <Globe className="h-5 w-5" />
        </div>
      )}
    </>
  );

  const linkCard = inAppLinkHref ? (
    <Link
      href={inAppLinkHref}
      prefetch={false}
      onClick={(e) => e.stopPropagation()}
      className={linkCardClassName}
    >
      {linkCardInner}
    </Link>
  ) : (
    <a
      href={media.externalUrl}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={linkCardClassName}
    >
      {linkCardInner}
    </a>
  );

  return (
    <>
      {wrapNsfw(linkCard)}
      {!expanded && post.body && (
        <div className="mt-2 text-xs text-[var(--text-secondary)] line-clamp-2">
          <MarkdownContent content={truncatePreviewBody(post.body, 320)} compact />
        </div>
      )}
      {expanded && post.body && (
        <div className="mt-3">
          <MarkdownContent content={post.body} />
        </div>
      )}
    </>
  );
}
