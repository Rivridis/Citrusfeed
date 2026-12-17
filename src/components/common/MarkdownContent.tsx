"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Fragment, memo, useMemo } from "react";
import { useHydrated } from "@/hooks/useHydrated";
import { resolveInAppHref } from "@/lib/lemmy/normalizers";
import { cn } from "@/lib/utils";

interface SpoilerSegment {
  type: "markdown" | "spoiler";
  title?: string;
  body: string;
}

const SPOILER_RE = /^:::\s*spoiler(?:\s+([^\r\n]*))?\r?\n([\s\S]*?)^:::\s*$/gm;
const MAX_BLOCK_DEPTH = 6;
const MAX_INLINE_DEPTH = 6;

function splitLemmySpoilers(raw: string): SpoilerSegment[] {
  if (!raw.includes(":::")) {
    return [{ type: "markdown", body: raw }];
  }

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

function sanitizeHref(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (trimmed.startsWith("#")) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:"
    ) {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeImageSrc(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

function renderLinkNode(
  href: string,
  children: ReactNode,
  key: string | number
): ReactNode {
  const safeHref = sanitizeHref(href);
  if (!safeHref) {
    return <Fragment key={key}>{children}</Fragment>;
  }

  const inAppHref = resolveInAppHref(safeHref);
  if (inAppHref) {
    return (
      <Link
        key={key}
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
      key={key}
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="text-[var(--accent)] hover:underline break-all"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  );
}

function findClosingDelimiter(
  text: string,
  start: number,
  delim: string
): number {
  let idx = start;
  while (idx < text.length) {
    const found = text.indexOf(delim, idx);
    if (found === -1) return -1;
    if (found > 0 && text[found - 1] === "\\") {
      idx = found + delim.length;
      continue;
    }
    // Avoid matching `_` in the middle of an identifier like `foo_bar_baz`
    if (delim === "_") {
      const nextChar = text[found + 1];
      if (nextChar && /[A-Za-z0-9]/.test(nextChar)) {
        idx = found + 1;
        continue;
      }
    }
    return found;
  }
  return -1;
}

function findMatchingParen(text: string, openParenIdx: number): number {
  let depth = 0;
  for (let i = openParenIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return i;
    } else if (ch === "\n") {
      return -1;
    }
  }
  return -1;
}

function trimAutolinkTrailingPunctuation(rawUrl: string): {
  url: string;
  trailing: string;
} {
  let url = rawUrl;
  let trailing = "";
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (last === "." || last === "," || last === ";" || last === ":" || last === "!" || last === "?") {
      trailing = last + trailing;
      url = url.slice(0, -1);
    } else if (last === ")") {
      const opens = (url.match(/\(/g) ?? []).length;
      const closes = (url.match(/\)/g) ?? []).length;
      if (closes > opens) {
        trailing = last + trailing;
        url = url.slice(0, -1);
      } else {
        break;
      }
    } else {
      break;
    }
  }
  return { url, trailing };
}

function renderInline(
  text: string,
  compact: boolean,
  depth = 0,
  insideLink = false
): ReactNode[] {
  if (!text) return [];
  if (depth >= MAX_INLINE_DEPTH) return [text];

  // Fast path when there are no markdown inline syntax characters or URLs
  if (!/[\\`*_~!\[\]<h]/.test(text)) {
    return [text];
  }

  const nodes: ReactNode[] = [];
  let buffer = "";
  let i = 0;
  let keyCounter = 0;

  const flushBuffer = () => {
    if (buffer) {
      nodes.push(buffer);
      buffer = "";
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Escaped character
    if (ch === "\\" && i + 1 < text.length) {
      const next = text[i + 1];
      if (/[\\`*_{}[\]()#+\-.!~>|]/.test(next)) {
        buffer += next;
        i += 2;
        continue;
      }
    }

    // Inline code (`...` or ``...``)
    if (ch === "`") {
      let tickLen = 1;
      while (text[i + tickLen] === "`") tickLen++;
      const delim = "`".repeat(tickLen);
      const closeIdx = text.indexOf(delim, i + tickLen);
      if (closeIdx !== -1) {
        flushBuffer();
        const codeText = text.slice(i + tickLen, closeIdx);
        nodes.push(
          <code
            key={`c-${keyCounter++}`}
            className="bg-[var(--bg-subtle)] px-1.5 py-0.5 rounded text-[0.85em] font-mono"
          >
            {codeText}
          </code>
        );
        i = closeIdx + tickLen;
        continue;
      }
    }

    // Image: ![alt](url)
    if (ch === "!" && text[i + 1] === "[") {
      const closeBracket = text.indexOf("]", i + 2);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const closeParen = findMatchingParen(text, closeBracket + 1);
        if (closeParen !== -1) {
          const alt = text.slice(i + 2, closeBracket);
          const rawUrl = text
            .slice(closeBracket + 2, closeParen)
            .trim()
            .split(/\s+/)[0];
          const safeSrc = sanitizeImageSrc(rawUrl);
          if (safeSrc) {
            flushBuffer();
            nodes.push(
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`img-${keyCounter++}`}
                src={safeSrc}
                alt={alt || "Embedded image"}
                loading="lazy"
                decoding="async"
                className={cn(
                  "rounded-xl w-auto my-2 border border-[var(--border-subtle)]",
                  compact ? "max-h-48" : "max-h-[420px]"
                )}
              />
            );
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Link: [label](url)
    if (ch === "[" && !insideLink) {
      const closeBracket = text.indexOf("]", i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const closeParen = findMatchingParen(text, closeBracket + 1);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const rawUrl = text
            .slice(closeBracket + 2, closeParen)
            .trim()
            .split(/\s+/)[0]
            ?.replace(/^<(.*)>$/, "$1");
          if (rawUrl) {
            flushBuffer();
            nodes.push(
              renderLinkNode(
                rawUrl,
                renderInline(label, compact, depth + 1, true),
                `a-${keyCounter++}`
              )
            );
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Autolink: <https://...>
    if (ch === "<" && !insideLink) {
      const closeAngle = text.indexOf(">", i + 1);
      if (closeAngle !== -1) {
        const inner = text.slice(i + 1, closeAngle);
        if (/^https?:\/\/\S+$/i.test(inner)) {
          flushBuffer();
          nodes.push(renderLinkNode(inner, inner, `al-${keyCounter++}`));
          i = closeAngle + 1;
          continue;
        }
      }
    }

    // Bare autolink: https://... or http://...
    if (
      !insideLink &&
      (ch === "h" || ch === "H") &&
      (i === 0 || /[\s(>[\]"']/.test(text[i - 1])) &&
      (text.startsWith("https://", i) ||
        text.startsWith("http://", i) ||
        /^https?:\/\//i.test(text.slice(i, i + 8)))
    ) {
      const match = text.slice(i).match(/^https?:\/\/[^\s<]+/i);
      if (match) {
        const { url, trailing } = trimAutolinkTrailingPunctuation(match[0]);
        if (url.length > 8) {
          flushBuffer();
          nodes.push(renderLinkNode(url, url, `bu-${keyCounter++}`));
          if (trailing) buffer += trailing;
          i += match[0].length;
          continue;
        }
      }
    }

    // Strikethrough: ~~...~~
    if (ch === "~" && text[i + 1] === "~") {
      const closeIdx = findClosingDelimiter(text, i + 2, "~~");
      if (closeIdx > i + 2) {
        flushBuffer();
        nodes.push(
          <del key={`del-${keyCounter++}`}>
            {renderInline(
              text.slice(i + 2, closeIdx),
              compact,
              depth + 1,
              insideLink
            )}
          </del>
        );
        i = closeIdx + 2;
        continue;
      }
    }

    // Bold + Italic (*** or ___)
    if (
      (ch === "*" || ch === "_") &&
      text[i + 1] === ch &&
      text[i + 2] === ch
    ) {
      const delim = ch.repeat(3);
      const closeIdx = findClosingDelimiter(text, i + 3, delim);
      if (closeIdx > i + 3) {
        flushBuffer();
        nodes.push(
          <strong key={`bi-${keyCounter++}`}>
            <em>
              {renderInline(
                text.slice(i + 3, closeIdx),
                compact,
                depth + 1,
                insideLink
              )}
            </em>
          </strong>
        );
        i = closeIdx + 3;
        continue;
      }
    }

    // Bold (** or __)
    if ((ch === "*" || ch === "_") && text[i + 1] === ch) {
      const delim = ch.repeat(2);
      const closeIdx = findClosingDelimiter(text, i + 2, delim);
      if (closeIdx > i + 2) {
        flushBuffer();
        nodes.push(
          <strong key={`b-${keyCounter++}`}>
            {renderInline(
              text.slice(i + 2, closeIdx),
              compact,
              depth + 1,
              insideLink
            )}
          </strong>
        );
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic (* or _)
    if (ch === "*" || ch === "_") {
      const prevChar = i > 0 ? text[i - 1] : "";
      const nextChar = text[i + 1] ?? "";
      const validOpening =
        nextChar &&
        !/\s/.test(nextChar) &&
        (ch === "*" || !/[A-Za-z0-9]/.test(prevChar));
      if (validOpening) {
        const closeIdx = findClosingDelimiter(text, i + 1, ch);
        if (closeIdx > i + 1 && !/\s/.test(text[closeIdx - 1])) {
          flushBuffer();
          nodes.push(
            <em key={`em-${keyCounter++}`}>
              {renderInline(
                text.slice(i + 1, closeIdx),
                compact,
                depth + 1,
                insideLink
              )}
            </em>
          );
          i = closeIdx + 1;
          continue;
        }
      }
    }

    buffer += ch;
    i++;
  }

  flushBuffer();
  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?:\s*:?-{2,}:?\s*\|?)?$/.test(trimmed);
}

function isBlockStart(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^(```|~~~)/.test(trimmed)) return true;
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed)) return true;
  if (/^>\s?/.test(trimmed)) return true;
  if (/^[-*+]\s+/.test(trimmed)) return true;
  if (/^\d+\.\s+/.test(trimmed)) return true;
  return false;
}

function renderBlocks(
  raw: string,
  compact: boolean,
  depth = 0
): ReactNode[] {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let keyCounter = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^(```|~~~)(.*)$/);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !closeRe.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre key={`pre-${keyCounter++}`} className="my-2 overflow-x-auto">
          <code className="block bg-[var(--bg-subtle)] p-3 rounded-lg text-xs font-mono overflow-x-auto my-2">
            {codeLines.join("\n")}
          </code>
        </pre>
      );
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`hr-${keyCounter++}`}
          className="my-3 border-[var(--border-subtle)]"
        />
      );
      i++;
      continue;
    }

    // Heading (# .. ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2].replace(/\s+#+\s*$/, "");
      const inline = renderInline(content, compact);
      if (level === 1) {
        blocks.push(
          <h3
            key={`h-${keyCounter++}`}
            className="font-bold text-base mt-3 mb-1.5"
          >
            {inline}
          </h3>
        );
      } else if (level === 2) {
        blocks.push(
          <h4
            key={`h-${keyCounter++}`}
            className="font-bold text-[15px] mt-3 mb-1"
          >
            {inline}
          </h4>
        );
      } else {
        blocks.push(
          <h5
            key={`h-${keyCounter++}`}
            className="font-semibold text-sm mt-2.5 mb-1"
          >
            {inline}
          </h5>
        );
      }
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (!cur) break;
        if (/^>\s?/.test(cur)) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        } else if (!isBlockStart(lines[i])) {
          quoteLines.push(lines[i]);
          i++;
        } else {
          break;
        }
      }
      const quoteContent = quoteLines.join("\n");
      blocks.push(
        <blockquote
          key={`bq-${keyCounter++}`}
          className="border-l-2 border-[var(--border-strong)] pl-3 my-2 text-[var(--text-secondary)] italic"
        >
          {depth < MAX_BLOCK_DEPTH
            ? renderBlocks(quoteContent, compact, depth + 1)
            : renderInline(quoteContent, compact)}
        </blockquote>
      );
      continue;
    }

    // GFM Table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        lines[i].includes("|") &&
        !isBlockStart(lines[i])
      ) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`tbl-${keyCounter++}`}
          className="my-2.5 overflow-x-auto rounded-lg border border-[var(--border-subtle)]"
        >
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead className="bg-[var(--bg-subtle)] font-semibold">
              <tr>
                {headers.map((cell, ci) => (
                  <th
                    key={ci}
                    className="px-3 py-1.5 border-b border-[var(--border-subtle)]"
                  >
                    {renderInline(cell, compact)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-1.5 border-b border-[var(--border-subtle)]/60"
                    >
                      {renderInline(row[ci] ?? "", compact)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list (- / * / +)
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul
          key={`ul-${keyCounter++}`}
          className="list-disc pl-5 mb-2.5 space-y-1"
        >
          {items.map((item, idx) => {
            const taskMatch = item.match(/^\[([ xX])\]\s+(.*)$/);
            if (taskMatch) {
              const checked = taskMatch[1].toLowerCase() === "x";
              return (
                <li key={idx} className="list-none -ml-4 flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    readOnly
                    aria-label={checked ? "Completed task" : "Incomplete task"}
                    className="mt-1 accent-[var(--accent)]"
                  />
                  <span>{renderInline(taskMatch[2], compact)}</span>
                </li>
              );
            }
            return <li key={idx}>{renderInline(item, compact)}</li>;
          })}
        </ul>
      );
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={`ol-${keyCounter++}`}
          className="list-decimal pl-5 mb-2.5 space-y-1"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, compact)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph: collect contiguous non-block lines
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      if (!cur.trim()) break;
      if (paraLines.length > 0 && isBlockStart(cur)) break;
      if (
        paraLines.length > 0 &&
        cur.includes("|") &&
        i + 1 < lines.length &&
        isTableSeparatorLine(lines[i + 1])
      ) {
        break;
      }
      paraLines.push(cur.replace(/  $/, ""));
      i++;
    }
    blocks.push(
      <p key={`p-${keyCounter++}`} className="mb-2.5 last:mb-0">
        {paraLines.map((pl, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, compact)}
          </Fragment>
        ))}
      </p>
    );
  }

  return blocks;
}

const MarkdownBlock = memo(function MarkdownBlock({
  content,
  compact,
}: {
  content: string;
  compact: boolean;
}) {
  const blocks = useMemo(
    () => renderBlocks(content, compact),
    [content, compact]
  );
  return <>{blocks}</>;
});

export const MarkdownContent = memo(function MarkdownContent({
  content,
  className,
  compact = false,
}: {
  content: string;
  className?: string;
  compact?: boolean;
}) {
  const hydrated = useHydrated();
  const segments = useMemo(
    () => (hydrated ? splitLemmySpoilers(content) : []),
    [hydrated, content]
  );

  if (!hydrated) {
    return (
      <div
        className={cn(
          "prose-citrus text-[var(--text-primary)] break-words leading-relaxed whitespace-pre-line",
          compact ? "text-sm" : "text-[15px]",
          className
        )}
      >
        {content}
      </div>
    );
  }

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
});
