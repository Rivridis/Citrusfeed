import {
  isAllowedInstanceHost,
  parseLoginIdentifier,
  SIGNUP_INSTANCES,
} from "@/config/instances";
import {
  DEFAULT_PIEFED_HOST,
  type FediversePlatform,
  KNOWN_PIEFED_HOSTS,
} from "@/lib/fediverse/platform";

const SUPPORTED_HOST_SET = new Set(
  SIGNUP_INSTANCES.map((inst) => inst.host.toLowerCase())
);

const ACCOUNT_PRIORITY_ERROR_CODES = new Set([
  "missing_totp_token",
  "incorrect_totp_token",
  "email_not_verified",
  "registration_application_is_pending",
  "registration_denied",
]);

export interface LoginFailure {
  host?: string;
  message: string;
  code?: string;
  status?: number;
  retryAfterSeconds?: number;
}

export function normalizeCustomHost(raw?: string): string | undefined {
  const trimmed = raw?.trim().toLowerCase() ?? "";
  if (!trimmed || trimmed === "auto") return undefined;
  return trimmed.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

export function resolveLoginTargets(params: {
  rawIdentifier: string;
  customHost?: string;
  platform?: FediversePlatform;
}):
  | {
      ok: true;
      loginIdentifier: string;
      candidateHosts: string[];
      platform?: FediversePlatform;
    }
  | { ok: false; error: string } {
  const rawIdentifier = params.rawIdentifier.trim();
  const customHost = normalizeCustomHost(params.customHost);

  if (params.platform === "piefed") {
    const effectiveHost = customHost || DEFAULT_PIEFED_HOST;
    if (!isAllowedInstanceHost(effectiveHost)) {
      return {
        ok: false,
        error: "Please enter a valid PieFed server domain (e.g. piefed.social).",
      };
    }
    const parsed = parseLoginIdentifier(rawIdentifier, effectiveHost);
    const localUsername = parsed.usernameOrEmail.replace(/^@/, "");
    const atIdx = localUsername.indexOf("@");
    return {
      ok: true,
      loginIdentifier:
        atIdx > 0 ? localUsername.slice(0, atIdx) : localUsername,
      candidateHosts: [parsed.instanceHost],
      platform: "piefed",
    };
  }

  if (customHost) {
    if (!isAllowedInstanceHost(customHost)) {
      return {
        ok: false,
        error: "Please enter a valid server domain (e.g. lemmy.world).",
      };
    }
    const parsed = parseLoginIdentifier(rawIdentifier, customHost);
    return {
      ok: true,
      loginIdentifier: parsed.usernameOrEmail,
      candidateHosts: [parsed.instanceHost],
    };
  }

  // Support explicit @user@host handles without requiring the custom server drawer
  if (rawIdentifier.startsWith("@")) {
    const withoutAt = rawIdentifier.slice(1);
    const atIndex = withoutAt.lastIndexOf("@");
    if (atIndex > 0) {
      const username = withoutAt.slice(0, atIndex).trim();
      const host = withoutAt.slice(atIndex + 1).trim().toLowerCase();
      if (username && isAllowedInstanceHost(host)) {
        return {
          ok: true,
          loginIdentifier: username,
          candidateHosts: [host],
        };
      }
    }
    return {
      ok: false,
      error: "Please enter your email address (or specify a custom server).",
    };
  }

  const atIndex = rawIdentifier.lastIndexOf("@");
  if (atIndex > 0) {
    const localPart = rawIdentifier.slice(0, atIndex).trim();
    const domainPart = rawIdentifier.slice(atIndex + 1).trim().toLowerCase();
    // If the domain matches one of our known Lemmy or PieFed hubs, target only that host
    if (
      localPart &&
      (SUPPORTED_HOST_SET.has(domainPart) || KNOWN_PIEFED_HOSTS.has(domainPart))
    ) {
      return {
        ok: true,
        loginIdentifier: localPart,
        candidateHosts: [domainPart],
        ...(KNOWN_PIEFED_HOSTS.has(domainPart)
          ? { platform: "piefed" as const }
          : {}),
      };
    }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawIdentifier)) {
    return {
      ok: false,
      error: "Please enter your email address (or specify a custom server).",
    };
  }

  return {
    ok: true,
    loginIdentifier: rawIdentifier,
    candidateHosts: SIGNUP_INSTANCES.map((i) => i.host),
  };
}

export function parseRetryAfterSeconds(
  headerValue: string | null | undefined
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return secs > 0 ? secs : undefined;
  }

  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const diffSecs = Math.ceil((dateMs - Date.now()) / 1000);
    return diffSecs > 0 ? diffSecs : undefined;
  }

  return undefined;
}

