import { NextRequest, NextResponse } from "next/server";
import { isAllowedInstanceHost } from "@/config/instances";
import { getSession, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { normalizeCustomHost } from "@/lib/lemmy/auth-shared";
import {
  getCommunityDetail,
  getFeedPosts,
  getPopularCommunities,
  getPostDetail,
  getTopicFeed,
  searchAll,
  type SearchMode,
} from "@/lib/lemmy/client";
import type {
  CommentSort,
  FeedListing,
  FeedSort,
  TopPeriod,
} from "@/lib/lemmy/types";

function parseFeedSort(val: string | null): FeedSort {
  if (val === "Top" || val === "New" || val === "Hot") return val;
  return "Hot";
}

function parseTopPeriod(val: string | null): TopPeriod {
  if (
    val === "TopDay" ||
    val === "TopWeek" ||
    val === "TopMonth" ||
    val === "TopAll"
  ) {
    return val;
  }
  return "TopDay";
}

function parseCommentSort(val: string | null): CommentSort {
  if (val === "Top" || val === "Hot" || val === "New" || val === "Old") {
    return val;
  }
  return "Top";
}

function resolveIncludeNsfw(
  session: Awaited<ReturnType<typeof getSession>>,
  sp: URLSearchParams
): boolean {
  if (!session) return false;
  const nsfwParam = sp.get("nsfw");
  if (nsfwParam === "1") return true;
  if (nsfwParam === "0") return false;
  return Boolean(session.showNsfw);
}

function cacheHeaders(
  isPrivate: boolean,
  sMaxAge = 60,
  swr = 180
): Record<string, string> {
  return {
    "Cache-Control": isPrivate
      ? "private, no-store"
      : `public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
  };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ endpoint: string[] }> }
) {
  const { endpoint } = await context.params;
  const route = endpoint.join("/");
  const sp = request.nextUrl.searchParams;
  const hasSessionCookie = request.cookies.has(SESSION_COOKIE_NAME);
  const explicitAuthFlag = sp.get("auth") === "1";

  try {
    switch (route) {
      case "posts": {
        const listingParam = sp.get("listing");
        const listing: FeedListing =
          listingParam === "All"
            ? "All"
            : listingParam === "Subscribed"
              ? "Subscribed"
              : "Popular";
        const session = hasSessionCookie ? await getSession() : null;
        const includeNsfw = resolveIncludeNsfw(session, sp);
        const data = await getFeedPosts({
          listing: listing === "Subscribed" && !session ? "Popular" : listing,
          sort: parseFeedSort(sp.get("sort")),
          topPeriod: parseTopPeriod(sp.get("topPeriod")),
          communitySlug: sp.get("community") ?? undefined,
          pageCursor: sp.get("cursor") ?? undefined,
          limit: Math.min(30, Number(sp.get("limit") ?? 20) || 20),
          includeNsfw,
          auth: session
            ? {
                jwt: session.jwt,
                instanceHost: session.instanceHost,
                platform: session.platform,
              }
            : undefined,
        });
        const isPrivate =
          Boolean(session) ||
          explicitAuthFlag ||
          listing === "Subscribed" ||
          includeNsfw;
        return NextResponse.json(data, {
          headers: cacheHeaders(isPrivate, 60, 180),
        });
      }

      case "topic": {
        const topicSlug = sp.get("slug") ?? "";
        if (!topicSlug) {
          return NextResponse.json(
            { error: "Missing topic slug" },
            { status: 400 }
          );
        }
        const session = hasSessionCookie ? await getSession() : null;
        const includeNsfw = resolveIncludeNsfw(session, sp);
        const data = await getTopicFeed({
          topicSlug,
          sort: parseFeedSort(sp.get("sort")),
          topPeriod: parseTopPeriod(sp.get("topPeriod")),
          pageCursor: sp.get("cursor") ?? undefined,
          includeNsfw,
          auth: session
            ? {
                jwt: session.jwt,
                instanceHost: session.instanceHost,
                platform: session.platform,
              }
            : undefined,
        });
        const isPrivate = Boolean(session) || explicitAuthFlag || includeNsfw;
        return NextResponse.json(data, {
          headers: cacheHeaders(isPrivate, 60, 180),
        });
      }

      case "post": {
        const postId = Number(sp.get("id"));
        if (!Number.isInteger(postId) || postId <= 0) {
          return NextResponse.json(
            { error: "Invalid post id" },
            { status: 400 }
          );
        }
        const rawHost = normalizeCustomHost(sp.get("host") ?? undefined);
        const host =
          rawHost && isAllowedInstanceHost(rawHost) ? rawHost : undefined;
        const apId = sp.get("ap")?.trim() || undefined;
        const session = hasSessionCookie ? await getSession() : null;
        const data = await getPostDetail({
          postId,
          commentSort: parseCommentSort(sp.get("sort")),
          host,
          apId,
          auth: session
            ? {
                jwt: session.jwt,
                instanceHost: session.instanceHost,
                platform: session.platform,
              }
            : undefined,
        });
        const isPrivate = Boolean(session) || explicitAuthFlag;
        return NextResponse.json(data, {
          headers: cacheHeaders(isPrivate, 45, 120),
        });
      }

      case "community": {
        const slug = sp.get("slug") ?? "";
        if (!slug) {
          return NextResponse.json(
            { error: "Missing community slug" },
            { status: 400 }
          );
        }
        const session = hasSessionCookie ? await getSession() : null;
        const data = await getCommunityDetail(
          slug,
          session
            ? {
                jwt: session.jwt,
                instanceHost: session.instanceHost,
                platform: session.platform,
              }
            : undefined
        );
        return NextResponse.json(data, {
          headers: cacheHeaders(Boolean(session) || explicitAuthFlag, 120, 300),
        });
      }

      case "communities/popular": {
        const session = hasSessionCookie ? await getSession() : null;
        const data = await getPopularCommunities(
          12,
          session
            ? {
                jwt: session.jwt,
                instanceHost: session.instanceHost,
                platform: session.platform,
              }
            : undefined
        );
        return NextResponse.json(
          { communities: data },
          { headers: cacheHeaders(Boolean(session), 300, 900) }
        );
      }

      case "search": {
        const query = sp.get("q") ?? "";
        const rawMode = sp.get("mode");
        const mode: SearchMode =
          rawMode === "communities" || rawMode === "posts" ? rawMode : "all";
        const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
        const session = hasSessionCookie ? await getSession() : null;
        const includeNsfw = resolveIncludeNsfw(session, sp);
        const data = await searchAll({
          query,
          mode,
          sort: parseFeedSort(sp.get("sort")),
          topPeriod: parseTopPeriod(sp.get("topPeriod")),
          page,
          includeNsfw,
          auth: session
            ? {
                jwt: session.jwt,
                instanceHost: session.instanceHost,
                platform: session.platform,
              }
            : undefined,
        });
        const isPrivate = Boolean(session) || explicitAuthFlag || includeNsfw;
        return NextResponse.json(data, {
          headers: cacheHeaders(isPrivate, 60, 180),
        });
      }

      default:
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load feed data";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
