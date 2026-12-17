import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import {
  followCommunityOnInstance,
  type SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import { invalidateAuthReadCache } from "@/lib/lemmy/client";

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to save communities." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      lemmyName?: string;
      follow?: boolean;
      lemmyNames?: string[];
    };

    if (Array.isArray(body.lemmyNames)) {
      const unique = Array.from(
        new Set(body.lemmyNames.map((n) => n.trim()).filter(Boolean))
      ).slice(0, 25);

      const results = await Promise.allSettled(
        unique.map((lemmyName) =>
          followCommunityOnInstance({
            instanceHost: session.instanceHost,
            jwt: session.jwt,
            lemmyName,
            follow: true,
            platform: session.platform,
          })
        )
      );

      const subscribed: SubscribedCommunitySummary[] = [];
      for (const r of results) {
        if (r.status === "fulfilled") subscribed.push(r.value);
      }
      invalidateAuthReadCache(session.jwt);

      return NextResponse.json({ subscribed });
    }

    const lemmyName = body.lemmyName?.trim();
    if (!lemmyName) {
      return NextResponse.json(
        { error: "Community identifier is required." },
        { status: 400 }
      );
    }

    const community = await followCommunityOnInstance({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      lemmyName,
      follow: Boolean(body.follow),
      platform: session.platform,
    });
    invalidateAuthReadCache(session.jwt);

    return NextResponse.json({
      community,
      follow: Boolean(body.follow),
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to update community subscription.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
