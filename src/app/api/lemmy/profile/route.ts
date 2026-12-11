import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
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

  const session = await getSession();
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
        ? { jwt: session.jwt, instanceHost: session.instanceHost }
        : undefined,
    });
    return NextResponse.json(profile);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not load user profile.";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
