import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { SIGNUP_INSTANCES } from "@/config/instances";
import { ROTATION_COOKIE_NAME } from "@/lib/auth/session";
import { getRotatedSignupConfig } from "@/lib/lemmy/auth-api";

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const preferredHost = sp.get("host")?.trim() || undefined;
  const afterHost = sp.get("after")?.trim().toLowerCase() || undefined;
  const advance = sp.get("rotate") === "1";

  const cookieStore = await cookies();
  const currentIdx =
    Number(cookieStore.get(ROTATION_COOKIE_NAME)?.value ?? "0") || 0;

  let startIndex = currentIdx;
  if (afterHost) {
    const afterIdx = SIGNUP_INSTANCES.findIndex(
      (i) => i.host.toLowerCase() === afterHost
    );
    if (afterIdx >= 0) {
      startIndex = (afterIdx + 1) % SIGNUP_INSTANCES.length;
    }
  } else if (advance && cookieStore.get(ROTATION_COOKIE_NAME) === undefined) {
    startIndex = 1;
  }

  try {
    const config = await getRotatedSignupConfig({
      startIndex,
      preferredHost,
    });

    const chosenIdx = SIGNUP_INSTANCES.findIndex(
      (i) => i.host === config.host
    );
    const nextCookieIdx =
      chosenIdx >= 0 ? (chosenIdx + 1) % SIGNUP_INSTANCES.length : 0;

    const res = NextResponse.json(config);
    res.cookies.set(ROTATION_COOKIE_NAME, String(nextCookieIdx), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load signup server";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
