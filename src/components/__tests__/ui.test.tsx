import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthModal } from "@/components/auth/AuthModal";
import { OnboardingModal } from "@/components/auth/OnboardingModal";
import { CommentItem } from "@/components/comments/CommentItem";
import { CommentSection } from "@/components/comments/CommentSection";
import {
  AdultConfirmModal,
  UNDER_18_REDIRECT_URL,
} from "@/components/common/AdultConfirmModal";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { VoteControl } from "@/components/common/VoteControl";
import { SubscribeButton } from "@/components/community/SubscribeButton";
import { HomeFeedClient } from "@/components/feed/HomeFeedClient";
import { PostCard } from "@/components/feed/PostCard";
import { PostFeed } from "@/components/feed/PostFeed";
import { LeftSidebar } from "@/components/layout/LeftSidebar";
import { TopBar } from "@/components/layout/TopBar";
import {
  shouldTrackApiFetch,
  TopLoadingRibbonView,
} from "@/components/layout/TopLoadingRibbon";
import { CreatePostView } from "@/components/post/CreatePostView";
import { ProfileView } from "@/components/profile/ProfileView";
import { SearchResultsView } from "@/components/search/SearchResultsView";
import type { CommentNode, FeedPost, UserProfileData } from "@/lib/lemmy/types";
import { useAuthStore } from "@/stores/auth";
import { usePreferencesStore } from "@/stores/preferences";
import { useVoteStore } from "@/stores/votes";

const mockRouterPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockRouterPush,
    back: vi.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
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
    // Brief handoff gap (<180ms) keeps ribbon active smoothly without double-flashing
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(
      screen.getByRole("progressbar", { name: /Loading/i })
    ).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(
      screen.queryByRole("progressbar", { name: /Loading/i })
    ).not.toBeInTheDocument();
  });

  it("excludes upvote/downvote requests while keeping other /api calls tracked", () => {
    expect(shouldTrackApiFetch("/api/lemmy/vote", "http://localhost:3000")).toBe(
      false
    );
    expect(
      shouldTrackApiFetch(
        "http://localhost:3000/api/lemmy/vote",
        "http://localhost:3000"
      )
    ).toBe(false);
    expect(
      shouldTrackApiFetch("/api/lemmy/comments", "http://localhost:3000")
    ).toBe(true);
    expect(
      shouldTrackApiFetch("/api/lemmy/posts?listing=Popular", "http://localhost:3000")
    ).toBe(true);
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

describe("VoteControl & CommentSection interactions", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens login modal on vote when signed out, and updates score optimistically when signed in", async () => {
    useAuthStore.setState({ user: null, authModalOpen: false });
    render(
      <VoteControl
        kind="post"
        id={101}
        initialScore={10}
        initialVote={0}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Upvote" }));
    expect(useAuthStore.getState().authModalOpen).toBe(true);

    cleanup();
    useAuthStore.setState({
      user: {
        id: 5,
        username: "tester",
        handle: "tester",
        displayName: "Tester",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ score: 11, myVote: 1 }),
      })
    );

    render(
      <VoteControl
        kind="post"
        id={101}
        initialScore={10}
        initialVote={0}
        sourceHost="lemmy.world"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Upvote" }));
    expect(screen.getByText("11")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Upvote" })
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("creates, replies, edits, and deletes own comments cleanly", async () => {
    useAuthStore.setState({
      user: {
        id: 5,
        username: "tester",
        handle: "tester",
        displayName: "Tester",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
      },
    });

    const fetchMock = vi
      .fn()
      // POST root comment
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          comment: {
            id: 201,
            postId: 101,
            sourceHost: "lemmy.world",
            content: "First new comment",
            publishedAt: "2026-01-01T12:00:00Z",
            score: 1,
            myVote: 1,
            childCount: 0,
            depth: 0,
            removed: false,
            deleted: false,
            distinguished: false,
            author: {
              id: 5,
              handle: "tester",
              displayName: "Tester",
              actorId: "https://lemmy.world/u/tester",
            },
            children: [],
          },
        }),
      })
      // POST nested reply
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          comment: {
            id: 202,
            postId: 101,
            sourceHost: "lemmy.world",
            content: "Nested reply content",
            publishedAt: "2026-01-01T12:01:00Z",
            score: 1,
            myVote: 1,
            childCount: 0,
            depth: 1,
            removed: false,
            deleted: false,
            distinguished: false,
            author: {
              id: 5,
              handle: "tester",
              displayName: "Tester",
              actorId: "https://lemmy.world/u/tester",
            },
            children: [],
          },
        }),
      })
      // PATCH edit comment
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          comment: {
            id: 201,
            postId: 101,
            sourceHost: "lemmy.world",
            content: "Edited comment text",
            publishedAt: "2026-01-01T12:00:00Z",
            score: 1,
            myVote: 1,
            childCount: 0,
            depth: 0,
            removed: false,
            deleted: false,
            distinguished: false,
            author: {
              id: 5,
              handle: "tester",
              displayName: "Tester",
              actorId: "https://lemmy.world/u/tester",
            },
            children: [],
          },
        }),
      })
      // DELETE comment
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          comment: {
            id: 201,
            postId: 101,
            sourceHost: "lemmy.world",
            content: "*[This comment was deleted by the author]*",
            publishedAt: "2026-01-01T12:00:00Z",
            score: 1,
            childCount: 0,
            depth: 0,
            removed: false,
            deleted: true,
            distinguished: false,
            author: {
              id: 5,
              handle: "deleted",
              displayName: "deleted",
            },
            children: [],
          },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CommentSection
          postId={101}
          postAuthorId={99}
          sourceHost="lemmy.world"
          initialComments={[]}
          commentsCount={0}
        />
      </QueryClientProvider>
    );

    const box = screen.getByPlaceholderText("Add a comment...");
    fireEvent.change(box, { target: { value: "First new comment" } });
    fireEvent.click(screen.getByRole("button", { name: /^Comment$/i }));

    expect(await screen.findByText("First new comment")).toBeInTheDocument();
    expect(screen.getByText("1 Comments")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Reply$/i }));
    const replyBox = screen.getByPlaceholderText(/Reply to tester/i);
    fireEvent.change(replyBox, { target: { value: "Nested reply content" } });
    const replyButtons = screen.getAllByRole("button", { name: /^Reply$/i });
    fireEvent.click(replyButtons[replyButtons.length - 1]);

    expect(await screen.findByText("2 Comments")).toBeInTheDocument();
    expect(screen.getByText("Nested reply content")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /Edit/i })[0]);
    const editBox = screen.getByPlaceholderText("Edit your comment...");
    fireEvent.change(editBox, { target: { value: "Edited comment text" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(
      await screen.findByText("Edited comment text", { selector: "p" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /Delete/i })[0]);
    fireEvent.click(screen.getByRole("button", { name: /^Yes$/i }));

    expect(
      await screen.findByText(/This comment was deleted by the author/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Nested reply content")).toBeInTheDocument();
  });
});

describe("AuthModal signup validation & rotation", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows validation error on Create Account click, passes after-host on Switch, and preserves server errors across CAPTCHA refresh", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/lemmy/auth/signup-config")) {
        const isRotate = url.includes("rotate=1");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            host: isRotate ? "sh.itjust.works" : "lemmy.world",
            label: isRotate ? "sh.itjust.works" : "lemmy.world",
            description: "Test server",
            registrationMode: "RequireApplication",
            requireEmailVerification: true,
            applicationQuestion: "Answer here",
            captchaEnabled: true,
            captcha: {
              uuid: isRotate ? "uuid-2" : "uuid-1",
              png: "iVBORw0KGgo=",
            },
          }),
        } as Response;
      }
      if (url.includes("/api/lemmy/auth/register")) {
        return {
          ok: false,
          status: 400,
          json: async () => ({
            error: "Your verification answer is too short for this server's requirements.",
          }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    useAuthStore.setState({
      user: null,
      authModalOpen: true,
      authModalTab: "signup",
      pendingSubscriptions: [],
      pendingHandle: null,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <AuthModal />
      </QueryClientProvider>
    );

    const createBtn = await screen.findByRole("button", {
      name: /Create Account/i,
    });

    // Clicking Create Account empty must show an explicit validation error, not silently fail
    fireEvent.click(createBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /valid email address/i
    );

    // Clicking Switch passes after=lemmy.world so rotation never skips hosts
    fireEvent.click(screen.getByRole("button", { name: /Switch/i }));
    await screen.findByText("sh.itjust.works");
    const rotateCall = fetchMock.mock.calls.find(([u]) =>
      String(u).includes("rotate=1")
    );
    expect(String(rotateCall?.[0])).toContain("after=lemmy.world");

    // Fill valid fields and trigger server error; alert must stay visible during CAPTCHA refresh
    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "tester@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Choose a username"), {
      target: { value: "citrustest" },
    });
    fireEvent.change(screen.getByPlaceholderText("10+ characters"), {
      target: { value: "supersecure123" },
    });
    fireEvent.change(screen.getByPlaceholderText("Repeat password"), {
      target: { value: "supersecure123" },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/Write your response to the server prompt/i),
      { target: { value: "short" } }
    );
    fireEvent.change(
      screen.getByPlaceholderText("Type the characters shown above"),
      { target: { value: "abcd" } }
    );

    fireEvent.click(screen.getByRole("button", { name: /Create Account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /verification answer is too short/i
    );
  });
});

