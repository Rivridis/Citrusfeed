import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import {
  deletePostOnInstance,
  editPostOnInstance,
} from "@/lib/lemmy/auth-api";
import { invalidateAuthReadCache } from "@/lib/lemmy/client";

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to edit posts." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      postId?: number;
      title?: string;
      body?: string;
      url?: string;
      nsfw?: boolean;
      apId?: string;
      sourceHost?: string;
    };

    const postId = Number(body.postId);
    const title = body.title?.trim() ?? "";
    const textBody = typeof body.body === "string" ? body.body.trim() : undefined;
    const url = typeof body.url === "string" ? body.url.trim() : undefined;

    if (!Number.isInteger(postId) || postId <= 0 || !title) {
      return NextResponse.json(
        { error: "Post title cannot be empty." },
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

    const post = await editPostOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      postId,
      title,
      body: textBody,
      url: url === "" ? undefined : url,
      nsfw: typeof body.nsfw === "boolean" ? body.nsfw : undefined,
      apId: typeof body.apId === "string" ? body.apId : undefined,
      sourceHost:
        typeof body.sourceHost === "string" ? body.sourceHost : undefined,
      platform: session.platform,
    });

    invalidateAuthReadCache(session.jwt);
    return NextResponse.json({ post });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not update post.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to delete posts." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      postId?: number;
      apId?: string;
      sourceHost?: string;
    };

    const postId = Number(body.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      return NextResponse.json(
        { error: "Invalid post ID." },
        { status: 400 }
      );
    }

    await deletePostOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      postId,
      apId: typeof body.apId === "string" ? body.apId : undefined,
      sourceHost:
        typeof body.sourceHost === "string" ? body.sourceHost : undefined,
      platform: session.platform,
    });

    invalidateAuthReadCache(session.jwt);
    return NextResponse.json({ deleted: true, postId });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not delete post.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
