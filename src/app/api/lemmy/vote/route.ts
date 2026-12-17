import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { voteOnInstance } from "@/lib/lemmy/auth-api";
import { invalidateAuthReadCache } from "@/lib/lemmy/client";

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to vote." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      kind?: string;
      id?: number;
      score?: number;
      apId?: string;
      sourceHost?: string;
    };

    const kind = body.kind === "comment" ? "comment" : body.kind === "post" ? "post" : null;
    const id = Number(body.id);
    const score = body.score;

    if (
      !kind ||
      !Number.isInteger(id) ||
      id <= 0 ||
      (score !== 1 && score !== 0 && score !== -1)
    ) {
      return NextResponse.json(
        { error: "Invalid vote request." },
        { status: 400 }
      );
    }

    const result = await voteOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      kind,
      id,
      score,
      apId: typeof body.apId === "string" ? body.apId : undefined,
      sourceHost:
        typeof body.sourceHost === "string" ? body.sourceHost : undefined,
      platform: session.platform,
    });

    invalidateAuthReadCache(session.jwt);
    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not save vote.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
