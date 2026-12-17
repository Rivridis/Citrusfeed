import { cookies } from "next/headers";
import { cache } from "react";
import {
  type AuthSession,
  decryptSession,
  encryptSession,
  SESSION_COOKIE_NAME,
  SESSION_HINT_COOKIE_NAME,
  SESSION_TTL_MS,
} from "./session-core";

export {
  buildClearSessionCookieHeaders,
  buildRotationCookieHeader,
  buildSetSessionCookieHeaders,
  decryptPendingSelection,
  decryptSession,
  encryptPendingSelection,
  encryptSession,
  getSessionFromRequest,
  hasCookie,
  parseCookieHeader,
  ROTATION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_HINT_COOKIE_NAME,
  SESSION_TTL_MS,
  type AuthSession,
} from "./session-core";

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
