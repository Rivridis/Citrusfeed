import { NextRequest, NextResponse } from "next/server";
import { getSession, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { getUserProfile } from "@/lib/lemmy/client";
import type { FeedSort } from "@/lib/lemmy/types";

function parseSort(val: string | null): FeedSort {
  if (val === "Top" || val === "Hot" || val === "New") return val;
  return "New";
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const slug = sp.get("slug")?.trim() ?? "";
  if (!slug) {
    return NextResponse.json(
      { error: "Missing user identifier." },
      { status: 400 }
    );
  }

  const hasSessionCookie = request.cookies.has(SESSION_COOKIE_NAME);
  const explicitAuthFlag = sp.get("auth") === "1";
  const session = hasSessionCookie ? await getSession() : null;
  const nsfwParam = sp.get("nsfw");
  const includeNsfw = session
    ? nsfwParam === "1"
      ? true
      : nsfwParam === "0"
        ? false
        : Boolean(session.showNsfw)
    : false;

  const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);

  try {
    const profile = await getUserProfile({
      slug,
      sort: parseSort(sp.get("sort")),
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
    return NextResponse.json(profile, {
      headers: {
        "Cache-Control": isPrivate
          ? "private, no-store"
          : "public, s-maxage=60, stale-while-revalidate=180",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not load user profile.";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