describe("AuthModal direct browser login & rate-limit handling", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("authenticates directly against Lemmy from the browser and exchanges JWT via /api/lemmy/auth/session", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://lemmy.world/api/v3/user/login") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify({ jwt: "direct-jwt-token" }),
        } as Response;
      }
      if (url === "https://sh.itjust.works/api/v3/user/login") {
        return {
          ok: false,
          status: 401,
          headers: new Headers(),
          text: async () => JSON.stringify({ error: "incorrect_login" }),
        } as Response;
      }
      if (url === "/api/lemmy/auth/session") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: {
              id: 7,
              username: "alex",
              handle: "alex",
              displayName: "Alex",
              instanceHost: "lemmy.world",
              fullHandle: "alex@lemmy.world",
            },
            subscribedCommunities: [
              {
                id: 1,
                slug: "games",
                handle: "c/games",
                name: "games",
                title: "Games",
                nsfw: false,
                lemmyName: "games@lemmy.world",
              },
            ],
          }),
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    useAuthStore.setState({
      user: null,
      subscribedCommunities: [],
      authModalOpen: true,
      authModalTab: "login",
      pendingSubscriptions: [],
      pendingHandle: null,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <AuthModal />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "alex@gmail.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "supersecretpassword" },
    });

    const loginButtons = screen.getAllByRole("button", { name: /^Log In$/i });
    fireEvent.click(loginButtons[loginButtons.length - 1]);

    await act(async () => {
      await Promise.resolve();
    });

    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls).toContain("https://lemmy.world/api/v3/user/login");
    expect(calledUrls).toContain("https://sh.itjust.works/api/v3/user/login");
    expect(calledUrls).toContain("/api/lemmy/auth/session");
    expect(calledUrls).not.toContain("/api/lemmy/auth/login");
    expect(useAuthStore.getState().user?.username).toBe("alex");
  });

  it("shows rate-limit countdown without falling back to /api/lemmy/auth/login on HTTP 429", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://lemmy.world/api/v3/user/login") {
        return {
          ok: false,
          status: 429,
          headers: new Headers({ "retry-after": "15" }),
          text: async () => JSON.stringify({ error: "rate_limit_error" }),
        } as Response;
      }
      if (url === "https://sh.itjust.works/api/v3/user/login") {
        return {
          ok: false,
          status: 401,
          headers: new Headers(),
          text: async () => JSON.stringify({ error: "incorrect_login" }),
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    useAuthStore.setState({
      user: null,
      authModalOpen: true,
      authModalTab: "login",
      pendingHandle: null,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <AuthModal />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "alex@gmail.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "wrongpass" },
    });
    const loginButtons = screen.getAllByRole("button", { name: /^Log In$/i });
    fireEvent.click(loginButtons[loginButtons.length - 1]);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Please wait 15 seconds/i
    );
    expect(
      screen.getByRole("button", { name: /Try again in 15s/i })
    ).toBeDisabled();
    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls).not.toContain("/api/lemmy/auth/login");
  });

  it("falls back to /api/lemmy/auth/login only when direct browser fetch is blocked by CORS/network", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://custom.lemmy.test/api/v3/user/login") {
        throw new TypeError("Failed to fetch");
      }
      if (url === "/api/lemmy/auth/login") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: {
              id: 9,
              username: "customuser",
              handle: "customuser",
              displayName: "Custom User",
              instanceHost: "custom.lemmy.test",
              fullHandle: "customuser@custom.lemmy.test",
            },
            subscribedCommunities: [
              {
                id: 2,
                slug: "tech",
                handle: "c/tech",
                name: "tech",
                title: "Tech",
                nsfw: false,
                lemmyName: "tech@custom.lemmy.test",
              },
            ],
          }),
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    useAuthStore.setState({
      user: null,
      authModalOpen: true,
      authModalTab: "login",
      pendingHandle: null,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <AuthModal />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "@customuser@custom.lemmy.test" },
    });
    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "supersecretpassword" },
    });
    const loginButtons = screen.getAllByRole("button", { name: /^Log In$/i });
    fireEvent.click(loginButtons[loginButtons.length - 1]);

    await act(async () => {
      await Promise.resolve();
    });

    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls).toContain("https://custom.lemmy.test/api/v3/user/login");
    expect(calledUrls).toContain("/api/lemmy/auth/login");
    expect(useAuthStore.getState().user?.username).toBe("customuser");
  });
});

