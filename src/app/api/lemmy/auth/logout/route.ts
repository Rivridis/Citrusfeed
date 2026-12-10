import { NextResponse } from "next/server";
import { clearSessionCookie, getSession } from "@/lib/auth/session";
import { invalidateUserSiteCache } from "@/lib/lemmy/auth-api";
import { invalidateAuthReadCache } from "@/lib/lemmy/client";

export async function POST() {
  const session = await getSession();
  if (session) {
    invalidateUserSiteCache(session.instanceHost, session.jwt);
    invalidateAuthReadCache(session.jwt);
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
