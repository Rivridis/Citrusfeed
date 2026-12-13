import crypto from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";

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
  expiresAt: number;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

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

export const getSession = cache(async (): Promise<AuthSession | null> => {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;
    return decryptSession(token);
  } catch {
    return null;
  }
});

export async function setSessionCookie(
  data: Omit<AuthSession, "expiresAt">
): Promise<AuthSession> {
  const session: AuthSession = {
    ...data,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  const cookieStore = await cookies();
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = process.env.NODE_ENV === "production";
  cookieStore.set(SESSION_COOKIE_NAME, encryptSession(session), {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge,
  });
  cookieStore.set(SESSION_HINT_COOKIE_NAME, "1", {
    httpOnly: false,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge,
  });
  return session;
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(SESSION_HINT_COOKIE_NAME);
}

interface PendingSelectionPayload {
  purpose: "account-select";
  jwt: string;
  instanceHost: string;
  username: string;
  userId: number;
  avatar?: string;
  showNsfw?: boolean;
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
    };
  } catch {
    return null;
  }
}
