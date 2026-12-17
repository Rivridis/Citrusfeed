import { describe, expect, it } from "vitest";
import {
  buildCommentTree,
  dedupeCommunitiesByName,
  detectPostMedia,
  formatAuthorHandle,
  formatCommunityHandle,
  formatCompactNumber,
  normalizePost,
  normalizeSingleComment,
  normalizeVote,
  parseCommunitySearchQuery,
  rankSearchCommunities,
  resolveCommunityParam,
  resolveInAppHref,
  stripDomain,
  toCommunitySlug,
} from "../normalizers";
import type {
  CleanCommunity,
  RawLemmyCommentView,
  RawLemmyPostView,
} from "../types";
import {
  normalizePieFedCommunity,
  normalizePieFedPost,
  normalizePieFedReplies,
  normalizePieFedUserProfile,
} from "@/lib/piefed/normalizers";
import type { PieFedPostView } from "@/lib/piefed/types";

describe("Lemmy domain stripping and handles", () => {
  it("strips @domain.tld and leading prefixes cleanly", () => {
    expect(stripDomain("!gaming@lemmy.world")).toBe("gaming");
    expect(stripDomain("@alex@lemmy.ml")).toBe("alex");
    expect(stripDomain("technology")).toBe("technology");
  });

  it("formats clean c/ community and username handles without domain clutter", () => {
    expect(formatCommunityHandle("!gaming@lemmy.world")).toBe("c/gaming");
    expect(formatAuthorHandle("@alex@programming.dev")).toBe("alex");
  });

  it("maps curated and non-default communities to collision-safe slugs", () => {
    expect(
      toCommunitySlug({
        name: "memes",
        actor_id: "https://lemmy.ml/c/memes",
      })
    ).toBe("memes");

    expect(
      toCommunitySlug({
        name: "customsub",
        actor_id: "https://sh.itjust.works/c/customsub",
      })
    ).toBe("customsub~sh.itjust.works");

    expect(resolveCommunityParam("memes")).toBe("memes@lemmy.ml");
    expect(resolveCommunityParam("customsub~sh.itjust.works")).toBe(
      "customsub@sh.itjust.works"
    );
  });
});

describe("detectPostMedia and normalizePost", () => {
  const basePost: RawLemmyPostView = {
    post: {
      id: 42,
      name: "Great landscape shot",
      creator_id: 10,
      community_id: 20,
      removed: false,
      locked: false,
      published: "2026-01-01T12:00:00Z",
      deleted: false,
      nsfw: false,
      ap_id: "https://lemmy.world/post/42",
    },
    creator: {
      id: 10,
      name: "shutterbug",
      published: "2025-01-01T00:00:00Z",
      actor_id: "https://lemmy.ml/u/shutterbug",
    },
    community: {
      id: 20,
      name: "photography",
      title: "Photography",
      published: "2024-01-01T00:00:00Z",
      nsfw: false,
      actor_id: "https://lemmy.world/c/photography",
    },
    counts: {
      post_id: 42,
      comments: 15,
      score: 1420,
      upvotes: 1450,
      downvotes: 30,
      published: "2026-01-01T12:00:00Z",
    },
  };

  it("detects images, galleries, YouTube videos, and external links", () => {
    const imgMedia = detectPostMedia({
      ...basePost,
      post: { ...basePost.post, url: "https://cdn.example.com/photo.jpg" },
    });
    expect(imgMedia.kind).toBe("image");
    expect(imgMedia.images).toEqual(["https://cdn.example.com/photo.jpg"]);

    const galleryMedia = detectPostMedia({
      ...basePost,
      post: {
        ...basePost.post,
        url: "https://cdn.example.com/1.png",
        body: "![two](https://cdn.example.com/2.png)",
      },
    });
    expect(galleryMedia.kind).toBe("gallery");
    expect(galleryMedia.images).toHaveLength(2);

    const ytMedia = detectPostMedia({
      ...basePost,
      post: { ...basePost.post, url: "https://youtu.be/dQw4w9WgXcQ" },
    });
    expect(ytMedia.kind).toBe("video");
    expect(ytMedia.videoEmbedUrl).toContain("youtube-nocookie.com/embed/");

    const linkMedia = detectPostMedia({
      ...basePost,
      post: { ...basePost.post, url: "https://www.arstechnica.com/article" },
    });
    expect(linkMedia.kind).toBe("link");
    expect(linkMedia.domain).toBe("arstechnica.com");

    // Link post carrying image_details for its OG thumbnail must remain a link, never an image
    const articleWithThumb = detectPostMedia({
      ...basePost,
      post: {
        ...basePost.post,
        url: "https://www.ipsos.com/en-us/poll",
        url_content_type: "text/html; charset=utf-8",
        embed_title: "Ipsos Poll",
      },
      image_details: {
        link: "https://lemmy.world/pictrs/image/thumb.jpeg",
        width: 512,
        height: 418,
        content_type: "image/jpeg",
      },
    });
    expect(articleWithThumb.kind).toBe("link");
    expect(articleWithThumb.thumbnailUrl).toBe(
      "https://lemmy.world/pictrs/image/thumb.jpeg"
    );
  });

  it("normalizes PostView cleanly without exposing @domain or cross-post jargon", () => {
    const normalized = normalizePost({
      ...basePost,
      post: {
        ...basePost.post,
        body: "cross-posted from: https://feddit.online/c/tech@feddit.online/p/123\n\nActual summary text.",
      },
    });
    expect(normalized.community.handle).toBe("c/photography");
    expect(normalized.author.handle).toBe("shutterbug");
    expect(normalized.body).toBe("Actual summary text.");
    expect(formatCompactNumber(normalized.score)).toBe("1.4k");
  });
});

