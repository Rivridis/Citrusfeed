import { NextRequest, NextResponse } from "next/server";
import {
  decryptPendingSelection,
  setSessionCookie,
} from "@/lib/auth/session";
import { fetchAuthenticatedUserSite } from "@/lib/lemmy/auth-api";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { selectionToken?: string };
    const payload = body.selectionToken
      ? decryptPendingSelection(body.selectionToken)
      : null;

    if (!payload) {
      return NextResponse.json(
        { error: "Selection expired. Please log in again." },
        { status: 401 }
      );
    }

    const siteData = await fetchAuthenticatedUserSite(
      payload.instanceHost,
      payload.jwt,
      payload.platform
    );

    await setSessionCookie({
      jwt: payload.jwt,
      instanceHost: payload.instanceHost,
      username: siteData.user.username,
      userId: siteData.user.id,
      avatar: siteData.user.avatar,
      showNsfw: Boolean(siteData.user.showNsfw),
      platform: siteData.user.platform ?? payload.platform,
    });

    return NextResponse.json(siteData);
  } catch {
    return NextResponse.json(
      { error: "Could not complete sign in. Please try again." },
      { status: 401 }
    );
  }
}
