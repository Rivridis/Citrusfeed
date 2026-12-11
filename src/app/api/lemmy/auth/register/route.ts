import { NextRequest, NextResponse } from "next/server";
import { isAllowedInstanceHost } from "@/config/instances";
import { setSessionCookie } from "@/lib/auth/session";
import {
  fetchAuthenticatedUserSite,
  registerOnInstance,
} from "@/lib/lemmy/auth-api";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      instanceHost?: string;
      username?: string;
      password?: string;
      passwordVerify?: string;
      email?: string;
      answer?: string;
      captchaUuid?: string;
      captchaAnswer?: string;
    };

    const instanceHost = body.instanceHost?.trim().toLowerCase() ?? "";
    const username = body.username?.trim() ?? "";
    const password = body.password ?? "";
    const passwordVerify = body.passwordVerify ?? password;

    if (!isAllowedInstanceHost(instanceHost)) {
      return NextResponse.json(
        { error: "Please choose a valid server." },
        { status: 400 }
      );
    }
    if (!username || !password) {
      return NextResponse.json(
        { error: "Username and password are required." },
        { status: 400 }
      );
    }

    const result = await registerOnInstance({
      instanceHost,
      username,
      password,
      passwordVerify,
      email: body.email,
      answer: body.answer,
      captchaUuid: body.captchaUuid,
      captchaAnswer: body.captchaAnswer,
    });

    if (result.jwt) {
      const siteData = await fetchAuthenticatedUserSite(
        instanceHost,
        result.jwt
      );
      await setSessionCookie({
        jwt: result.jwt,
        instanceHost,
        username: siteData.user.username,
        userId: siteData.user.id,
        avatar: siteData.user.avatar,
        showNsfw: Boolean(siteData.user.showNsfw),
      });

      return NextResponse.json({
        authenticated: true,
        user: siteData.user,
        subscribedCommunities: siteData.subscribedCommunities,
      });
    }

    return NextResponse.json({
      authenticated: false,
      pendingApproval: true,
      verifyEmailSent: result.verifyEmailSent,
      fullHandle: `${username}@${instanceHost}`,
      instanceHost,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not create account.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
