import { NextRequest, NextResponse } from "next/server";
import { getSession, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { resolveExternalLemmyUrl } from "@/lib/lemmy/client";

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url") ?? "";
  if (!rawUrl || !isSafeHttpUrl(rawUrl)) {
    return NextResponse.json({ path: null });
  }

  const session = request.cookies.has(SESSION_COOKIE_NAME)
    ? await getSession()
    : null;

  const resolvedPath = await resolveExternalLemmyUrl(
    rawUrl,
    session
      ? {
          jwt: session.jwt,
          instanceHost: session.instanceHost,
          platform: session.platform,
        }
      : undefined
  );

  return NextResponse.json(
    { path: resolvedPath },
    {
      headers: {
        "Cache-Control": session
          ? "private, no-store"
          : "public, s-maxage=300, stale-while-revalidate=600",
      },
    }
  );
}
