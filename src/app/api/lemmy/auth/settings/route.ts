import { NextRequest, NextResponse } from "next/server";
import { getSession, setSessionCookie } from "@/lib/auth/session";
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
      platform: session.platform,
    });
    invalidateAuthReadCache(session.jwt);

    if (body.showNsfw !== undefined) {
      await setSessionCookie({
        jwt: session.jwt,
        instanceHost: session.instanceHost,
        username: siteData.user.username,
        userId: siteData.user.id,
        avatar: siteData.user.avatar,
        showNsfw: Boolean(siteData.user.showNsfw),
        platform: siteData.user.platform ?? session.platform,
      });
    }

    return NextResponse.json(siteData);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save settings.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