describe("buildCommentTree", () => {
  const makeComment = (
    id: number,
    path: string,
    content: string
  ): RawLemmyCommentView => ({
    comment: {
      id,
      creator_id: id * 10,
      post_id: 99,
      content,
      removed: false,
      published: "2026-01-01T12:00:00Z",
      deleted: false,
      ap_id: `https://lemmy.world/comment/${id}`,
      path,
    },
    creator: {
      id: id * 10,
      name: `user${id}`,
      published: "2025-01-01T00:00:00Z",
      actor_id: `https://lemmy.world/u/user${id}`,
    },
    counts: {
      comment_id: id,
      score: 10 + id,
      upvotes: 10 + id,
      downvotes: 0,
      published: "2026-01-01T12:00:00Z",
      child_count: 0,
    },
  });

  it("reconstructs multi-level nested comment trees from ltree paths", () => {
    const flat = [
      makeComment(1, "0.1", "Root 1"),
      makeComment(2, "0.1.2", "Child of 1"),
      makeComment(3, "0.1.2.3", "Grandchild of 2"),
      makeComment(4, "0.4", "Root 2"),
    ];

    const tree = buildCommentTree(flat);
    expect(tree).toHaveLength(2);
    expect(tree[0].id).toBe(1);
    expect(tree[0].depth).toBe(0);
    expect(tree[0].children[0].id).toBe(2);
    expect(tree[0].children[0].depth).toBe(1);
    expect(tree[0].children[0].children[0].id).toBe(3);
    expect(tree[0].children[0].children[0].depth).toBe(2);
    expect(tree[1].id).toBe(4);
  });

  it("attaches to nearest loaded ancestor if intermediate parent is missing", () => {
    const flat = [
      makeComment(1, "0.1", "Root 1"),
      makeComment(3, "0.1.999.3", "Orphan child attached to Root 1"),
    ];
    const tree = buildCommentTree(flat);
    expect(tree).toHaveLength(1);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].id).toBe(3);
    expect(tree[0].children[0].depth).toBe(1);
  });
});

