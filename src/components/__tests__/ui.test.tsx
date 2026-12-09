import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommentItem } from "@/components/comments/CommentItem";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { PostCard } from "@/components/feed/PostCard";
import type { CommentNode, FeedPost } from "@/lib/lemmy/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    back: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
  }) => {
    void prefetch;
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

describe("PostCard", () => {
  const sampleNsfwPost: FeedPost = {
    id: 101,
    title: "Spoiler heavy art piece",
    publishedAt: "2026-01-01T12:00:00Z",
    nsfw: true,
    pinned: false,
    locked: false,
    score: 2540,
    commentsCount: 48,
    community: {
      id: 1,
      slug: "digitalart",
      handle: "c/digitalart",
      name: "digitalart",
      title: "Digital Art",
      nsfw: false,
    },
    author: {
      id: 7,
      handle: "u/painter",
      displayName: "Painter",
    },
    media: {
      kind: "image",
      images: ["https://example.com/art.png"],
    },
  };

  it("renders clean Reddit handles without instance domain clutter and blurs NSFW by default", () => {
    render(<PostCard post={sampleNsfwPost} />);

    expect(screen.getByText("c/digitalart")).toBeInTheDocument();
    expect(screen.getByText(/u\/painter/)).toBeInTheDocument();
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
    expect(screen.getByText("2.5k")).toBeInTheDocument();

    const revealBtn = screen.getByRole("button", {
      name: /NSFW · Tap to reveal/i,
    });
    expect(revealBtn).toBeInTheDocument();
    fireEvent.click(revealBtn);
    expect(
      screen.queryByRole("button", { name: /NSFW · Tap to reveal/i })
    ).not.toBeInTheDocument();
  });
});

describe("CommentItem", () => {
  const sampleComment: CommentNode = {
    id: 1,
    postId: 101,
    content: "Parent comment body",
    publishedAt: "2026-01-01T12:00:00Z",
    score: 42,
    childCount: 1,
    depth: 0,
    removed: false,
    deleted: false,
    distinguished: false,
    author: {
      id: 7,
      handle: "u/painter",
      displayName: "Painter",
    },
    children: [
      {
        id: 2,
        postId: 101,
        content: "Nested reply body",
        publishedAt: "2026-01-01T12:05:00Z",
        score: 12,
        childCount: 0,
        depth: 1,
        removed: false,
        deleted: false,
        distinguished: false,
        author: {
          id: 99,
          handle: "u/viewer",
          displayName: "Viewer",
        },
        children: [],
      },
    ],
  };

  it("shows OP badge and collapses/expands nested branches when thread guide is clicked", () => {
    render(<CommentItem comment={sampleComment} postAuthorId={7} />);

    expect(screen.getByText("OP")).toBeInTheDocument();
    expect(screen.getByText("Parent comment body")).toBeInTheDocument();
    expect(screen.getByText("Nested reply body")).toBeInTheDocument();

    const collapseBtn = screen.getByRole("button", {
      name: /Collapse thread by u\/painter/i,
    });
    fireEvent.click(collapseBtn);

    expect(screen.queryByText("Parent comment body")).not.toBeInTheDocument();
    expect(screen.queryByText("Nested reply body")).not.toBeInTheDocument();
    expect(screen.getByText("(1 reply)")).toBeInTheDocument();
  });
});

describe("MarkdownContent", () => {
  it("renders Lemmy ::: spoiler blocks inside collapsible details", () => {
    render(
      <MarkdownContent
        content={"Intro text\n\n::: spoiler Ending Twist\nHidden plot reveal\n:::"}
      />
    );
    expect(screen.getByText("Intro text")).toBeInTheDocument();
    expect(screen.getByText("Ending Twist")).toBeInTheDocument();
    expect(screen.getByText("Hidden plot reveal")).toBeInTheDocument();
  });
});
