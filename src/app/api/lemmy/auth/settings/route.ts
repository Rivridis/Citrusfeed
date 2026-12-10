import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { updateUserNsfwSettings } from "@/lib/lemmy/auth-api";
import { invalidateAuthReadCache } from "@/lib/lemmy/client";

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Please sign in to update account settings." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      showNsfw?: boolean;
      blurNsfw?: boolean;
    };

    const siteData = await updateUserNsfwSettings({
      instanceHost: session.instanceHost,
      jwt: session.jwt,
      showNsfw: body.showNsfw,
      blurNsfw: body.blurNsfw,
    });
    invalidateAuthReadCache(session.jwt);

    return NextResponse.json(siteData);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save settings.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
