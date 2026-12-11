import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  getSession,
  setSessionCookie,
} from "@/lib/auth/session";
import { fetchAuthenticatedUserSite } from "@/lib/lemmy/auth-api";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ user: null, subscribedCommunities: [] });
  }

  try {
    const siteData = await fetchAuthenticatedUserSite(
      session.instanceHost,
      session.jwt
    );
    const nextShowNsfw = Boolean(siteData.user.showNsfw);
    if (Boolean(session.showNsfw) !== nextShowNsfw) {
      await setSessionCookie({
        jwt: session.jwt,
        instanceHost: session.instanceHost,
        username: siteData.user.username,
        userId: siteData.user.id,
        avatar: siteData.user.avatar,
        showNsfw: nextShowNsfw,
      });
    }
    return NextResponse.json(siteData);
  } catch {
    await clearSessionCookie();
    return NextResponse.json({ user: null, subscribedCommunities: [] });
  }
}
