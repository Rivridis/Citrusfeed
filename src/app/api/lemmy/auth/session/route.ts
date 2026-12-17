import { NextRequest, NextResponse } from "next/server";
import { isAllowedInstanceHost } from "@/config/instances";
import {
  encryptPendingSelection,
  setSessionCookie,
} from "@/lib/auth/session";
import type { FediversePlatform } from "@/lib/fediverse/platform";
import { fetchAuthenticatedUserSite } from "@/lib/lemmy/auth-api";
import { normalizeCustomHost } from "@/lib/lemmy/auth-shared";

interface SessionAccountInput {
  instanceHost?: string;
  jwt?: string;
  platform?: FediversePlatform;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      accounts?: SessionAccountInput[];
    };

    const rawAccounts = Array.isArray(body.accounts) ? body.accounts : [];
    if (rawAccounts.length === 0 || rawAccounts.length > 10) {
      return NextResponse.json(
        { error: "Invalid sign-in session payload." },
        { status: 400 }
      );
    }

    const deduped = new Map<
      string,
      { jwt: string; platform?: FediversePlatform }
    >();
    for (const item of rawAccounts) {
      const host = normalizeCustomHost(item.instanceHost);
      const jwt = item.jwt?.trim() ?? "";
      if (!host || !isAllowedInstanceHost(host) || !jwt) {
        return NextResponse.json(
          { error: "Please enter a valid server domain (e.g. lemmy.world)." },
          { status: 400 }
        );
      }
      if (!deduped.has(host)) {
        deduped.set(host, {
          jwt,
          platform:
            item.platform === "piefed" || item.platform === "lemmy"
              ? item.platform
              : undefined,
        });
      }
    }

    const verified = await Promise.allSettled(
      Array.from(deduped.entries()).map(async ([host, entry]) => {
        const siteData = await fetchAuthenticatedUserSite(
          host,
          entry.jwt,
          entry.platform
        );
        return { host, jwt: entry.jwt, ...siteData };
      })
    );

    const successes = verified
      .filter(
        (
          r
        ): r is PromiseFulfilledResult<{
          host: string;
          jwt: string;
          user: Awaited<ReturnType<typeof fetchAuthenticatedUserSite>>["user"];
          subscribedCommunities: Awaited<
            ReturnType<typeof fetchAuthenticatedUserSite>
          >["subscribedCommunities"];
        }> => r.status === "fulfilled"
      )
      .map((r) => r.value);

    if (successes.length === 1) {
      const winner = successes[0];
      await setSessionCookie({
        jwt: winner.jwt,
        instanceHost: winner.host,
        username: winner.user.username,
        userId: winner.user.id,
        avatar: winner.user.avatar,
        showNsfw: Boolean(winner.user.showNsfw),
        platform: winner.user.platform,
      });

      return NextResponse.json({
        user: winner.user,
        subscribedCommunities: winner.subscribedCommunities,
      });
    }

    if (successes.length > 1) {
      return NextResponse.json({
        multipleAccounts: true,
        accounts: successes.map((s) => ({
          selectionToken: encryptPendingSelection({
            jwt: s.jwt,
            instanceHost: s.host,
            username: s.user.username,
            userId: s.user.id,
            avatar: s.user.avatar,
            showNsfw: Boolean(s.user.showNsfw),
            platform: s.user.platform,
          }),
          user: s.user,
          subscribedCount: s.subscribedCommunities.length,
        })),
      });
    }

    return NextResponse.json(
      { error: "Could not verify sign in session. Please try again." },
      { status: 401 }
    );
  } catch {
    return NextResponse.json(
      { error: "Could not complete sign in. Please try again." },
      { status: 401 }
    );
  }
}
