import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import {
  createCommentOnInstance,
  deleteCommentOnInstance,
  editCommentOnInstance,
} from "@/lib/lemmy/auth-api";
import { invalidateAuthReadCache } from "@/lib/lemmy/client";

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to comment." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      postId?: number;
      parentId?: number;
      content?: string;
      postApId?: string;
      parentApId?: string;
      sourceHost?: string;
    };

    const postId = Number(body.postId);
    const parentId =
      body.parentId !== undefined ? Number(body.parentId) : undefined;
    const content = body.content?.trim() ?? "";

    if (!Number.isInteger(postId) || postId <= 0 || !content) {
      return NextResponse.json(
        { error: "Please enter a comment before submitting." },
        { status: 400 }
      );
    }

    const comment = await createCommentOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      postId,
      parentId:
        parentId && Number.isInteger(parentId) && parentId > 0
          ? parentId
          : undefined,
      content,
      postApId: typeof body.postApId === "string" ? body.postApId : undefined,
      parentApId:
        typeof body.parentApId === "string" ? body.parentApId : undefined,
      sourceHost:
        typeof body.sourceHost === "string" ? body.sourceHost : undefined,
      platform: session.platform,
    });

    invalidateAuthReadCache(session.jwt);
    return NextResponse.json({ comment });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not post comment.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to edit comments." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      commentId?: number;
      content?: string;
      apId?: string;
      sourceHost?: string;
    };

    const commentId = Number(body.commentId);
    const content = body.content?.trim() ?? "";

    if (!Number.isInteger(commentId) || commentId <= 0 || !content) {
      return NextResponse.json(
        { error: "Comment text cannot be empty." },
        { status: 400 }
      );
    }

    const comment = await editCommentOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      commentId,
      content,
      apId: typeof body.apId === "string" ? body.apId : undefined,
      sourceHost:
        typeof body.sourceHost === "string" ? body.sourceHost : undefined,
      platform: session.platform,
    });

    invalidateAuthReadCache(session.jwt);
    return NextResponse.json({ comment });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not update comment.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to delete comments." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      commentId?: number;
      apId?: string;
      sourceHost?: string;
    };

    const commentId = Number(body.commentId);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return NextResponse.json(
        { error: "Invalid comment ID." },
        { status: 400 }
      );
    }

    const comment = await deleteCommentOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      commentId,
      apId: typeof body.apId === "string" ? body.apId : undefined,
      sourceHost:
        typeof body.sourceHost === "string" ? body.sourceHost : undefined,
      platform: session.platform,
    });

    invalidateAuthReadCache(session.jwt);
    return NextResponse.json({ comment });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not delete comment.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