describe("Global NSFW toggle & feed filtering", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows 'Show NSFW' Off by default in TopBar and saves showNsfw across feeds when toggled", async () => {
    usePreferencesStore.setState({
      adultConfirmed: true,
      adultModalMounted: false,
    });
    useAuthStore.setState({
      initialized: true,
      user: {
        id: 1,
        username: "tester",
        handle: "tester",
        displayName: "Tester",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
        showNsfw: false,
        blurNsfw: true,
      },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        user: {
          id: 1,
          username: "tester",
          handle: "tester",
          displayName: "Tester",
          instanceHost: "lemmy.world",
          fullHandle: "tester@lemmy.world",
          showNsfw: true,
          blurNsfw: true,
        },
        subscribedCommunities: [],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <TopBar />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /tester/i }));
    expect(screen.queryByText("Show NSFW in Search")).not.toBeInTheDocument();
    const toggleBtn = screen.getByRole("button", { name: /Show NSFW/i });
    expect(toggleBtn).toHaveTextContent("Off");

    fireEvent.click(toggleBtn);
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/lemmy/auth/settings",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ showNsfw: true }),
      })
    );
    expect(useAuthStore.getState().user?.showNsfw).toBe(true);
  });

  it("passes nsfw=0 in PostFeed when logged out or disabled, and nsfw=1 when enabled", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ posts: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    useAuthStore.setState({ initialized: true, user: null });
    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc1}>
        <PostFeed source={{ mode: "listing", listing: "Popular" }} />
      </QueryClientProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("nsfw=0");

    cleanup();
    fetchMock.mockClear();

    useAuthStore.setState({
      initialized: true,
      user: {
        id: 1,
        username: "tester",
        handle: "tester",
        displayName: "Tester",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
        showNsfw: true,
      },
    });
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <PostFeed source={{ mode: "listing", listing: "Popular" }} />
      </QueryClientProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("nsfw=1");
  });
});

