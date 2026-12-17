import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { createPostOnInstance } from "@/lib/lemmy/auth-api";
import { invalidateAuthReadCache } from "@/lib/lemmy/client";

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to create a post." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      lemmyName?: string;
      title?: string;
      body?: string;
      url?: string;
      nsfw?: boolean;
    };

    const lemmyName = body.lemmyName?.trim() ?? "";
    const title = body.title?.trim() ?? "";
    const textBody = typeof body.body === "string" ? body.body.trim() : "";
    const url = typeof body.url === "string" ? body.url.trim() : "";

    if (!lemmyName) {
      return NextResponse.json(
        { error: "Please choose a community." },
        { status: 400 }
      );
    }
    if (!title) {
      return NextResponse.json(
        { error: "Please enter a post title." },
        { status: 400 }
      );
    }
    if (title.length > 200) {
      return NextResponse.json(
        { error: "Post title must be 200 characters or fewer." },
        { status: 400 }
      );
    }
    if (url && !isValidHttpUrl(url)) {
      return NextResponse.json(
        { error: "Please enter a valid http:// or https:// URL." },
        { status: 400 }
      );
    }

    const post = await createPostOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      lemmyName,
      title,
      body: textBody || undefined,
      url: url || undefined,
      nsfw: Boolean(body.nsfw),
      platform: session.platform,
    });

    invalidateAuthReadCache(session.jwt);
    return NextResponse.json({ post }, { status: 201 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not create post.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