describe("dedupeCommunitiesByName", () => {
  const makeCommunity = (
    name: string,
    subscribers: number,
    host: string
  ): CleanCommunity => ({
    id: subscribers,
    slug: `${name}~${host}`,
    handle: `c/${name}`,
    name,
    title: name,
    nsfw: false,
    subscribers,
    postsCount: 100,
    sourceAddress: `!${name}@${host}`,
  });

  it("hides duplicate communities with lower member counts", () => {
    const input = [
      makeCommunity("technology", 43_000, "lemmy.ml"),
      makeCommunity("technology", 90_900, "lemmy.world"),
      makeCommunity("technology", 7_600, "lemmy.zip"),
      makeCommunity("books", 14_500, "lemmy.ml"),
      makeCommunity("books", 9_000, "lemmy.world"),
    ];

    const deduped = dedupeCommunitiesByName(input);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].subscribers).toBe(90_900);
    expect(deduped[0].sourceAddress).toBe("!technology@lemmy.world");
    expect(deduped[1].subscribers).toBe(14_500);
    expect(deduped[1].sourceAddress).toBe("!books@lemmy.ml");
  });

  it("prefers active communities over dormant ones with stale subscriber counts", () => {
    const dormant = {
      ...makeCommunity("beauty_shots", 15_000, "lemmynsfw.com"),
      activeWeek: 0,
      activeMonth: 0,
      activeHalfYear: 0,
    };
    const active = {
      ...makeCommunity("beauty_shots", 2_500, "fedinsfw.app"),
      activeWeek: 40,
      activeMonth: 180,
      activeHalfYear: 500,
    };

    const deduped = dedupeCommunitiesByName([dormant, active]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].sourceAddress).toBe("!beauty_shots@fedinsfw.app");
  });
});

describe("parseCommunitySearchQuery", () => {
  it("parses power-user !name@host, c/name@host, URL, and c/name formats", () => {
    expect(parseCommunitySearchQuery("!biscuits@feddit.uk")).toEqual({
      name: "biscuits",
      host: "feddit.uk",
    });
    expect(parseCommunitySearchQuery("biscuits@feddit.uk")).toEqual({
      name: "biscuits",
      host: "feddit.uk",
    });
    expect(parseCommunitySearchQuery("c/biscuits@FEDDIT.UK")).toEqual({
      name: "biscuits",
      host: "feddit.uk",
    });
    expect(
      parseCommunitySearchQuery("https://feddit.uk/c/biscuits?sort=Hot")
    ).toEqual({
      name: "biscuits",
      host: "feddit.uk",
    });
    expect(parseCommunitySearchQuery("c/biscuits")).toEqual({
      name: "biscuits",
    });
    expect(parseCommunitySearchQuery("!biscuits")).toEqual({
      name: "biscuits",
    });
  });

  it("ignores normal keyword searches", () => {
    expect(parseCommunitySearchQuery("biscuits")).toBeNull();
    expect(parseCommunitySearchQuery("chocolate biscuits recipe")).toBeNull();
  });
});

describe("rankSearchCommunities", () => {
  const makeItem = (
    name: string,
    slug: string,
    subscribers: number,
    activeMonth = 10
  ): CleanCommunity => ({
    id: subscribers,
    slug,
    handle: `c/${name}`,
    name,
    title: name,
    nsfw: false,
    subscribers,
    postsCount: 50,
    activeMonth,
    sourceAddress: `!${name}@lemmy.world`,
  });

  it("prioritizes direct slug, exact name match, then prefix match with activity", () => {
    const items = [
      makeItem("south_india", "south_india", 50_000, 300),
      makeItem("india", "india~lemmy.ml", 20_000, 100),
      makeItem("indiana", "indiana", 35_000, 50),
    ];

    const byKeyword = rankSearchCommunities(items, "india");
    expect(byKeyword[0].slug).toBe("india~lemmy.ml");
    expect(byKeyword[1].slug).toBe("indiana");
    expect(byKeyword[2].slug).toBe("south_india");

    const byDirect = rankSearchCommunities(items, "indian", "indiana");
    expect(byDirect[0].slug).toBe("indiana");
  });
});

