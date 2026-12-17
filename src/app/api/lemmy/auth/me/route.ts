import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  getSession,
  SESSION_HINT_COOKIE_NAME,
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
      session.jwt,
      session.platform
    );
    const nextShowNsfw = Boolean(siteData.user.showNsfw);
    const cookieStore = await cookies();
    const missingHint = !cookieStore.get(SESSION_HINT_COOKIE_NAME)?.value;
    if (missingHint || Boolean(session.showNsfw) !== nextShowNsfw) {
      await setSessionCookie({
        jwt: session.jwt,
        instanceHost: session.instanceHost,
        username: siteData.user.username,
        userId: siteData.user.id,
        avatar: siteData.user.avatar,
        showNsfw: nextShowNsfw,
        platform: siteData.user.platform ?? session.platform,
      });
    }
    return NextResponse.json(siteData);
  } catch {
    await clearSessionCookie();
    return NextResponse.json({ user: null, subscribedCommunities: [] });
  }
}