export function formatRateLimitMessage(retryAfterSeconds?: number): string {
  if (
    typeof retryAfterSeconds === "number" &&
    Number.isFinite(retryAfterSeconds) &&
    retryAfterSeconds > 0 &&
    retryAfterSeconds <= 3600
  ) {
    const rounded = Math.ceil(retryAfterSeconds);
    return `Too many sign-in attempts. Please wait ${rounded} ${
      rounded === 1 ? "second" : "seconds"
    } and try again.`;
  }
  return "Too many attempts. Please wait a moment and try again.";
}

export function parseLemmyResponseBody<T>(
  text: string,
  status: number
): T & { error?: string; message?: string } {
  try {
    const parsed = JSON.parse(text) as T & { error?: string; message?: string };
    if (status === 429 && !parsed.error) {
      parsed.error = "rate_limit_error";
    }
    return parsed;
  } catch {
    const trimmed = text.trim();
    if (status === 429) {
      return { error: "rate_limit_error" } as T & {
        error?: string;
        message?: string;
      };
    }
    // Never surface raw HTML error pages from reverse proxies/CDNs
    if (!trimmed || trimmed.startsWith("<")) {
      return {} as T & { error?: string; message?: string };
    }
    return { error: trimmed } as T & { error?: string; message?: string };
  }
}

export function friendlyLemmyError(
  code: string,
  fallback: string,
  serverMessage?: string
): string {
  const cleanCode = code.trim();
  const cleanMsg = serverMessage?.trim();

  const map: Record<string, string> = {
    incorrect_login: "Incorrect email, username, or password.",
    missing_totp_token: "Two-factor authentication code is required.",
    incorrect_totp_token: "Invalid 2FA code. Please try again.",
    email_not_verified:
      "Please verify your email first (check your inbox or spam folder).",
    registration_application_is_pending:
      "Your registration is still awaiting moderator approval on this server.",
    registration_denied:
      "Your registration application was denied by this server.",
    captcha_incorrect: "The CAPTCHA code didn't match. Please try the new one.",
    password_incorrect: "Incorrect password.",
    invalid_password:
      "Password does not meet server requirements (use 10–60 characters).",
    password_length_too_short:
      "Password is too short (minimum 10 characters).",
    passwords_do_not_match: "Passwords do not match.",
    passwords_dont_match: "Passwords do not match.",
    username_taken: "That username is already taken on this server.",
    user_already_exists: "That username is already taken on this server.",
    email_required: "An email address is required on this server.",
    invalid_email:
      "Please enter a valid email address (temporary/disposable email domains are often blocked).",
    email_already_exists:
      "An account with that email already exists on this server.",
    email_domain_blocked:
      "That email provider is blocked by this server. Please use a standard email address.",
    domain_blocked:
      "That email provider is blocked by this server. Please use a standard email address.",
    invalid_username:
      "Username must be 3+ characters using only letters, numbers, and underscores.",
    registration_application_answer_required:
      "Please answer the server verification question above.",
    missing_application_answer:
      "Please answer the server verification question above.",
    application_question_answer_too_short:
      "Your verification answer is too short for this server's requirements.",
    invalid_application_answer:
      "Your verification answer did not match this server's requirements.",
    registration_closed:
      "Signups are temporarily closed on this server. Click Switch to try another server.",
    rate_limit_error: "Too many attempts. Please wait a moment and try again.",
    couldnt_find_community: "Could not locate that community right now.",
    downvotes_are_disabled: "Downvotes are disabled on this server.",
    post_is_locked: "Comments are locked on this post.",
    couldnt_find_post: "Could not locate that post on your server.",
    couldnt_find_comment: "Could not locate that comment on your server.",
    no_comment_edit_allowed: "You can only edit or delete your own comments.",
    no_post_edit_allowed: "You can only edit or delete your own posts.",
    only_mods_can_post_in_community:
      "Only moderators can post in this community.",
    community_is_posting_restricted:
      "Posting is restricted to moderators in this community.",
    community_is_banned: "This community is currently unavailable for posting.",
    invalid_url: "Please enter a valid http:// or https:// URL.",
    post_title_too_long: "Post title exceeds this server's character limit.",
    not_logged_in: "Your session expired. Please sign in again.",
    image_upload_failed: "Could not upload image. Please try another file.",
  };

  const mapped = map[cleanCode];
  if (mapped && cleanMsg && cleanMsg !== cleanCode) {
    return `${mapped} (${cleanMsg})`;
  }
  if (mapped) return mapped;
  if (cleanMsg) return cleanMsg;
  if (cleanCode) {
    const humanized = cleanCode.replace(/_/g, " ");
    return humanized.charAt(0).toUpperCase() + humanized.slice(1) + ".";
  }
  return fallback;
}

export function pickPrioritizedLoginFailure<T extends LoginFailure>(
  failures: T[]
): T | undefined {
  if (failures.length === 0) return undefined;
  return (
    failures.find(
      (f) => f.code && ACCOUNT_PRIORITY_ERROR_CODES.has(f.code)
    ) ??
    failures.find(
      (f) => f.code === "rate_limit_error" || f.status === 429
    ) ??
    failures[0]
  );
}
