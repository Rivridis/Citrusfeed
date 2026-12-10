import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OnboardingModal } from "@/components/auth/OnboardingModal";
import { CommentItem } from "@/components/comments/CommentItem";
import {
  AdultConfirmModal,
  UNDER_18_REDIRECT_URL,
} from "@/components/common/AdultConfirmModal";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { SubscribeButton } from "@/components/community/SubscribeButton";
import { HomeFeedClient } from "@/components/feed/HomeFeedClient";
import { PostCard } from "@/components/feed/PostCard";
import { TopLoadingRibbonView } from "@/components/layout/TopLoadingRibbon";
import type { CommentNode, FeedPost } from "@/lib/lemmy/types";
import { useAuthStore } from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";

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
      handle: "painter",
      displayName: "Painter",
    },
    media: {
      kind: "image",
      images: ["https://example.com/art.png"],
    },
  };

  it("renders clean community and username handles without instance domain clutter and blurs NSFW by default", () => {
    render(<PostCard post={sampleNsfwPost} />);

    expect(screen.getByText("c/digitalart")).toBeInTheDocument();
    expect(screen.getByText(/Posted by painter/)).toBeInTheDocument();
    expect(screen.queryByText(/u\//)).not.toBeInTheDocument();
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
      handle: "painter",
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
          handle: "viewer",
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
      name: /Collapse thread by painter/i,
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

describe("SubscribeButton & OnboardingModal", () => {
  it("opens login modal when logged-out user clicks Join", () => {
    useAuthStore.setState({
      user: null,
      subscribedCommunities: [],
      authModalOpen: false,
    });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <SubscribeButton
          community={{
            id: 1,
            slug: "games",
            handle: "c/games",
            name: "games",
            title: "Games",
            nsfw: false,
            lemmyName: "games@lemmy.world",
          }}
        />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /Join/i }));
    expect(useAuthStore.getState().authModalOpen).toBe(true);
  });

  it("lets user select topics and advance to active communities in OnboardingModal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          topics: [
            {
              slug: "gaming",
              title: "Gaming",
              icon: "gamepad-2",
              communities: [
                {
                  slug: "games",
                  name: "games",
                  handle: "c/games",
                  label: "Games",
                  lemmyName: "games@lemmy.world",
                  tagline: "Video games",
                  subscribers: 52670,
                  activeWeek: 300,
                },
              ],
            },
          ],
        }),
      })
    );

    useAuthStore.setState({ onboardingOpen: true, user: null });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <OnboardingModal />
      </QueryClientProvider>
    );

    expect(screen.getByText("What are you into?")).toBeInTheDocument();
    const continueBtn = await screen.findByRole("button", {
      name: /Continue/i,
    });
    fireEvent.click(continueBtn);

    expect(await screen.findByText("c/games")).toBeInTheDocument();
    expect(screen.getByText("52.7k")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe("AdultConfirmModal", () => {
  afterEach(() => {
    cleanup();
  });

  it("prompts 18+ confirmation before unlocking NSFW and invokes callback on Yes", () => {
    cleanup();
    usePreferencesStore.setState({
      adultConfirmed: false,
      adultPromptOpen: false,
      pendingAdultCallback: null,
    });
    const onConfirm = vi.fn();
    const onUnder18 = vi.fn();

    render(<AdultConfirmModal onUnder18={onUnder18} />);

    act(() => {
      usePreferencesStore.getState().requestAdultConfirmation(onConfirm);
    });

    expect(screen.getByText("Are you 18 or older?")).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Yes, I'm 18\+/i }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onUnder18).not.toHaveBeenCalled();
    expect(usePreferencesStore.getState().adultConfirmed).toBe(true);
    expect(screen.queryByText("Are you 18 or older?")).not.toBeInTheDocument();
  });

  it("redirects to Baby Shark on No without invoking the NSFW enable callback", () => {
    usePreferencesStore.setState({
      adultConfirmed: false,
      adultPromptOpen: false,
      pendingAdultCallback: null,
    });
    const onConfirm = vi.fn();
    const onUnder18 = vi.fn();

    render(<AdultConfirmModal onUnder18={onUnder18} />);

    act(() => {
      usePreferencesStore.getState().requestAdultConfirmation(onConfirm);
    });

    expect(screen.getByText("Are you 18 or older?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^No$/i }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onUnder18).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=020g-0hhCAU"
    );
    expect(UNDER_18_REDIRECT_URL).toBe(
      "https://www.youtube.com/watch?v=020g-0hhCAU"
    );
    expect(usePreferencesStore.getState().adultConfirmed).toBe(false);
  });
});

describe("TopLoadingRibbonView", () => {
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("shows top progressbar while active and hides after settling", () => {
    vi.useFakeTimers();
    const { rerender } = render(<TopLoadingRibbonView active={true} />);

    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(
      screen.getByRole("progressbar", { name: /Loading/i })
    ).toBeInTheDocument();

    rerender(<TopLoadingRibbonView active={false} />);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(
      screen.queryByRole("progressbar", { name: /Loading/i })
    ).not.toBeInTheDocument();
  });
});

describe("HomeFeedClient hydration", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps Subscribed SSR posts while auth hydration is pending instead of refetching Popular", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    useAuthStore.setState({
      initialized: false,
      user: null,
      subscribedCommunities: [],
    });

    const qc = new QueryClient();
    const ssrPage = {
      posts: [
        {
          id: 999,
          title: "Subscribed SSR Post",
          publishedAt: "2026-01-01T12:00:00Z",
          nsfw: false,
          pinned: false,
          locked: false,
          score: 50,
          commentsCount: 3,
          community: {
            id: 1,
            slug: "gaming",
            handle: "c/gaming",
            name: "gaming",
            title: "Gaming",
            nsfw: false,
          },
          author: {
            id: 7,
            handle: "gamer",
            displayName: "Gamer",
          },
          media: { kind: "text" as const, images: [] },
        },
      ],
    };

    render(
      <QueryClientProvider client={qc}>
        <HomeFeedClient
          initialPage={ssrPage}
          initialWasSubscribed={true}
          initialHasSession={true}
        />
      </QueryClientProvider>
    );

    expect(screen.getByText("Subscribed SSR Post")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
