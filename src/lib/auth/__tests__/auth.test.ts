import { describe, expect, it, vi } from "vitest";
import {
  getRotatedInstanceOrder,
  parseLoginIdentifier,
  SIGNUP_INSTANCES,
} from "@/config/instances";
import {
  createCommentOnInstance,
  createPostOnInstance,
  deletePostOnInstance,
  editPostOnInstance,
  fetchAuthenticatedUserSite,
  followCommunityOnInstance,
  getRotatedSignupConfig,
  loginToInstance,
  registerOnInstance,
  updateUserNsfwSettings,
  uploadImageToInstance,
  voteOnInstance,
} from "@/lib/lemmy/auth-api";
import { getFeedPosts, getPostDetail, getUserProfile, searchAll } from "@/lib/lemmy/client";
import { updateCommentVoteInTree } from "@/lib/lemmy/query-cache";
import {
  parseLemmyResponseBody,
  pickPrioritizedLoginFailure,
  resolveLoginTargets,
} from "@/lib/lemmy/auth-shared";
import { handleLemmyApiRequest } from "@/lib/worker/api-router";
import {
  buildClearSessionCookieHeaders,
  buildSetSessionCookieHeaders,
  decryptPendingSelection,
  decryptSession,
  encryptPendingSelection,
  encryptSession,
  getSessionFromRequest,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
} from "../session";

describe("Encrypted session cookies", () => {
  it("encrypts and decrypts a valid AuthSession", () => {
    const token = encryptSession({
      jwt: "header.payload.signature",
      instanceHost: "lemmy.zip",
      username: "alex",
      userId: 123,
      expiresAt: Date.now() + 60_000,
    });

    const parsed = decryptSession(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.username).toBe("alex");
    expect(parsed?.instanceHost).toBe("lemmy.zip");
    expect(parsed?.jwt).toBe("header.payload.signature");
  });

  it("rejects tampered or expired tokens", () => {
    const token = encryptSession({
      jwt: "secret-jwt",
      instanceHost: "lemmy.world",
      username: "alex",
      userId: 1,
      expiresAt: Date.now() - 1000,
    });
    expect(decryptSession(token)).toBeNull();
    expect(decryptSession(`${token}tampered`)).toBeNull();
  });

  it("encrypts and decrypts short-lived account selection tokens", () => {
    const selToken = encryptPendingSelection({
      jwt: "jwt-abc",
      instanceHost: "lemmy.zip",
      username: "alex",
      userId: 42,
    });
    const parsed = decryptPendingSelection(selToken);
    expect(parsed?.instanceHost).toBe("lemmy.zip");
    expect(parsed?.jwt).toBe("jwt-abc");
    // Session token must not decrypt as selection token
    const sessionToken = encryptSession({
      jwt: "jwt-abc",
      instanceHost: "lemmy.zip",
      username: "alex",
      userId: 42,
      expiresAt: Date.now() + 60_000,
    });
    expect(decryptPendingSelection(sessionToken)).toBeNull();
  });
});

