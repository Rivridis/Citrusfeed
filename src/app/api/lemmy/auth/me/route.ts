import { NextResponse } from "next/server";
import { clearSessionCookie, getSession } from "@/lib/auth/session";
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
    return NextResponse.json(siteData);
  } catch {
    await clearSessionCookie();
    return NextResponse.json({ user: null, subscribedCommunities: [] });
  }
}