describe("voting and comment normalization", () => {
  it("normalizes my_vote, apId, sourceHost, and actorId cleanly", () => {
    expect(normalizeVote(1)).toBe(1);
    expect(normalizeVote(-1)).toBe(-1);
    expect(normalizeVote(0)).toBe(0);
    expect(normalizeVote(undefined)).toBeUndefined();

    const single = normalizeSingleComment(
      {
        comment: {
          id: 55,
          creator_id: 9,
          post_id: 101,
          content: "Nice shot!",
          removed: false,
          published: "2026-01-01T12:00:00Z",
          deleted: false,
          ap_id: "https://lemmy.zip/comment/55",
          path: "0.10.55",
        },
        creator: {
          id: 9,
          name: "alex",
          published: "2024-01-01T00:00:00Z",
          actor_id: "https://lemmy.zip/u/alex",
        },
        my_vote: 1,
        counts: {
          comment_id: 55,
          score: 14,
          upvotes: 15,
          downvotes: 1,
          published: "2026-01-01T12:00:00Z",
          child_count: 0,
        },
      },
      "lemmy.zip"
    );

    expect(single.id).toBe(55);
    expect(single.myVote).toBe(1);
    expect(single.apId).toBe("https://lemmy.zip/comment/55");
    expect(single.sourceHost).toBe("lemmy.zip");
    expect(single.depth).toBe(1);
    expect(single.author.actorId).toBe("https://lemmy.zip/u/alex");
  });
});

describe("resolveInAppHref", () => {
  it("resolves Citrusfeed paths and federated Lemmy links to internal routes while leaving third-party sites external", () => {
    expect(resolveInAppHref("/c/gaming")).toBe("/c/gaming");
    expect(resolveInAppHref("/post/123")).toBe("/post/123");
    expect(resolveInAppHref("https://lemmy.world/c/games")).toBe("/c/games");
    expect(resolveInAppHref("https://programming.dev/c/rust")).toBe(
      "/c/rust~programming.dev"
    );
    expect(resolveInAppHref("https://lemmy.world/u/alex")).toBe("/u/alex");
    expect(resolveInAppHref("https://sh.itjust.works/u/bob")).toBe(
      "/u/bob~sh.itjust.works"
    );
    expect(resolveInAppHref("https://lemmy.world/post/999")).toBe(
      "/open?url=https%3A%2F%2Flemmy.world%2Fpost%2F999"
    );
    expect(resolveInAppHref("https://programming.dev/comment/42")).toBe(
      "/open?url=https%3A%2F%2Fprogramming.dev%2Fcomment%2F42"
    );
    expect(resolveInAppHref("https://chatgpt.com/c/abc-123")).toBeNull();
    expect(resolveInAppHref("https://github.com/Rivridis/Citrusfeed")).toBeNull();
    expect(resolveInAppHref("https://piefed.social/community/piefed_meta")).toBe(
      "/c/piefed_meta~piefed.social"
    );
    expect(resolveInAppHref("https://piefed.social/u/rimu")).toBe(
      "/u/rimu~piefed.social"
    );
  });
});

