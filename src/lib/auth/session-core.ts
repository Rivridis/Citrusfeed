import crypto from "node:crypto";
import type { FediversePlatform } from "@/lib/fediverse/platform";

export const SESSION_COOKIE_NAME = "citrusfeed_session";
export const SESSION_HINT_COOKIE_NAME = "citrusfeed_has_session";
export const ROTATION_COOKIE_NAME = "citrusfeed_signup_idx";

export interface AuthSession {
  jwt: string;
  instanceHost: string;
  username: string;
  userId: number;
  avatar?: string;
  showNsfw?: boolean;
  platform?: FediversePlatform;
  expiresAt: number;
}

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

let cachedSecretValue: string | undefined;
let cachedEncryptionKey: Buffer | undefined;

function getEncryptionKey(): Buffer {
  const secret =
    process.env.SESSION_SECRET?.trim() ||
    "citrusfeed-dev-only-secret-do-not-use-in-production";
  if (cachedEncryptionKey && cachedSecretValue === secret) {
    return cachedEncryptionKey;
  }
  cachedSecretValue = secret;
  cachedEncryptionKey = crypto.createHash("sha256").update(secret).digest();
  return cachedEncryptionKey;
}

export function encryptSession(session: AuthSession): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(session), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptSession(token: string): AuthSession | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    const parsed = JSON.parse(decrypted.toString("utf8")) as AuthSession;
    if (!parsed.jwt || !parsed.instanceHost || !parsed.username) return null;
    if (parsed.expiresAt && parsed.expiresAt < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(
  cookieHeader: string | null
): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (!key || cookies[key] !== undefined) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    try {
      cookies[key] = rawVal.includes("%")
        ? decodeURIComponent(rawVal)
        : rawVal;
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function hasCookie(request: Request, name: string): boolean {
  const header = request.headers.get("cookie");
  if (!header || !header.includes(`${name}=`)) return false;
  return parseCookieHeader(header)[name] !== undefined;
}

export function getSessionFromRequest(request: Request): AuthSession | null {
  const header = request.headers.get("cookie");
  if (!header || !header.includes(`${SESSION_COOKIE_NAME}=`)) return null;
  const token = parseCookieHeader(header)[SESSION_COOKIE_NAME];
  if (!token) return null;
  return decryptSession(token);
}

function serializeSetCookie(
  name: string,
  value: string,
  opts: {
    httpOnly?: boolean;
    sameSite?: "Lax" | "Strict" | "None";
    secure?: boolean;
    path?: string;
    maxAge?: number;
  }
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.path) parts.push(`Path=${opts.path}`);
  if (opts.httpOnly) parts.push("HttpOnly");
  if (opts.secure) parts.push("Secure");
  if (opts.sameSite) parts.push(`SameSite=${opts.sameSite}`);
  return parts.join("; ");
}

export function buildSetSessionCookieHeaders(
  data: Omit<AuthSession, "expiresAt">
): { session: AuthSession; setCookies: string[] } {
  const session: AuthSession = {
    ...data,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = process.env.NODE_ENV === "production";
  return {
    session,
    setCookies: [
      serializeSetCookie(SESSION_COOKIE_NAME, encryptSession(session), {
        httpOnly: true,
        sameSite: "Lax",
        secure,
        path: "/",
        maxAge,
      }),
      serializeSetCookie(SESSION_HINT_COOKIE_NAME, "1", {
        httpOnly: false,
        sameSite: "Lax",
        secure,
        path: "/",
        maxAge,
      }),
    ],
  };
}

export function buildClearSessionCookieHeaders(): string[] {
  return [
    serializeSetCookie(SESSION_COOKIE_NAME, "", {
      path: "/",
      maxAge: 0,
    }),
    serializeSetCookie(SESSION_HINT_COOKIE_NAME, "", {
      path: "/",
      maxAge: 0,
    }),
  ];
}

export function buildRotationCookieHeader(nextIdx: number): string {
  return serializeSetCookie(ROTATION_COOKIE_NAME, String(nextIdx), {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

interface PendingSelectionPayload {
  purpose: "account-select";
  jwt: string;
  instanceHost: string;
  username: string;
  userId: number;
  avatar?: string;
  showNsfw?: boolean;
  platform?: FediversePlatform;
  expiresAt: number;
}

export function encryptPendingSelection(
  data: Omit<AuthSession, "expiresAt">
): string {
  const payload: PendingSelectionPayload = {
    purpose: "account-select",
    ...data,
    expiresAt: Date.now() + 5 * 60 * 1000,
  };
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptPendingSelection(
  token: string
): Omit<AuthSession, "expiresAt"> | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    const parsed = JSON.parse(
      decrypted.toString("utf8")
    ) as PendingSelectionPayload;
    if (parsed.purpose !== "account-select") return null;
    if (!parsed.jwt || !parsed.instanceHost || !parsed.username) return null;
    if (!parsed.expiresAt || parsed.expiresAt < Date.now()) return null;
    return {
      jwt: parsed.jwt,
      instanceHost: parsed.instanceHost,
      username: parsed.username,
      userId: parsed.userId,
      avatar: parsed.avatar,
      showNsfw: parsed.showNsfw,
      platform: parsed.platform,
    };
  } catch {
    return null;
  }
}
