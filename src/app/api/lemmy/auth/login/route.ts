import { NextRequest, NextResponse } from "next/server";
import {
  isAllowedInstanceHost,
  parseLoginIdentifier,
  SIGNUP_INSTANCES,
} from "@/config/instances";
import {
  encryptPendingSelection,
  setSessionCookie,
} from "@/lib/auth/session";
import { loginToInstance } from "@/lib/lemmy/auth-api";

const PRIORITY_ERROR_CODES = new Set([
  "missing_totp_token",
  "incorrect_totp_token",
  "email_not_verified",
  "registration_application_is_pending",
  "registration_denied",
]);

function normalizeCustomHost(raw?: string): string | undefined {
  const trimmed = raw?.trim().toLowerCase() ?? "";
  if (!trimmed || trimmed === "auto") return undefined;
  return trimmed.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      usernameOrEmail?: string;
      password?: string;
      instanceHost?: string;
      totpToken?: string;
    };

    const rawIdentifier = body.usernameOrEmail?.trim() ?? "";
    const password = body.password ?? "";
    if (!rawIdentifier || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    const customHost = normalizeCustomHost(body.instanceHost);
    if (customHost && !isAllowedInstanceHost(customHost)) {
      return NextResponse.json(
        { error: "Please enter a valid server domain (e.g. lemmy.world)." },
        { status: 400 }
      );
    }

    if (!customHost && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawIdentifier)) {
      return NextResponse.json(
        {
          error:
            "Please enter your email address (or specify a custom server).",
        },
        { status: 400 }
      );
    }

    let loginIdentifier = rawIdentifier;
    let candidateHosts: string[];

    if (customHost) {
      const parsed = parseLoginIdentifier(rawIdentifier, customHost);
      loginIdentifier = parsed.usernameOrEmail;
      candidateHosts = [parsed.instanceHost];
    } else {
      candidateHosts = SIGNUP_INSTANCES.map((i) => i.host);
    }

    // Check all candidate servers in parallel so we handle multi-host collisions cleanly
    const results = await Promise.all(
      candidateHosts.map(async (host) => {
        try {
          const res = await loginToInstance({
            instanceHost: host,
            usernameOrEmail: loginIdentifier,
            password,
            totpToken: body.totpToken?.trim() || undefined,
          });
          return { ok: true as const, host, res };
        } catch (error) {
          const err = error as Error & { code?: string };
          return {
            ok: false as const,
            host,
            message: err.message || "Sign in failed.",
            code: err.code,
          };
        }
      })
    );

    const successes = results.filter((r) => r.ok);

    if (successes.length === 1) {
      const winner = successes[0];
      await setSessionCookie({
        jwt: winner.res.jwt,
        instanceHost: winner.host,
        username: winner.res.user.username,
        userId: winner.res.user.id,
        avatar: winner.res.user.avatar,
      });

      return NextResponse.json({
        user: winner.res.user,
        subscribedCommunities: winner.res.subscribedCommunities,
      });
    }

    if (successes.length > 1) {
      return NextResponse.json({
        multipleAccounts: true,
        accounts: successes.map((s) => ({
          selectionToken: encryptPendingSelection({
            jwt: s.res.jwt,
            instanceHost: s.host,
            username: s.res.user.username,
            userId: s.res.user.id,
            avatar: s.res.user.avatar,
          }),
          user: s.res.user,
          subscribedCount: s.res.subscribedCommunities.length,
        })),
      });
    }

    const failures = results.filter((r) => !r.ok);
    const prioritized =
      failures.find((f) => f.code && PRIORITY_ERROR_CODES.has(f.code)) ??
      failures[0];

    return NextResponse.json(
      {
        error: prioritized?.message || "Sign in failed.",
        code: prioritized?.code,
        detectedHost: prioritized?.host,
      },
      { status: 401 }
    );
  } catch (error) {
    const err = error as Error & { code?: string };
    return NextResponse.json(
      {
        error: err.message || "Sign in failed.",
        code: err.code,
      },
      { status: 401 }
    );
  }
}
