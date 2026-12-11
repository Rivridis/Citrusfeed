"use client";

import Link from "next/link";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { resolveInAppHref } from "@/lib/lemmy/normalizers";
import { cn } from "@/lib/utils";

interface SpoilerSegment {
  type: "markdown" | "spoiler";
  title?: string;
  body: string;
}

const SPOILER_RE = /^:::\s*spoiler(?:\s+([^\r\n]*))?\r?\n([\s\S]*?)^:::\s*$/gm;

function splitLemmySpoilers(raw: string): SpoilerSegment[] {
  const segments: SpoilerSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(SPOILER_RE);

  while ((match = re.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const before = raw.slice(lastIndex, match.index).trim();
      if (before) segments.push({ type: "markdown", body: before });
    }
    segments.push({
      type: "spoiler",
      title: match[1]?.trim() || "Spoiler",
      body: match[2].trim(),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < raw.length) {
    const rest = raw.slice(lastIndex).trim();
    if (rest) segments.push({ type: "markdown", body: rest });
  }

  return segments.length > 0 ? segments : [{ type: "markdown", body: raw }];
}

function MarkdownBlock({
  content,
  compact,
}: {
  content: string;
  compact: boolean;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize]}
      components={{
        a: ({ href, children }) => {
          const inAppHref = resolveInAppHref(href);
          if (inAppHref) {
            return (
              <Link
                href={inAppHref}
                prefetch={false}
                className="text-[var(--accent)] hover:underline break-all"
                onClick={(e) => e.stopPropagation()}
              >
                {children}
              </Link>
            );
          }
          return (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-[var(--accent)] hover:underline break-all"
              onClick={(e) => e.stopPropagation()}
            >
              {children}
            </a>
          );
        },
        p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
        ul: ({ children }) => (
          <ul className="list-disc pl-5 mb-2.5 space-y-1">{children}</ul>
        ),
        ol: ({ children }) => (
          <ol className="list-decimal pl-5 mb-2.5 space-y-1">{children}</ol>
        ),
        blockquote: ({ children }) => (
          <blockquote className="border-l-2 border-[var(--border-strong)] pl-3 my-2 text-[var(--text-secondary)] italic">
            {children}
          </blockquote>
        ),
        table: ({ children }) => (
          <div className="my-2.5 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              {children}
            </table>
          </div>
        ),
        thead: ({ children }) => (
          <thead className="bg-[var(--bg-subtle)] font-semibold">
            {children}
          </thead>
        ),
        th: ({ children }) => (
          <th className="px-3 py-1.5 border-b border-[var(--border-subtle)]">
            {children}
          </th>
        ),
        td: ({ children }) => (
          <td className="px-3 py-1.5 border-b border-[var(--border-subtle)]/60">
            {children}
          </td>
        ),
        code: ({ className: codeClass, children }) => {
          const isBlock = Boolean(codeClass);
          if (isBlock) {
            return (
              <code className="block bg-[var(--bg-subtle)] p-3 rounded-lg text-xs font-mono overflow-x-auto my-2">
                {children}
              </code>
            );
          }
          return (
            <code className="bg-[var(--bg-subtle)] px-1.5 py-0.5 rounded text-[0.85em] font-mono">
              {children}
            </code>
          );
        },
        pre: ({ children }) => (
          <pre className="my-2 overflow-x-auto">{children}</pre>
        ),
        img: ({ src, alt }) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={alt ?? "Embedded image"}
            loading="lazy"
            decoding="async"
            className={cn(
              "rounded-xl w-auto my-2 border border-[var(--border-subtle)]",
              compact ? "max-h-48" : "max-h-[420px]"
            )}
          />
        ),
        h1: ({ children }) => (
          <h3 className="font-bold text-base mt-3 mb-1.5">{children}</h3>
        ),
        h2: ({ children }) => (
          <h4 className="font-bold text-[15px] mt-3 mb-1">{children}</h4>
        ),
        h3: ({ children }) => (
          <h5 className="font-semibold text-sm mt-2.5 mb-1">{children}</h5>
        ),
        hr: () => <hr className="my-3 border-[var(--border-subtle)]" />,
      }}
    >
      {content}
    </ReactMarkdown>
  );
}

export function MarkdownContent({
  content,
  className,
  compact = false,
}: {
  content: string;
  className?: string;
  compact?: boolean;
}) {
  const segments = splitLemmySpoilers(content);

  return (
    <div
      className={cn(
        "prose-citrus text-[var(--text-primary)] break-words leading-relaxed",
        compact ? "text-sm" : "text-[15px]",
        className
      )}
    >
      {segments.map((seg, i) =>
        seg.type === "spoiler" ? (
          <details
            key={i}
            className="my-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3 py-2"
            onClick={(e) => e.stopPropagation()}
          >
            <summary className="cursor-pointer text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
              {seg.title}
            </summary>
            <div className="mt-2 pt-2 border-t border-[var(--border-subtle)]">
              <MarkdownBlock content={seg.body} compact={compact} />
            </div>
          </details>
        ) : (
          <MarkdownBlock key={i} content={seg.body} compact={compact} />
        )
      )}
    </div>
  );
}