describe("PieFed normalizers cross-compatibility", () => {
  it("normalizes PieFed posts, communities, replies, and user profiles into shared UI types", () => {
    const samplePostView: PieFedPostView = {
      post: {
        id: 2739307,
        user_id: 1,
        community_id: 127,
        title: "PieFed federation release",
        body: "Native Alpha API notes",
        url: "https://example.org/pic.jpg",
        thumbnail_url: "https://media.piefed.social/thumb.webp",
        ap_id: "https://piefed.social/post/2739307",
        local: true,
        deleted: false,
        removed: false,
        locked: false,
        nsfw: false,
        sticky: true,
        language_id: 1,
        published: "2026-12-17T12:00:00Z",
        image_details: { width: 800, height: 600 },
      },
      creator: {
        id: 1,
        user_name: "rimu",
        title: "Rimu",
        avatar: "https://media.piefed.social/rimu.jpg",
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
        description: "Discuss PieFed",
        icon: "https://media.piefed.social/meta.webp",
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
        post_id: 2739307,
        comments: 12,
        score: 45,
        upvotes: 46,
        downvotes: 1,
        published: "2026-12-17T12:00:00Z",
        newest_comment_time: "2026-12-17T13:00:00Z",
        cross_posts: 0,
      },
      my_vote: 1,
      saved: false,
      read: false,
      hidden: false,
      subscribed: "Subscribed",
      banned_from_community: false,
      creator_banned_from_community: false,
      creator_is_admin: true,
      creator_is_moderator: false,
      unread_comments: 0,
    };

    const feedPost = normalizePieFedPost(samplePostView, "piefed.social");
    expect(feedPost.title).toBe("PieFed federation release");
    expect(feedPost.platform).toBe("piefed");
    expect(feedPost.sourceHost).toBe("piefed.social");
    expect(feedPost.myVote).toBe(1);
    expect(feedPost.pinned).toBe(true);
    expect(feedPost.author.handle).toBe("rimu");
    expect(feedPost.author.displayName).toBe("Rimu");
    expect(feedPost.community.slug).toBe("piefed_meta~piefed.social");
    expect(feedPost.media.kind).toBe("image");

    const comm = normalizePieFedCommunity(
      {
        community: samplePostView.community,
        counts: {
          id: 127,
          post_count: 500,
          post_reply_count: 2000,
          subscriptions_count: 1400,
          total_subscriptions_count: 2100,
          active_weekly: 320,
          published: "2024-01-01T00:00:00Z",
        },
        subscribed: "Subscribed",
      },
      "piefed.social"
    );
    expect(comm.subscribers).toBe(2100);
    expect(comm.activeWeek).toBe(320);
    expect(comm.sourceAddress).toBe("piefed_meta@piefed.social");

    const tree = normalizePieFedReplies(
      [
        {
          comment: {
            id: 10,
            user_id: 2,
            post_id: 2739307,
            body: "Top comment",
            path: "0.10",
            ap_id: "https://piefed.social/comment/10",
            local: true,
            deleted: false,
            removed: false,
            language_id: 1,
            published: "2026-12-17T12:10:00Z",
          },
          creator: samplePostView.creator,
          counts: {
            comment_id: 10,
            child_count: 1,
            score: 8,
            upvotes: 8,
            downvotes: 0,
            published: "2026-12-17T12:10:00Z",
          },
          my_vote: 1,
          saved: false,
          subscribed: "NotSubscribed",
          creator_is_admin: false,
          creator_is_moderator: false,
          creator_banned_from_community: false,
          creator_blocked: false,
          replies: [
            {
              comment: {
                id: 11,
                user_id: 1,
                post_id: 2739307,
                body: "Nested reply",
                path: "0.10.11",
                ap_id: "https://piefed.social/comment/11",
                local: true,
                deleted: false,
                removed: false,
                language_id: 1,
                published: "2026-12-17T12:15:00Z",
              },
              creator: samplePostView.creator,
              counts: {
                comment_id: 11,
                child_count: 0,
                score: 3,
                upvotes: 3,
                downvotes: 0,
                published: "2026-12-17T12:15:00Z",
              },
              saved: false,
              subscribed: "NotSubscribed",
              creator_is_admin: false,
              creator_is_moderator: false,
              creator_banned_from_community: false,
              creator_blocked: false,
              replies: [],
            },
          ],
        },
      ],
      "piefed.social"
    );
    expect(tree).toHaveLength(1);
    expect(tree[0].depth).toBe(0);
    expect(tree[0].children[0].depth).toBe(1);
    expect(tree[0].children[0].content).toBe("Nested reply");

    const profile = normalizePieFedUserProfile(
      {
        person_view: {
          person: samplePostView.creator,
          counts: { person_id: 1, post_count: 10, comment_count: 25 },
          is_admin: true,
        },
        posts: [samplePostView],
        comments: [],
      },
      "piefed.social"
    );
    expect(profile.person.fullHandle).toBe("rimu@piefed.social");
    expect(profile.person.postCount).toBe(10);
    expect(profile.posts).toHaveLength(1);
  });
});
