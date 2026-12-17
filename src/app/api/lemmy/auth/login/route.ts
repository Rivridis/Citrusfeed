import { NextRequest, NextResponse } from "next/server";
import {
  encryptPendingSelection,
  setSessionCookie,
} from "@/lib/auth/session";
import type { FediversePlatform } from "@/lib/fediverse/platform";
import { loginToInstance } from "@/lib/lemmy/auth-api";
import {
  pickPrioritizedLoginFailure,
  resolveLoginTargets,
} from "@/lib/lemmy/auth-shared";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      usernameOrEmail?: string;
      password?: string;
      instanceHost?: string;
      totpToken?: string;
      platform?: FediversePlatform;
    };

    const rawIdentifier = body.usernameOrEmail?.trim() ?? "";
    const password = body.password ?? "";
    if (!rawIdentifier || !password) {
      return NextResponse.json(
        { error: "Username/email and password are required." },
        { status: 400 }
      );
    }

    const resolved = resolveLoginTargets({
      rawIdentifier,
      customHost: body.instanceHost,
      platform: body.platform === "piefed" || body.platform === "lemmy" ? body.platform : undefined,
    });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }

    const { loginIdentifier, candidateHosts, platform } = resolved;

    // Check all candidate servers in parallel so we handle multi-host collisions cleanly
    const results = await Promise.all(
      candidateHosts.map(async (host) => {
        try {
          const res = await loginToInstance({
            instanceHost: host,
            usernameOrEmail: loginIdentifier,
            password,
            totpToken: body.totpToken?.trim() || undefined,
            platform,
          });
          return { ok: true as const, host, res };
        } catch (error) {
          const err = error as Error & {
            code?: string;
            status?: number;
            retryAfterSeconds?: number;
          };
          return {
            ok: false as const,
            host,
            message: err.message || "Sign in failed.",
            code: err.code,
            status: err.status,
            retryAfterSeconds: err.retryAfterSeconds,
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
        showNsfw: Boolean(winner.res.user.showNsfw),
        platform: winner.res.user.platform,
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
            showNsfw: Boolean(s.res.user.showNsfw),
            platform: s.res.user.platform,
          }),
          user: s.res.user,
          subscribedCount: s.res.subscribedCommunities.length,
        })),
      });
    }

    const failures = results.filter((r) => !r.ok);
    const prioritized = pickPrioritizedLoginFailure(failures);
    const isRateLimited =
      prioritized?.code === "rate_limit_error" || prioritized?.status === 429;

    return NextResponse.json(
      {
        error: prioritized?.message || "Sign in failed.",
        code: prioritized?.code,
        detectedHost: prioritized?.host,
        ...(prioritized?.retryAfterSeconds
          ? { retryAfterSeconds: prioritized.retryAfterSeconds }
          : {}),
      },
      { status: isRateLimited ? 429 : 401 }
    );
  } catch (error) {
    const err = error as Error & {
      code?: string;
      status?: number;
      retryAfterSeconds?: number;
    };
    const isRateLimited =
      err.code === "rate_limit_error" || err.status === 429;
    return NextResponse.json(
      {
        error: err.message || "Sign in failed.",
        code: err.code,
        ...(err.retryAfterSeconds
          ? { retryAfterSeconds: err.retryAfterSeconds }
          : {}),
      },
      { status: isRateLimited ? 429 : 401 }
    );
  }
}