describe("CreatePostView & ProfileView", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    mockRouterPush.mockClear();
  });

  it("creates a Markdown text post and an uploaded image post via /submit", async () => {
    useAuthStore.setState({
      initialized: true,
      user: {
        id: 5,
        username: "tester",
        handle: "tester",
        displayName: "Tester",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
        showNsfw: false,
      },
      subscribedCommunities: [
        {
          id: 1,
          slug: "games",
          handle: "c/games",
          name: "games",
          title: "Games",
          nsfw: false,
          lemmyName: "games@lemmy.world",
        },
      ],
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/lemmy/upload") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            url: "https://lemmy.world/pictrs/image/uploaded.png",
          }),
        } as Response;
      }
      if (url === "/api/lemmy/posts/create") {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            post: {
              id: 888,
              title: "Image Showcase",
              publishedAt: "2026-01-01T12:00:00Z",
              nsfw: false,
              pinned: false,
              locked: false,
              score: 1,
              commentsCount: 0,
              community: {
                id: 1,
                slug: "games",
                handle: "c/games",
                name: "games",
                title: "Games",
                nsfw: false,
              },
              author: { id: 5, handle: "tester", displayName: "Tester" },
              media: {
                kind: "image",
                images: ["https://lemmy.world/pictrs/image/uploaded.png"],
              },
            },
          }),
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CreatePostView
          initialCommunity={{
            id: 1,
            slug: "games",
            handle: "c/games",
            name: "games",
            title: "Games",
            nsfw: false,
            subscribers: 1000,
            postsCount: 50,
            sourceAddress: "!games@lemmy.world",
          }}
        />
      </QueryClientProvider>
    );

    // Check Markdown preview on Text tab
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Image Showcase" },
    });
    fireEvent.change(screen.getByLabelText(/Body \(Markdown\)/i), {
      target: { value: "Some **bold** details" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Preview/i }));
    expect(screen.getByText("bold", { selector: "strong" })).toBeInTheDocument();

    // Switch to Image tab and upload a file
    fireEvent.click(screen.getByRole("button", { name: /^Image$/i }));
    const fileInput = screen.getByLabelText("Choose image file");
    const file = new File(["img-bytes"], "screenshot.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(await screen.findByText("screenshot.png")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Post$/i }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/lemmy/posts/create",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          lemmyName: "games@lemmy.world",
          title: "Image Showcase",
          body: "Some **bold** details",
          url: "https://lemmy.world/pictrs/image/uploaded.png",
          nsfw: false,
        }),
      })
    );
    expect(mockRouterPush).toHaveBeenCalledWith("/post/888");
  });

  it("renders ProfileView with Posts & Comments tabs and allows editing and deleting own posts", async () => {
    useAuthStore.setState({
      initialized: true,
      user: {
        id: 5,
        username: "tester",
        handle: "tester",
        displayName: "Tester",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
        showNsfw: false,
      },
    });

    const initialProfile: UserProfileData = {
      person: {
        id: 5,
        handle: "tester",
        displayName: "Tester",
        actorId: "https://lemmy.world/u/tester",
        publishedAt: "2025-01-01T00:00:00Z",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
        postCount: 1,
        commentCount: 1,
      },
      posts: [
        {
          id: 301,
          sourceHost: "lemmy.world",
          title: "Original Post Title",
          body: "Original post body",
          publishedAt: "2026-01-01T12:00:00Z",
          nsfw: false,
          pinned: false,
          locked: false,
          score: 5,
          commentsCount: 1,
          community: {
            id: 1,
            slug: "games",
            handle: "c/games",
            name: "games",
            title: "Games",
            nsfw: false,
          },
          author: {
            id: 5,
            handle: "tester",
            displayName: "Tester",
            actorId: "https://lemmy.world/u/tester",
          },
          media: { kind: "text", images: [] },
        },
      ],
      comments: [
        {
          id: 401,
          postId: 301,
          postTitle: "Original Post Title",
          communitySlug: "games",
          communityHandle: "c/games",
          content: "Comment on my post",
          publishedAt: "2026-01-01T12:10:00Z",
          score: 2,
          childCount: 0,
          depth: 0,
          removed: false,
          deleted: false,
          distinguished: false,
          author: { id: 5, handle: "tester", displayName: "Tester" },
          children: [],
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/lemmy/posts/manage" && init?.method === "PATCH") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            post: {
              ...initialProfile.posts[0],
              title: "Updated Post Title",
              body: "Updated post body",
            },
          }),
        } as Response;
      }
      if (url === "/api/lemmy/posts/manage" && init?.method === "DELETE") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ deleted: true, postId: 301 }),
        } as Response;
      }
      if (url.startsWith("/api/lemmy/profile")) {
        return {
          ok: true,
          status: 200,
          json: async () => initialProfile,
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <ProfileView
          slug="tester~lemmy.world"
          initialProfile={initialProfile}
          initialIncludeNsfw={false}
          initialHasSession={true}
        />
      </QueryClientProvider>
    );

    expect(screen.getByText("Original Post Title")).toBeInTheDocument();

    // Edit post inline from ProfileView
    fireEvent.click(screen.getByRole("button", { name: /^Edit$/i }));
    fireEvent.change(screen.getByDisplayValue("Original Post Title"), {
      target: { value: "Updated Post Title" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    expect(await screen.findByText("Updated Post Title")).toBeInTheDocument();

    // Delete post inline from ProfileView
    fireEvent.click(screen.getByRole("button", { name: /^Delete$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Yes$/i }));

    expect(await screen.findByText("No posts yet.")).toBeInTheDocument();

    // Switch to Comments tab
    fireEvent.click(screen.getByRole("button", { name: /Comments \(1\)/i }));
    expect(screen.getByText("Comment on my post")).toBeInTheDocument();
  });

  it("displays website visits count in TopBar and LeftSidebar Resources", () => {
    useAuthStore.setState({ initialized: true, user: null });
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <TopBar />
        <LeftSidebar />
      </QueryClientProvider>
    );

    expect(screen.getByText("website visits:")).toBeInTheDocument();
    expect(screen.getByText("website visits")).toBeInTheDocument();
    expect(screen.getAllByText("1.9k").length).toBeGreaterThanOrEqual(2);
  });

  it("persists comment upvote state and score across back navigation and remounts", async () => {
    useVoteStore.getState().clearVotes();
    useAuthStore.setState({
      initialized: true,
      user: {
        id: 5,
        username: "tester",
        handle: "tester",
        displayName: "Tester",
        instanceHost: "lemmy.world",
        fullHandle: "tester@lemmy.world",
      },
    });

    const staleInitialComments: CommentNode[] = [
      {
        id: 501,
        postId: 202,
        apId: "https://lemmy.world/comment/501",
        sourceHost: "lemmy.world",
        content: "Great point!",
        publishedAt: "2026-01-01T12:00:00Z",
        score: 10,
        myVote: 0,
        childCount: 0,
        depth: 0,
        removed: false,
        deleted: false,
        distinguished: false,
        author: { id: 9, handle: "other", displayName: "Other" },
        children: [],
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/lemmy/vote") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ score: 11, myVote: 1 }),
        } as Response;
      }
      if (url.startsWith("/api/lemmy/post?id=202")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            post: { id: 202 },
            community: { id: 1 },
            comments: [
              {
                ...staleInitialComments[0],
                score: 11,
                myVote: 1,
              },
            ],
          }),
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <CommentSection
          postId={202}
          postAuthorId={99}
          sourceHost="lemmy.world"
          initialComments={staleInitialComments}
          commentsCount={1}
          initialHasSession={true}
        />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Upvote" }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText("11")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upvote" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Simulate navigating back and reopening the same thread with stale RSC props
    unmount();

    render(
      <QueryClientProvider client={qc}>
        <CommentSection
          postId={202}
          postAuthorId={99}
          sourceHost="lemmy.world"
          initialComments={staleInitialComments}
          commentsCount={1}
          initialHasSession={true}
        />
      </QueryClientProvider>
    );

    expect(screen.getByText("11")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upvote" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText("11")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upvote" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("renders SearchResultsView without the Active/Top/New sort selector and shows all related communities", async () => {
    useAuthStore.setState({ initialized: true, user: null });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("mode=communities")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            communities: [
              {
                id: 1,
                slug: "music",
                handle: "c/music",
                name: "music",
                title: "Music",
                nsfw: false,
                subscribers: 5000,
                postsCount: 200,
                sourceAddress: "!music@lemmy.world",
              },
              {
                id: 2,
                slug: "ambientmusic",
                handle: "c/ambientmusic",
                name: "ambientmusic",
                title: "Ambient Music",
                nsfw: false,
                subscribers: 15,
                postsCount: 4,
                sourceAddress: "!ambientmusic@lemmy.world",
              },
            ],
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ posts: [] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <SearchResultsView initialQuery="music" />
      </QueryClientProvider>
    );

    expect(
      screen.queryByRole("combobox", { name: /Sort search results/i })
    ).not.toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole("button", { name: /Communities \(2\)/i })
    );
    expect(screen.getByText("c/music")).toBeInTheDocument();
    expect(screen.getByText("c/ambientmusic")).toBeInTheDocument();
  });

  it("opens in-app and Lemmy links inside Citrusfeed while keeping third-party links external", () => {
    render(
      <MarkdownContent
        content={
          "Check [community](https://lemmy.world/c/games), [post](https://sh.itjust.works/post/55), and [external](https://example.com/news)"
        }
      />
    );

    const communityLink = screen.getByRole("link", { name: "community" });
    expect(communityLink).toHaveAttribute("href", "/c/games");
    expect(communityLink).not.toHaveAttribute("target", "_blank");

    const postLink = screen.getByRole("link", { name: "post" });
    expect(postLink).toHaveAttribute(
      "href",
      "/open?url=https%3A%2F%2Fsh.itjust.works%2Fpost%2F55"
    );
    expect(postLink).not.toHaveAttribute("target", "_blank");

    const externalLink = screen.getByRole("link", { name: "external" });
    expect(externalLink).toHaveAttribute("href", "https://example.com/news");
    expect(externalLink).toHaveAttribute("target", "_blank");
  });

  it("renders GFM tables, code blocks, strikethrough, and blocks unsafe javascript: links", () => {
    render(
      <MarkdownContent
        content={[
          "# Heading One",
          "",
          "~~old~~ **new** `inline`",
          "",
          "[bad](javascript:alert(1))",
          "",
          "| Col A | Col B |",
          "| --- | --- |",
          "| val1 | val2 |",
        ].join("\n")}
      />
    );

    expect(screen.getByText("Heading One")).toBeInTheDocument();
    expect(screen.getByText("old", { selector: "del" })).toBeInTheDocument();
    expect(screen.getByText("new", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("inline", { selector: "code" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "bad" })).not.toBeInTheDocument();
    expect(screen.getByText("bad")).toBeInTheDocument();
    expect(screen.getByText("Col A", { selector: "th" })).toBeInTheDocument();
    expect(screen.getByText("val2", { selector: "td" })).toBeInTheDocument();
  });

  it("shows Lemmy default and PieFed toggle in AuthModal login flow", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://piefed.social/api/alpha/user/login") {
        expect(JSON.parse(String(init?.body))).toEqual({
          username: "rimu",
          password: "piefed-password",
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify({ jwt: "pf-browser-jwt" }),
        } as Response;
      }
      if (url === "/api/lemmy/auth/session") {
        const body = JSON.parse(String(init?.body)) as {
          accounts: Array<{ instanceHost: string; jwt: string; platform: string }>;
        };
        expect(body.accounts[0]).toEqual({
          instanceHost: "piefed.social",
          jwt: "pf-browser-jwt",
          platform: "piefed",
        });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: {
              id: 1,
              username: "rimu",
              handle: "rimu",
              displayName: "Rimu",
              instanceHost: "piefed.social",
              fullHandle: "rimu@piefed.social",
              platform: "piefed",
              showNsfw: false,
            },
            subscribedCommunities: [
              {
                id: 127,
                slug: "piefed_meta~piefed.social",
                handle: "c/piefed_meta",
                name: "piefed_meta",
                title: "PieFed Meta",
                nsfw: false,
                lemmyName: "piefed_meta@piefed.social",
              },
            ],
          }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ posts: [] }) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    useAuthStore.setState({
      user: null,
      subscribedCommunities: [],
      authModalOpen: true,
      authModalTab: "login",
      initialized: true,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <AuthModal />
      </QueryClientProvider>
    );

    const lemmyBtn = screen.getByRole("button", { name: /^Lemmy$/i });
    const pieFedBtn = screen.getByRole("button", { name: /^PieFed$/i });
    expect(lemmyBtn).toHaveAttribute("aria-pressed", "true");
    expect(pieFedBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(pieFedBtn);
    expect(pieFedBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText(/PieFed Server/i)).toHaveValue("piefed.social");
    expect(screen.queryByRole("button", { name: /^Sign Up$/i })).toBeInTheDocument();

    fireEvent.change(
      screen.getByPlaceholderText("username or user@piefed.social"),
      { target: { value: "rimu" } }
    );
    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "piefed-password" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Log In with PieFed/i })
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(useAuthStore.getState().user?.fullHandle).toBe("rimu@piefed.social");
    expect(useAuthStore.getState().user?.platform).toBe("piefed");

    vi.unstubAllGlobals();
  });

  it("links cross-instance PieFed posts with ?host= and ?ap= params", () => {
    useAuthStore.setState({ user: null, initialized: true });
    const pieFedPost: FeedPost = {
      id: 2739307,
      apId: "https://piefed.social/post/2739307",
      sourceHost: "piefed.social",
      platform: "piefed",
      title: "Cross-instance PieFed discussion",
      publishedAt: "2026-12-17T12:00:00Z",
      nsfw: false,
      pinned: false,
      locked: false,
      score: 12,
      commentsCount: 4,
      community: {
        id: 127,
        slug: "piefed_meta~piefed.social",
        handle: "c/piefed_meta",
        name: "piefed_meta",
        title: "PieFed Meta",
        nsfw: false,
      },
      author: {
        id: 1,
        handle: "rimu",
        displayName: "Rimu",
      },
      media: { kind: "text", images: [] },
    };

    render(<PostCard post={pieFedPost} />);
    const postLink = screen.getByRole("link", {
      name: /Cross-instance PieFed discussion/i,
    });
    expect(postLink).toHaveAttribute(
      "href",
      "/post/2739307?host=piefed.social&ap=https%3A%2F%2Fpiefed.social%2Fpost%2F2739307"
    );
  });

  it("never renders nested <a> descendants inside markdown links or URLs", () => {
    const { container } = render(
      <MarkdownContent
        content={
          "Check [https://example.com/article](https://example.com/article) and [**https://another.org**](https://another.org) and [outer [inner](https://inner.org)](https://outer.org)"
        }
      />
    );

    const anchors = container.querySelectorAll("a");
    expect(anchors.length).toBeGreaterThanOrEqual(3);
    anchors.forEach((anchor) => {
      expect(anchor.querySelector("a")).toBeNull();
    });
  });
});
