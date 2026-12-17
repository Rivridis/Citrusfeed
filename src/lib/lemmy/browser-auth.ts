import { isAllowedInstanceHost } from "@/config/instances";
import {
  detectPlatformSync,
  type FediversePlatform,
} from "@/lib/fediverse/platform";
import {
  formatRateLimitMessage,
  friendlyLemmyError,
  parseLemmyResponseBody,
  parseRetryAfterSeconds,
} from "./auth-shared";

interface RawDirectLoginResponse {
  jwt?: string;
  verify_email_sent?: boolean;
  registration_created?: boolean;
}

export type DirectLoginResult =
  | { kind: "ok"; host: string; jwt: string; platform: FediversePlatform }
  | {
      kind: "error";
      host: string;
      message: string;
      code?: string;
      status: number;
      retryAfterSeconds?: number;
    }
  | { kind: "cors_or_network"; host: string };

/**
 * Authenticates directly from the user's browser against the target Lemmy or PieFed instance
 * so login requests originate from each user's own IP rather than a shared server/Worker IP.
 */
export async function directLoginOnHost(params: {
  host: string;
  usernameOrEmail: string;
  password: string;
  totpToken?: string;
  platform?: FediversePlatform;
  timeoutMs?: number;
}): Promise<DirectLoginResult> {
  const cleanHost = params.host.trim().toLowerCase();
  if (!isAllowedInstanceHost(cleanHost)) {
    return {
      kind: "error",
      host: cleanHost,
      message: "Please enter a valid server domain (e.g. lemmy.world).",
      status: 400,
    };
  }

  const effectivePlatform: FediversePlatform =
    params.platform ?? detectPlatformSync(cleanHost) ?? "lemmy";

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    params.timeoutMs ?? 10_000
  );

  try {
    if (effectivePlatform === "piefed") {
      const cleanUser = params.usernameOrEmail.trim().replace(/^@/, "");
      const atIdx = cleanUser.indexOf("@");
      const pieFedUsername = atIdx > 0 ? cleanUser.slice(0, atIdx) : cleanUser;

      const res = await fetch(`https://${cleanHost}/api/alpha/user/login`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: pieFedUsername,
          password: params.password,
        }),
        signal: controller.signal,
      });

      const text = await res.text();
      const data = parseLemmyResponseBody<{ jwt?: string; message?: string }>(
        text,
        res.status
      );
      const retryAfterSeconds = parseRetryAfterSeconds(
        res.headers?.get?.("retry-after")
      );

      if (!res.ok) {
        const message =
          res.status === 429
            ? formatRateLimitMessage(retryAfterSeconds)
            : data.message?.trim() ||
              `Incorrect PieFed username or password (${res.status}).`;
        return {
          kind: "error",
          host: cleanHost,
          message,
          code: data.error,
          status: res.status,
          retryAfterSeconds,
        };
      }

      if (!data.jwt) {
        return {
          kind: "error",
          host: cleanHost,
          message: "PieFed server did not return a session token.",
          status: 401,
        };
      }

      return {
        kind: "ok",
        host: cleanHost,
        jwt: data.jwt,
        platform: "piefed",
      };
    }

    const res = await fetch(`https://${cleanHost}/api/v3/user/login`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        username_or_email: params.usernameOrEmail,
        password: params.password,
        ...(params.totpToken ? { totp_2fa_token: params.totpToken } : {}),
      }),
      signal: controller.signal,
    });

    const text = await res.text();
    const data = parseLemmyResponseBody<RawDirectLoginResponse>(
      text,
      res.status
    );
    const retryAfterSeconds = parseRetryAfterSeconds(
      res.headers?.get?.("retry-after")
    );

    if (!res.ok) {
      const code =
        data.error || (res.status === 429 ? "rate_limit_error" : undefined);
      const message =
        code === "rate_limit_error" || res.status === 429
          ? formatRateLimitMessage(retryAfterSeconds)
          : friendlyLemmyError(
              code ?? "",
              `Sign in failed (${res.status}).`,
              data.message
            );
      return {
        kind: "error",
        host: cleanHost,
        message,
        code,
        status: res.status,
        retryAfterSeconds,
      };
    }

    if (!data.jwt) {
      if (data.verify_email_sent) {
        return {
          kind: "error",
          host: cleanHost,
          message: "Please verify your email address before signing in.",
          code: "email_not_verified",
          status: 403,
        };
      }
      return {
        kind: "error",
        host: cleanHost,
        message:
          "Your account is pending server approval. Please try signing in shortly.",
        code: "registration_application_is_pending",
        status: 403,
      };
    }

    return { kind: "ok", host: cleanHost, jwt: data.jwt, platform: "lemmy" };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        kind: "error",
        host: cleanHost,
        message: "Server took too long to respond. Please try again.",
        status: 504,
      };
    }
    return { kind: "cors_or_network", host: cleanHost };
  } finally {
    clearTimeout(timer);
  }
}