describe("Signup rotation and login parsing", () => {
  it("rotates cleanly across lemmy.world and sh.itjust.works", () => {
    expect(SIGNUP_INSTANCES).toHaveLength(2);
    const first = getRotatedInstanceOrder({ startIndex: 0 }).map(
      (i) => i.host
    );
    const second = getRotatedInstanceOrder({ startIndex: 1 }).map(
      (i) => i.host
    );
    expect(first).toEqual(["lemmy.world", "sh.itjust.works"]);
    expect(second).toEqual(["sh.itjust.works", "lemmy.world"]);
  });

  it("parses federated @user@host handles vs standard emails", () => {
    expect(parseLoginIdentifier("alex@lemmy.zip")).toEqual({
      usernameOrEmail: "alex",
      instanceHost: "lemmy.zip",
    });
    expect(parseLoginIdentifier("@alex@sh.itjust.works")).toEqual({
      usernameOrEmail: "alex",
      instanceHost: "sh.itjust.works",
    });
    expect(parseLoginIdentifier("alex@gmail.com", "sh.itjust.works")).toEqual({
      usernameOrEmail: "alex@gmail.com",
      instanceHost: "sh.itjust.works",
    });
  });

  it("skips instances with enable_nsfw=false when rotating signup servers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "Open",
                enable_nsfw: false,
                captcha_enabled: false,
              },
            },
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "RequireApplication",
                enable_nsfw: true,
                require_email_verification: true,
                captcha_enabled: false,
              },
            },
          }),
      });

    vi.stubGlobal("fetch", fetchMock);
    const config = await getRotatedSignupConfig({ startIndex: 0 });
    expect(config.host).toBe("sh.itjust.works");
    vi.unstubAllGlobals();
  });

  it("surfaces specific Lemmy registration and denial reasons instead of generic errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: "invalid_password" }),
      })
    );
    await expect(
      registerOnInstance({
        instanceHost: "sh.itjust.works",
        username: "alex",
        password: "123",
        passwordVerify: "123",
      })
    ).rejects.toThrow(/10–60 characters/);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            error: "registration_denied",
            message: "Disposable email not permitted",
          }),
      })
    );
    await expect(
      loginToInstance({
        instanceHost: "lemmy.world",
        usernameOrEmail: "alex@temp.mail",
        password: "password1234",
      })
    ).rejects.toThrow(/Disposable email not permitted/);
    vi.unstubAllGlobals();
  });

  it("skips instances where captcha_enabled=true but get_captcha fails", async () => {
    const fetchMock = vi
      .fn()
      // 1st server site -> captcha_enabled: true
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "RequireApplication",
                enable_nsfw: true,
                captcha_enabled: true,
              },
            },
          }),
      })
      // 1st server get_captcha -> fails
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        text: async () => JSON.stringify({ error: "captcha_failed" }),
      })
      // 2nd server site -> valid
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "RequireApplication",
                enable_nsfw: true,
                captcha_enabled: true,
              },
            },
          }),
      })
      // 2nd server get_captcha -> valid
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            ok: {
              uuid: "cap-123",
              png: "iVBORw0KGgo=",
            },
          }),
      });

    vi.stubGlobal("fetch", fetchMock);
    const config = await getRotatedSignupConfig({ startIndex: 0 });
    expect(config.host).toBe("sh.itjust.works");
    expect(config.captcha?.uuid).toBe("cap-123");
    vi.unstubAllGlobals();
  });

  it("resolves login targets without unnecessary multi-host fanout for explicit handles", () => {
    expect(resolveLoginTargets({ rawIdentifier: "alice@gmail.com" })).toEqual({
      ok: true,
      loginIdentifier: "alice@gmail.com",
      candidateHosts: ["lemmy.world", "sh.itjust.works"],
    });

    expect(
      resolveLoginTargets({ rawIdentifier: "alice@company.com" })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice@company.com",
      candidateHosts: ["lemmy.world", "sh.itjust.works"],
    });

    expect(
      resolveLoginTargets({ rawIdentifier: "alice@lemmy.world" })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice",
      candidateHosts: ["lemmy.world"],
    });

    expect(
      resolveLoginTargets({ rawIdentifier: "@alice@programming.dev" })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice",
      candidateHosts: ["programming.dev"],
    });

    expect(
      resolveLoginTargets({
        rawIdentifier: "alice@gmail.com",
        customHost: "https://lemmy.ml/",
      })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice@gmail.com",
      candidateHosts: ["lemmy.ml"],
    });

    expect(
      resolveLoginTargets({
        rawIdentifier: "alice@gmail.com",
        customHost: "127.0.0.1",
      })
    ).toEqual({
      ok: false,
      error: "Please enter a valid server domain (e.g. lemmy.world).",
    });
  });

  it("handles HTTP 429 HTML responses cleanly and prioritizes rate_limit_error over incorrect_login", async () => {
    expect(
      parseLemmyResponseBody("<!DOCTYPE html><html>429 Too Many Requests</html>", 429)
    ).toEqual({ error: "rate_limit_error" });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ "retry-after": "45" }),
        text: async () => "<!DOCTYPE html><html>Rate limited</html>",
      })
    );

    await expect(
      loginToInstance({
        instanceHost: "lemmy.world",
        usernameOrEmail: "alex@example.com",
        password: "password1234",
      })
    ).rejects.toMatchObject({
      code: "rate_limit_error",
      status: 429,
      retryAfterSeconds: 45,
      message: "Too many sign-in attempts. Please wait 45 seconds and try again.",
    });
    vi.unstubAllGlobals();

    const picked = pickPrioritizedLoginFailure([
      { host: "sh.itjust.works", code: "incorrect_login", message: "Incorrect" },
      { host: "lemmy.world", code: "rate_limit_error", status: 429, message: "Too many" },
    ]);
    expect(picked?.host).toBe("lemmy.world");
    expect(picked?.code).toBe("rate_limit_error");
  });

  it("keeps NSFW off by default during registration, site fetch, and feed reads", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ registration_created: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            my_user: {
              local_user_view: {
                person: { id: 10, name: "alex" },
              },
              follows: [],
            },
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          posts: [
            {
              post: {
                id: 1,
                name: "SFW Post",
                published: "2026-01-01T00:00:00Z",
                nsfw: false,
                featured_local: false,
                featured_community: false,
                locked: false,
                removed: false,
                deleted: false,
              },
              community: {
                id: 1,
                name: "general",
                title: "General",
                nsfw: false,
                actor_id: "https://lemmy.world/c/general",
              },
              creator: { id: 2, name: "user" },
              counts: { score: 5, comments: 1 },
            },
            {
              post: {
                id: 2,
                name: "NSFW Post",
                published: "2026-01-01T00:00:00Z",
                nsfw: true,
                featured_local: false,
                featured_community: false,
                locked: false,
                removed: false,
                deleted: false,
              },
              community: {
                id: 1,
                name: "general",
                title: "General",
                nsfw: false,
                actor_id: "https://lemmy.world/c/general",
              },
              creator: { id: 2, name: "user" },
              counts: { score: 5, comments: 1 },
            },
          ],
        }),
      });

    vi.stubGlobal("fetch", fetchMock);

    await registerOnInstance({
      instanceHost: "lemmy.world",
      username: "alex",
      password: "supersecurepassword",
      passwordVerify: "supersecurepassword",
    });
    const registerBody = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}")
    );
    expect(registerBody.show_nsfw).toBe(false);

    const site = await fetchAuthenticatedUserSite("lemmy.world", "jwt-xyz");
    expect(site.user.showNsfw).toBe(false);

    const feed = await getFeedPosts({ listing: "Popular", sort: "New" });
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("show_nsfw=false");
    expect(feed.posts.map((p) => p.id)).toEqual([1]);

    vi.unstubAllGlobals();
  });

  it("resolves federated communities when creating, editing, deleting posts, uploading images, and loading user profiles", async () => {
    const samplePostView = {
      post: {
        id: 55,
        name: "My New Post",
        body: "Hello **Citrusfeed**",
        creator_id: 10,
        community_id: 77,
        removed: false,
        locked: false,
        published: "2026-01-01T00:00:00Z",
        deleted: false,
        nsfw: false,
        ap_id: "https://sh.itjust.works/post/55",
      },
      creator: {
        id: 10,
        name: "alex",
        display_name: "Alex",
        published: "2025-01-01T00:00:00Z",
        actor_id: "https://sh.itjust.works/u/alex",
      },
      community: {
        id: 77,
        name: "games",
        title: "Games",
        nsfw: false,
        actor_id: "https://lemmy.world/c/games",
      },
      counts: {
        post_id: 55,
        comments: 0,
        score: 1,
        upvotes: 1,
        downvotes: 0,
        published: "2026-01-01T00:00:00Z",
      },
    };

    const fetchMock = vi
      .fn()
      // 1. createPostOnInstance -> community?name=games@lemmy.world fails, falls back to resolve_object
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: "couldnt_find_community" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            community: {
              community: {
                id: 77,
                name: "games",
                title: "Games",
                nsfw: false,
                actor_id: "https://lemmy.world/c/games",
              },
            },
          }),
      })
      // 3. POST /api/v3/post
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ post_view: samplePostView }),
      })
      // 4. PUT /api/v3/post (same sourceHost sh.itjust.works, no resolve_object needed)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            post_view: {
              ...samplePostView,
              post: { ...samplePostView.post, name: "Edited Post Title" },
            },
          }),
      })
      // 5. POST /api/v3/post/delete
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            post_view: {
              ...samplePostView,
              post: { ...samplePostView.post, deleted: true },
            },
          }),
      })
      // 6. POST /pictrs/image
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            msg: "ok",
            files: [{ file: "photo123.webp", delete_token: "del-1" }],
          }),
      })
      // 7. GET /api/v3/user
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          person_view: {
            person: samplePostView.creator,
            counts: { person_id: 10, post_count: 1, comment_count: 0 },
          },
          posts: [
            samplePostView,
            {
              ...samplePostView,
              post: { ...samplePostView.post, id: 56, nsfw: true },
            },
          ],
          comments: [],
        }),
      });

    vi.stubGlobal("fetch", fetchMock);

    const created = await createPostOnInstance({
      instanceHost: "sh.itjust.works",
      jwt: "jwt-1",
      lemmyName: "games@lemmy.world",
      title: "My New Post",
      body: "Hello **Citrusfeed**",
      nsfw: false,
    });
    expect(created.id).toBe(55);
    expect(created.title).toBe("My New Post");
    const createBody = JSON.parse(
      String(fetchMock.mock.calls[2]?.[1]?.body ?? "{}")
    );
    expect(createBody.community_id).toBe(77);

    const edited = await editPostOnInstance({
      instanceHost: "sh.itjust.works",
      jwt: "jwt-1",
      postId: 55,
      title: "Edited Post Title",
      body: "Updated",
      sourceHost: "sh.itjust.works",
    });
    expect(edited.title).toBe("Edited Post Title");

    await expect(
      deletePostOnInstance({
        instanceHost: "sh.itjust.works",
        jwt: "jwt-1",
        postId: 55,
        sourceHost: "sh.itjust.works",
      })
    ).resolves.toBeUndefined();

    const uploaded = await uploadImageToInstance({
      instanceHost: "sh.itjust.works",
      jwt: "jwt-1",
      file: new Blob(["fake-image"], { type: "image/webp" }),
      filename: "photo.webp",
    });
    expect(uploaded.url).toBe("https://sh.itjust.works/pictrs/image/photo123.webp");

    const profile = await getUserProfile({
      slug: "alex~sh.itjust.works",
      includeNsfw: false,
    });
    expect(profile.person.fullHandle).toBe("alex@sh.itjust.works");
    expect(profile.posts.map((p) => p.id)).toEqual([55]);

    vi.unstubAllGlobals();
  });

  it("does not serve stale cached comment votes in getPostDetail and resolves cross-instance posts via home host", async () => {
    const basePostRes = () => ({
      ok: true,
      status: 200,
      json: async () => ({
        post_view: {
          post: {
            id: 900,
            name: "Cross-instance post",
            published: "2026-01-01T00:00:00Z",
            removed: false,
            locked: false,
            deleted: false,
            nsfw: false,
            ap_id: "https://lemmy.world/post/700",
          },
          creator: { id: 1, name: "author", actor_id: "https://lemmy.world/u/author" },
          community: {
            id: 2,
            name: "tech",
            title: "Tech",
            nsfw: false,
            actor_id: "https://lemmy.world/c/tech",
          },
          counts: { post_id: 900, comments: 1, score: 10, upvotes: 10, downvotes: 0, published: "2026-01-01T00:00:00Z" },
        },
        community_view: {
          community: {
            id: 2,
            name: "tech",
            title: "Tech",
            nsfw: false,
            actor_id: "https://lemmy.world/c/tech",
          },
          counts: { community_id: 2, subscribers: 100, posts: 10, comments: 20 },
        },
      }),
    });

    const commentsRes = (score: number, myVote: number) => ({
      ok: true,
      status: 200,
      json: async () => ({
        comments: [
          {
            comment: {
              id: 300,
              creator_id: 2,
              post_id: 900,
              content: "Hello",
              removed: false,
              deleted: false,
              published: "2026-01-01T00:01:00Z",
              ap_id: "https://lemmy.world/comment/300",
              path: "0.300",
            },
            creator: { id: 2, name: "commenter", actor_id: "https://lemmy.world/u/commenter" },
            my_vote: myVote,
            counts: { comment_id: 300, score, upvotes: score, downvotes: 0, published: "2026-01-01T00:01:00Z", child_count: 0 },
          },
        ],
      }),
    });

    const fetchMock = vi
      .fn()
      // 1st getPostDetail (id=700 fails on sh.itjust.works, resolves via gateway ap_id -> local 900)
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce(basePostRes())
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ post: { post: { id: 900 } } }),
      })
      .mockResolvedValueOnce(basePostRes())
      .mockResolvedValueOnce(commentsRes(5, 0))
      // 2nd getPostDetail (id=900 directly on sh.itjust.works must NOT use stale cache)
      .mockResolvedValueOnce(basePostRes())
      .mockResolvedValueOnce(commentsRes(6, 1));

    vi.stubGlobal("fetch", fetchMock);

    const first = await getPostDetail({
      postId: 700,
      auth: { jwt: "jwt-home", instanceHost: "sh.itjust.works" },
    });
    expect(first.post.id).toBe(900);
    expect(first.comments[0]?.score).toBe(5);
    expect(first.comments[0]?.myVote).toBe(0);

    const second = await getPostDetail({
      postId: 900,
      auth: { jwt: "jwt-home", instanceHost: "sh.itjust.works" },
    });
    expect(second.comments[0]?.score).toBe(6);
    expect(second.comments[0]?.myVote).toBe(1);

    const updatedTree = updateCommentVoteInTree(
      first.comments,
      { id: 300 },
      6,
      1
    );
    expect(updatedTree[0]?.score).toBe(6);
    expect(updatedTree[0]?.myVote).toBe(1);

    vi.unstubAllGlobals();
  });

  it("queries TopAll, Active, and New in searchAll and keeps all unique related communities", async () => {
    const makeComm = (
      id: number,
      name: string,
      subscribers: number,
      activeMonth: number
    ) => ({
      community: {
        id,
        name,
        title: name,
        nsfw: false,
        removed: false,
        deleted: false,
        actor_id: `https://lemmy.world/c/${name}`,
      },
      counts: {
        community_id: id,
        subscribers,
        posts: 5,
        comments: 1,
        users_active_week: activeMonth > 0 ? 5 : 0,
        users_active_month: activeMonth,
        users_active_half_year: activeMonth,
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("sort=TopAll")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            communities: [makeComm(1, "music", 5000, 120)],
          }),
        } as Response;
      }
      if (url.includes("sort=Active")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            communities: [makeComm(2, "indiemusic", 400, 25)],
          }),
        } as Response;
      }
      if (url.includes("sort=New")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            communities: [makeComm(3, "ambientmusic", 15, 5)],
          }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await searchAll({
      query: "music",
      mode: "communities",
      includeNsfw: false,
    });

    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls.some((u) => u.includes("sort=TopAll"))).toBe(true);
    expect(calledUrls.some((u) => u.includes("sort=Active"))).toBe(true);
    expect(calledUrls.some((u) => u.includes("sort=New"))).toBe(true);
    expect(res.communities.map((c) => c.name)).toEqual([
      "music",
      "indiemusic",
      "ambientmusic",
    ]);

    vi.unstubAllGlobals();
  });

  it("parses Web request session cookies and serves /api/lemmy/auth/me without Next.js runtime", async () => {
    const { setCookies } = buildSetSessionCookieHeaders({
      jwt: "jwt-web-1",
      instanceHost: "lemmy.world",
      username: "alex",
      userId: 77,
      showNsfw: false,
    });
    expect(setCookies).toHaveLength(2);
    const cookieVal = setCookies[0].split(";")[0];
    const parsedMap = parseCookieHeader(`${cookieVal}; extra=abc%201`);
    expect(parsedMap.extra).toBe("abc 1");

    const req = new Request("https://citrusfeed.example.com/api/lemmy/auth/me", {
      headers: { cookie: cookieVal },
    });
    const session = getSessionFromRequest(req);
    expect(session?.username).toBe("alex");
    expect(session?.instanceHost).toBe("lemmy.world");
    expect(session?.userId).toBe(77);

    const cleared = buildClearSessionCookieHeaders();
    expect(cleared.every((c) => c.includes("Max-Age=0"))).toBe(true);

    const anonReq = new Request(
      "https://citrusfeed.example.com/api/lemmy/auth/me"
    );
    const anonRes = await handleLemmyApiRequest(
      anonReq,
      new URL(anonReq.url)
    );
    expect(anonRes?.status).toBe(200);
    expect(await anonRes?.json()).toEqual({
      user: null,
      subscribedCommunities: [],
    });
    expect(SESSION_COOKIE_NAME).toBe("citrusfeed_session");
  });

  it("retries once on transient upstream 502/network error without retrying 404", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ posts: [] }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

    vi.stubGlobal("fetch", fetchMock);

    const recovered = await getFeedPosts({
      communitySlug: "retry_test_comm",
      sort: "Hot",
    });
    expect(recovered.posts).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(
      getFeedPosts({
        communitySlug: "missing_comm_404",
        sort: "Hot",
      })
    ).rejects.toThrow("Upstream API returned 404");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.unstubAllGlobals();
  });

  it("authenticates PieFed users via /api/alpha/user/login & /api/alpha/site and persists platform in session", async () => {
    const token = encryptSession({
      jwt: "pf-jwt-1",
      instanceHost: "piefed.social",
      username: "rimu",
      userId: 1,
      platform: "piefed",
      expiresAt: Date.now() + 60_000,
    });
    expect(decryptSession(token)?.platform).toBe("piefed");

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://piefed.social/api/alpha/user/login") {
        expect(JSON.parse(String(init?.body))).toEqual({
          username: "alice",
          password: "secret",
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify({ jwt: "pf-jwt-live" }),
        } as Response;
      }
      if (url === "https://piefed.social/api/alpha/site") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              version: "1.0",
              admins: [],
              site: { actor_id: "https://piefed.social", name: "PieFed Social" },
              my_user: {
                local_user_view: {
                  person: {
                    id: 42,
                    user_name: "alice",
                    title: "Alice",
                    actor_id: "https://piefed.social/u/alice",
                    banned: false,
                    bot: false,
                    deleted: false,
                    instance_id: 1,
                    local: true,
                  },
                  local_user: {
                    show_nsfw: true,
                    show_nsfl: false,
                    show_read_posts: true,
                    show_scores: true,
                    default_listing_type: "Subscribed",
                    default_comment_sort_type: "Top",
                  },
                  counts: { person_id: 42, post_count: 2, comment_count: 5 },
                },
                follows: [
                  {
                    community: {
                      id: 127,
                      name: "piefed_meta",
                      title: "PieFed Meta",
                      actor_id: "https://piefed.social/c/piefed_meta",
                      ap_domain: "piefed.social",
                      nsfw: false,
                      local: true,
                      deleted: false,
                      hidden: false,
                      removed: false,
                      restricted_to_mods: false,
                      published: "2024-01-01T00:00:00Z",
                    },
                    follower: {
                      id: 42,
                      user_name: "alice",
                      actor_id: "https://piefed.social/u/alice",
                      banned: false,
                      bot: false,
                      deleted: false,
                      instance_id: 1,
                      local: true,
                    },
                  },
                ],
              },
            }),
        } as Response;
      }
      throw new Error(`Unexpected PieFed URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const loginRes = await loginToInstance({
      instanceHost: "piefed.social",
      usernameOrEmail: "alice@piefed.social",
      password: "secret",
      platform: "piefed",
    });

    expect(loginRes.jwt).toBe("pf-jwt-live");
    expect(loginRes.user.platform).toBe("piefed");
    expect(loginRes.user.fullHandle).toBe("alice@piefed.social");
    expect(loginRes.subscribedCommunities[0].slug).toBe("piefed_meta~piefed.social");

    const targets = resolveLoginTargets({
      rawIdentifier: "alice",
      platform: "piefed",
    });
    expect(targets).toEqual({
      ok: true,
      loginIdentifier: "alice",
      candidateHosts: ["piefed.social"],
      platform: "piefed",
    });

    vi.unstubAllGlobals();
  });

  it("supports PieFed votes, comments, follows, settings, and image uploads via /api/alpha/*", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://piefed.social/api/alpha/post/like") {
        expect(JSON.parse(String(init?.body))).toEqual({ post_id: 50, score: 1 });
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              post_view: {
                post: { id: 50 },
                counts: { score: 99 },
                my_vote: 1,
              },
            }),
        } as Response;
      }
      if (url === "https://piefed.social/api/alpha/comment" && init?.method === "POST") {
        expect(JSON.parse(String(init?.body))).toEqual({
          post_id: 50,
          body: "Hello PieFed",
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              comment_view: {
                comment: {
                  id: 901,
                  user_id: 42,
                  post_id: 50,
                  body: "Hello PieFed",
                  path: "0.901",
                  ap_id: "https://piefed.social/comment/901",
                  local: true,
                  deleted: false,
                  removed: false,
                  language_id: 1,
                  published: "2026-12-17T12:00:00Z",
                },
                creator: {
                  id: 42,
                  user_name: "alice",
                  actor_id: "https://piefed.social/u/alice",
                  banned: false,
                  bot: false,
                  deleted: false,
                  instance_id: 1,
                  local: true,
                },
                community: {
                  id: 127,
                  name: "piefed_meta",
                  title: "PieFed Meta",
                  actor_id: "https://piefed.social/c/piefed_meta",
                  nsfw: false,
                  local: true,
                  deleted: false,
                  hidden: false,
                  removed: false,
                  restricted_to_mods: false,
                  published: "2024-01-01T00:00:00Z",
                },
                counts: {
                  comment_id: 901,
                  child_count: 0,
                  score: 1,
                  upvotes: 1,
                  downvotes: 0,
                  published: "2026-12-17T12:00:00Z",
                },
                my_vote: 1,
                saved: false,
                subscribed: "NotSubscribed",
                creator_is_admin: false,
                creator_is_moderator: false,
                creator_banned_from_community: false,
                creator_blocked: false,
              },
            }),
        } as Response;
      }
      if (url.startsWith("https://piefed.social/api/alpha/community?name=")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              community_view: {
                community: {
                  id: 127,
                  name: "piefed_meta",
                  title: "PieFed Meta",
                  actor_id: "https://piefed.social/c/piefed_meta",
                  ap_domain: "piefed.social",
                  nsfw: false,
                  local: true,
                  deleted: false,
                  hidden: false,
                  removed: false,
                  restricted_to_mods: false,
                  published: "2024-01-01T00:00:00Z",
                },
              },
            }),
        } as Response;
      }
      if (url === "https://piefed.social/api/alpha/community/follow") {
        expect(JSON.parse(String(init?.body))).toEqual({
          community_id: 127,
          follow: true,
        });
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              community_view: {
                community: {
                  id: 127,
                  name: "piefed_meta",
                  title: "PieFed Meta",
                  actor_id: "https://piefed.social/c/piefed_meta",
                  ap_domain: "piefed.social",
                  nsfw: false,
                  local: true,
                  deleted: false,
                  hidden: false,
                  removed: false,
                  restricted_to_mods: false,
                  published: "2024-01-01T00:00:00Z",
                },
              },
            }),
        } as Response;
      }
      if (url === "https://piefed.social/api/alpha/user/save_user_settings") {
        expect(init?.method).toBe("PUT");
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify({ my_user: {} }),
        } as Response;
      }
      if (url === "https://piefed.social/api/alpha/site") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              version: "1.0",
              admins: [],
              site: { actor_id: "https://piefed.social", name: "PieFed Social" },
              my_user: {
                local_user_view: {
                  person: {
                    id: 42,
                    user_name: "alice",
                    actor_id: "https://piefed.social/u/alice",
                    banned: false,
                    bot: false,
                    deleted: false,
                    instance_id: 1,
                    local: true,
                  },
                  local_user: { show_nsfw: true, show_nsfl: false },
                  counts: { person_id: 42, post_count: 0, comment_count: 0 },
                },
                follows: [],
              },
            }),
        } as Response;
      }
      if (url === "https://piefed.social/api/alpha/upload/image") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({
            url: "https://media.piefed.social/uploaded.png",
          }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const vote = await voteOnInstance({
      instanceHost: "piefed.social",
      jwt: "pf-jwt-2",
      kind: "post",
      id: 50,
      score: 1,
      platform: "piefed",
    });
    expect(vote).toEqual({ id: 50, score: 99, myVote: 1 });

    const comment = await createCommentOnInstance({
      instanceHost: "piefed.social",
      jwt: "pf-jwt-2",
      postId: 50,
      content: "Hello PieFed",
      platform: "piefed",
    });
    expect(comment.id).toBe(901);
    expect(comment.content).toBe("Hello PieFed");

    const followed = await followCommunityOnInstance({
      instanceHost: "piefed.social",
      jwt: "pf-jwt-2",
      lemmyName: "piefed_meta",
      follow: true,
      platform: "piefed",
    });
    expect(followed.slug).toBe("piefed_meta~piefed.social");

    const updatedSettings = await updateUserNsfwSettings({
      instanceHost: "piefed.social",
      jwt: "pf-jwt-2",
      showNsfw: true,
      platform: "piefed",
    });
    expect(updatedSettings.user.showNsfw).toBe(true);

    const uploadRes = await uploadImageToInstance({
      instanceHost: "piefed.social",
      jwt: "pf-jwt-2",
      file: new Blob(["img"], { type: "image/png" }),
      filename: "shot.png",
      platform: "piefed",
    });
    expect(uploadRes.url).toBe("https://media.piefed.social/uploaded.png");

    vi.unstubAllGlobals();
  });

  it("lets Lemmy users search piefed.social directly and view unfederated PieFed posts via ?host=", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://piefed.social/api/alpha/community/list")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              communities: [
                {
                  community: {
                    id: 127,
                    name: "piefed_meta",
                    title: "PieFed Meta",
                    actor_id: "https://piefed.social/c/piefed_meta",
                    ap_domain: "piefed.social",
                    nsfw: false,
                    local: true,
                    deleted: false,
                    hidden: false,
                    removed: false,
                    restricted_to_mods: false,
                    published: "2024-01-01T00:00:00Z",
                  },
                  counts: {
                    id: 127,
                    post_count: 500,
                    post_reply_count: 1000,
                    subscriptions_count: 900,
                    total_subscriptions_count: 900,
                    active_weekly: 80,
                    published: "2024-01-01T00:00:00Z",
                  },
                  subscribed: "NotSubscribed",
                },
              ],
            }),
        } as Response;
      }
      if (url.startsWith("https://piefed.social/api/alpha/post/list")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              posts: [
                {
                  post: {
                    id: 888,
                    user_id: 1,
                    community_id: 127,
                    title: "Live from PieFed Social",
                    ap_id: "https://piefed.social/post/888",
                    local: true,
                    deleted: false,
                    removed: false,
                    locked: false,
                    nsfw: false,
                    sticky: false,
                    language_id: 1,
                    published: "2026-12-17T12:00:00Z",
                  },
                  creator: {
                    id: 1,
                    user_name: "rimu",
                    actor_id: "https://piefed.social/u/rimu",
                    banned: false,
                    bot: false,
                    deleted: false,
                    instance_id: 1,
                    local: true,
                  },
                  community: {
                    id: 127,
                    name: "piefed_meta",
                    title: "PieFed Meta",
                    actor_id: "https://piefed.social/c/piefed_meta",
                    ap_domain: "piefed.social",
                    nsfw: false,
                    local: true,
                    deleted: false,
                    hidden: false,
                    removed: false,
                    restricted_to_mods: false,
                    published: "2024-01-01T00:00:00Z",
                  },
                  counts: {
                    post_id: 888,
                    comments: 2,
                    score: 18,
                    upvotes: 18,
                    downvotes: 0,
                    published: "2026-12-17T12:00:00Z",
                    newest_comment_time: "2026-12-17T12:00:00Z",
                    cross_posts: 0,
                  },
                  saved: false,
                  read: false,
                  hidden: false,
                  subscribed: "NotSubscribed",
                  banned_from_community: false,
                  creator_banned_from_community: false,
                  creator_is_admin: true,
                  creator_is_moderator: false,
                  unread_comments: 0,
                },
              ],
            }),
        } as Response;
      }
      if (url.startsWith("https://lemmy.zip/api/v3/resolve_object")) {
        return { ok: false, status: 404, json: async () => ({}) } as Response;
      }
      if (url === "https://piefed.social/api/alpha/post?id=888") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({
              post_view: {
                post: {
                  id: 888,
                  user_id: 1,
                  community_id: 127,
                  title: "Live from PieFed Social",
                  ap_id: "https://piefed.social/post/888",
                  local: true,
                  deleted: false,
                  removed: false,
                  locked: false,
                  nsfw: false,
                  sticky: false,
                  language_id: 1,
                  published: "2026-12-17T12:00:00Z",
                },
                creator: {
                  id: 1,
                  user_name: "rimu",
                  actor_id: "https://piefed.social/u/rimu",
                  banned: false,
                  bot: false,
                  deleted: false,
                  instance_id: 1,
                  local: true,
                },
                community: {
                  id: 127,
                  name: "piefed_meta",
                  title: "PieFed Meta",
                  actor_id: "https://piefed.social/c/piefed_meta",
                  ap_domain: "piefed.social",
                  nsfw: false,
                  local: true,
                  deleted: false,
                  hidden: false,
                  removed: false,
                  restricted_to_mods: false,
                  published: "2024-01-01T00:00:00Z",
                },
                counts: {
                  post_id: 888,
                  comments: 0,
                  score: 18,
                  upvotes: 18,
                  downvotes: 0,
                  published: "2026-12-17T12:00:00Z",
                  newest_comment_time: "2026-12-17T12:00:00Z",
                  cross_posts: 0,
                },
                saved: false,
                read: false,
                hidden: false,
                subscribed: "NotSubscribed",
                banned_from_community: false,
                creator_banned_from_community: false,
                creator_is_admin: true,
                creator_is_moderator: false,
                unread_comments: 0,
              },
            }),
        } as Response;
      }
      if (url.startsWith("https://piefed.social/api/alpha/post/replies?post_id=888")) {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          text: async () => JSON.stringify({ comments: [] }),
        } as Response;
      }
      if (url.includes("lemmy.zip/api/v3/search")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ communities: [], posts: [] }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const searchRes = await searchAll({
      query: "piefed.social",
      mode: "all",
      auth: { jwt: "lemmy-jwt", instanceHost: "lemmy.zip", platform: "lemmy" },
    });
    expect(searchRes.communities[0].slug).toBe("piefed_meta~piefed.social");
    expect(searchRes.posts[0].sourceHost).toBe("piefed.social");
    expect(searchRes.posts[0].title).toBe("Live from PieFed Social");

    const detail = await getPostDetail({
      postId: 888,
      host: "piefed.social",
      apId: "https://piefed.social/post/888",
      auth: { jwt: "lemmy-jwt", instanceHost: "lemmy.zip", platform: "lemmy" },
    });
    expect(detail.post.title).toBe("Live from PieFed Social");
    expect(detail.community.slug).toBe("piefed_meta~piefed.social");

    const req = new Request(
      "https://citrusfeed.example.com/api/lemmy/post?id=888&host=piefed.social&ap=https%3A%2F%2Fpiefed.social%2Fpost%2F888"
    );
    const workerRes = await handleLemmyApiRequest(req, new URL(req.url));
    expect(workerRes?.status).toBe(200);
    const workerJson = (await workerRes?.json()) as { post: { title: string } };
    expect(workerJson.post.title).toBe("Live from PieFed Social");

    vi.unstubAllGlobals();
  });

  it("filters dormant PieFed communities and dynamically discovers custom PieFed domains in searchAll", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://customforum.org/api/alpha/site") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: "1.0",
            site: { actor_id: "https://customforum.org", name: "Custom Forum" },
          }),
        } as Response;
      }
      if (url === "https://customforum.org/api/v3/site") {
        return { ok: false, status: 404, json: async () => ({}) } as Response;
      }
      if (url.startsWith("https://customforum.org/api/alpha/community/list")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              communities: [
                {
                  community: {
                    id: 1,
                    name: "active_hub",
                    title: "Active Hub",
                    actor_id: "https://customforum.org/c/active_hub",
                    ap_domain: "customforum.org",
                    nsfw: false,
                    local: true,
                    deleted: false,
                    hidden: false,
                    removed: false,
                    restricted_to_mods: false,
                    published: "2024-01-01T00:00:00Z",
                  },
                  counts: {
                    id: 1,
                    post_count: 240,
                    post_reply_count: 500,
                    subscriptions_count: 18,
                    total_subscriptions_count: 620,
                    active_weekly: 45,
                    active_monthly: 120,
                    active_6monthly: 300,
                    published: "2024-01-01T00:00:00Z",
                  },
                  subscribed: "NotSubscribed",
                },
                {
                  community: {
                    id: 2,
                    name: "dead_room",
                    title: "Dead Room",
                    actor_id: "https://customforum.org/c/dead_room",
                    ap_domain: "customforum.org",
                    nsfw: false,
                    local: true,
                    deleted: false,
                    hidden: false,
                    removed: false,
                    restricted_to_mods: false,
                    published: "2024-01-01T00:00:00Z",
                  },
                  counts: {
                    id: 2,
                    post_count: 1,
                    post_reply_count: 0,
                    subscriptions_count: 50,
                    total_subscriptions_count: 50,
                    active_weekly: 0,
                    active_monthly: 0,
                    active_6monthly: 1,
                    published: "2024-01-01T00:00:00Z",
                  },
                  subscribed: "NotSubscribed",
                },
              ],
            }),
        } as Response;
      }
      if (url.startsWith("https://customforum.org/api/alpha/post/list")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ posts: [] }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await searchAll({ query: "customforum.org", mode: "all" });
    expect(res.communities).toHaveLength(1);
    expect(res.communities[0].slug).toBe("active_hub~customforum.org");
    expect(res.communities[0].subscribers).toBe(620);

    vi.unstubAllGlobals();
  });

  it("filters 0-1 active/mo dormant communities and prefers active PieFed clones when searching history", async () => {
    const lemmyComm = (
      id: number,
      name: string,
      host: string,
      subscribers: number,
      posts: number,
      activeMonth: number
    ) => ({
      community: {
        id,
        name,
        title: name,
        nsfw: false,
        removed: false,
        deleted: false,
        actor_id: `https://${host}/c/${name}`,
      },
      counts: {
        community_id: id,
        subscribers,
        posts,
        comments: 10,
        users_active_week: activeMonth > 1 ? 10 : activeMonth,
        users_active_month: activeMonth,
        users_active_half_year: Math.max(activeMonth, 5),
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("sort=TopAll")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            communities: [
              lemmyComm(1, "historyporn", "lemmy.world", 7670, 1383, 1),
              lemmyComm(2, "history", "lemmy.world", 7530, 733, 321),
              lemmyComm(3, "historyruins", "lemmy.world", 2455, 426, 3),
              lemmyComm(4, "historyruins", "piefed.social", 1182, 729, 670),
            ],
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ communities: [] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await searchAll({ query: "history", mode: "communities" });
    expect(res.communities.map((c) => c.slug)).toEqual([
      "history",
      "historyruins~piefed.social",
    ]);

    vi.unstubAllGlobals();
  });
});
