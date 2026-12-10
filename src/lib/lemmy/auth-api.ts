import { createHash } from "node:crypto";
import {
  getRotatedInstanceOrder,
  isAllowedInstanceHost,
} from "@/config/instances";
import {
  extractHost,
  formatAuthorHandle,
  formatCommunityHandle,
  normalizeSingleComment,
  normalizeVote,
  stripDomain,
  toCommunitySlug,
} from "./normalizers";
import type {
  CommentNode,
  RawLemmyCommentView,
  RawLemmyCommunity,
  RawLemmyPerson,
  RawLemmyPostView,
} from "./types";

export interface PublicUserProfile {
  id: number;
  username: string;
  handle: string;
  displayName: string;
  avatar?: string;
  instanceHost: string;
  fullHandle: string;
  showNsfw?: boolean;
  blurNsfw?: boolean;
}

export interface SubscribedCommunitySummary {
  id: number;
  slug: string;
  handle: string;
  name: string;
  title: string;
  icon?: string;
  nsfw: boolean;
  lemmyName: string;
}

export interface SignupInstanceMetadata {
  host: string;
  label: string;
  description: string;
  registrationMode: "Open" | "RequireApplication" | "Closed";
  requireEmailVerification: boolean;
  applicationQuestion?: string;
  captchaEnabled: boolean;
  captcha?: {
    uuid: string;
    png: string;
    wav?: string;
  };
}

function friendlyLemmyError(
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

async function lemmyJsonFetch<T>(
  host: string,
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<{
  ok: boolean;
  status: number;
  data: T & { error?: string; message?: string };
}> {
  const cleanHost = host.trim().toLowerCase();
  if (!isAllowedInstanceHost(cleanHost)) {
    throw new Error("Invalid server address");
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    init?.timeoutMs ?? 10_000
  );

  try {
    const res = await fetch(
      `https://${cleanHost}/api/v3/${path.replace(/^\//, "")}`,
      {
        ...init,
        headers: {
          Accept: "application/json",
          "User-Agent": "Citrusfeed/1.0 (Lemmy Web Client)",
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
          ...(init?.headers ?? {}),
        },
        signal: controller.signal,
        cache: "no-store",
      }
    );

    const text = await res.text();
    let parsed: T & { error?: string; message?: string };
    try {
      parsed = JSON.parse(text) as T & { error?: string; message?: string };
    } catch {
      parsed = { error: text } as T & { error?: string; message?: string };
    }

    return { ok: res.ok, status: res.status, data: parsed };
  } finally {
    clearTimeout(timer);
  }
}

interface RawSiteResponse {
  site_view?: {
    local_site?: {
      registration_mode?: "Open" | "RequireApplication" | "Closed";
      require_email_verification?: boolean;
      application_question?: string;
      captcha_enabled?: boolean;
      enable_nsfw?: boolean;
    };
  };
  my_user?: {
    local_user_view: {
      local_user?: {
        show_nsfw?: boolean;
        blur_nsfw?: boolean;
      };
      person: RawLemmyPerson;
    };
    follows?: Array<{
      community: RawLemmyCommunity;
    }>;
  };
}

interface RawCaptchaResponse {
  ok?: {
    uuid: string;
    png: string;
    wav?: string;
  };
}

export async function getRotatedSignupConfig(options?: {
  startIndex?: number;
  preferredHost?: string;
}): Promise<SignupInstanceMetadata> {
  const candidates = getRotatedInstanceOrder(options);

  for (const candidate of candidates) {
    try {
      const siteRes = await lemmyJsonFetch<RawSiteResponse>(
        candidate.host,
        "site",
        { method: "GET", timeoutMs: 6000 }
      );
      if (!siteRes.ok) continue;

      const ls = siteRes.data.site_view?.local_site;
      const mode = ls?.registration_mode ?? "Closed";
      if (mode === "Closed" || ls?.enable_nsfw === false) continue;

      let captcha: SignupInstanceMetadata["captcha"];
      if (ls?.captcha_enabled) {
        const capRes = await lemmyJsonFetch<RawCaptchaResponse>(
          candidate.host,
          "user/get_captcha",
          { method: "GET", timeoutMs: 7500 }
        );
        if (!capRes.ok || !capRes.data.ok?.uuid || !capRes.data.ok?.png) {
          // A broken/missing CAPTCHA makes registration impossible on this host; try next server
          continue;
        }
        captcha = {
          uuid: capRes.data.ok.uuid,
          png: capRes.data.ok.png,
          wav: capRes.data.ok.wav,
        };
      }

      return {
        host: candidate.host,
        label: candidate.label,
        description: candidate.description,
        registrationMode: mode,
        requireEmailVerification: Boolean(ls?.require_email_verification),
        applicationQuestion: ls?.application_question,
        captchaEnabled: Boolean(ls?.captcha_enabled),
        captcha,
      };
    } catch {
      continue;
    }
  }

  throw new Error("All signup servers are temporarily unreachable. Please try again.");
}

interface RawAuthResponse {
  jwt?: string;
  registration_created?: boolean;
  verify_email_sent?: boolean;
}

type CachedSiteResult = {
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
};

const userSiteCache = new Map<
  string,
  { expiresAt: number; promise: Promise<CachedSiteResult> }
>();

function userSiteCacheKey(instanceHost: string, jwt: string): string {
  const digest = createHash("sha256").update(jwt).digest("hex").slice(0, 16);
  return `${instanceHost}:${digest}`;
}

export function invalidateUserSiteCache(instanceHost: string, jwt: string): void {
  userSiteCache.delete(userSiteCacheKey(instanceHost, jwt));
}

export async function fetchAuthenticatedUserSite(
  instanceHost: string,
  jwt: string
): Promise<CachedSiteResult> {
  const key = userSiteCacheKey(instanceHost, jwt);
  const now = Date.now();
  const cached = userSiteCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }

  const promise = (async (): Promise<CachedSiteResult> => {
    const res = await lemmyJsonFetch<RawSiteResponse>(instanceHost, "site", {
      method: "GET",
      headers: { Authorization: `Bearer ${jwt}` },
    });

    if (!res.ok || !res.data.my_user?.local_user_view?.person) {
      throw new Error("Session expired or invalid");
    }

    const person = res.data.my_user.local_user_view.person;
    const localUser = res.data.my_user.local_user_view.local_user;
    const cleanName = stripDomain(person.name);

    const subscribedCommunities: SubscribedCommunitySummary[] = (
      res.data.my_user.follows ?? []
    ).map((f) => {
      const c = f.community;
      const host = extractHost(c.actor_id) || instanceHost;
      const name = stripDomain(c.name);
      return {
        id: c.id,
        slug: toCommunitySlug(c),
        handle: formatCommunityHandle(c.name),
        name,
        title: c.title || name,
        icon: c.icon,
        nsfw: Boolean(c.nsfw),
        lemmyName: `${name}@${host}`,
      };
    });

    return {
      user: {
        id: person.id,
        username: cleanName,
        handle: formatAuthorHandle(cleanName),
        displayName: person.display_name || cleanName,
        avatar: person.avatar,
        instanceHost,
        fullHandle: `${cleanName}@${instanceHost}`,
        showNsfw: localUser?.show_nsfw ?? true,
        blurNsfw: localUser?.blur_nsfw ?? true,
      },
      subscribedCommunities,
    };
  })().catch((err) => {
    userSiteCache.delete(key);
    throw err;
  });

  if (userSiteCache.size > 100) {
    const oldest = userSiteCache.keys().next().value;
    if (oldest) userSiteCache.delete(oldest);
  }
  userSiteCache.set(key, { expiresAt: now + 15_000, promise });

  return promise;
}

export async function updateUserNsfwSettings(params: {
  instanceHost: string;
  jwt: string;
  showNsfw?: boolean;
  blurNsfw?: boolean;
}): Promise<{
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
}> {
  const res = await lemmyJsonFetch<Record<string, unknown>>(
    params.instanceHost,
    "user/save_user_settings",
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${params.jwt}` },
      body: JSON.stringify({
        ...(params.showNsfw !== undefined ? { show_nsfw: params.showNsfw } : {}),
        ...(params.blurNsfw !== undefined ? { blur_nsfw: params.blurNsfw } : {}),
      }),
    }
  );

  if (!res.ok) {
    throw new Error(
      friendlyLemmyError(
        res.data.error ?? "",
        "Could not save NSFW preference.",
        res.data.message
      )
    );
  }

  invalidateUserSiteCache(params.instanceHost, params.jwt);
  return fetchAuthenticatedUserSite(params.instanceHost, params.jwt);
}

export async function loginToInstance(params: {
  instanceHost: string;
  usernameOrEmail: string;
  password: string;
  totpToken?: string;
}): Promise<{
  jwt: string;
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
}> {
  const res = await lemmyJsonFetch<RawAuthResponse>(
    params.instanceHost,
    "user/login",
    {
      method: "POST",
      body: JSON.stringify({
        username_or_email: params.usernameOrEmail,
        password: params.password,
        ...(params.totpToken ? { totp_2fa_token: params.totpToken } : {}),
      }),
    }
  );

  if (!res.ok) {
    const code = res.data.error ?? "";
    const err = new Error(
      friendlyLemmyError(
        code,
        `Sign in failed (${res.status}).`,
        res.data.message
      )
    ) as Error & { code?: string };
    err.code = code;
    throw err;
  }

  if (!res.data.jwt) {
    if (res.data.verify_email_sent) {
      throw new Error(
        "Please verify your email address before signing in."
      );
    }
    throw new Error(
      "Your account is pending server approval. Please try signing in shortly."
    );
  }

  const siteData = await fetchAuthenticatedUserSite(
    params.instanceHost,
    res.data.jwt
  );

  return {
    jwt: res.data.jwt,
    ...siteData,
  };
}

export async function registerOnInstance(params: {
  instanceHost: string;
  username: string;
  password: string;
  passwordVerify: string;
  email?: string;
  answer?: string;
  captchaUuid?: string;
  captchaAnswer?: string;
}): Promise<{
  jwt?: string;
  verifyEmailSent: boolean;
  registrationCreated: boolean;
}> {
  const res = await lemmyJsonFetch<RawAuthResponse>(
    params.instanceHost,
    "user/register",
    {
      method: "POST",
      body: JSON.stringify({
        username: params.username.trim(),
        password: params.password,
        password_verify: params.passwordVerify,
        show_nsfw: true,
        ...(params.email?.trim() ? { email: params.email.trim() } : {}),
        ...(params.answer?.trim() ? { answer: params.answer.trim() } : {}),
        ...(params.captchaUuid ? { captcha_uuid: params.captchaUuid } : {}),
        ...(params.captchaAnswer?.trim()
          ? { captcha_answer: params.captchaAnswer.trim() }
          : {}),
      }),
    }
  );

  if (!res.ok) {
    const code = res.data.error ?? "";
    const err = new Error(
      friendlyLemmyError(
        code,
        `Could not create account (${res.status}).`,
        res.data.message
      )
    ) as Error & { code?: string };
    err.code = code;
    throw err;
  }

  return {
    jwt: res.data.jwt,
    verifyEmailSent: Boolean(res.data.verify_email_sent),
    registrationCreated: Boolean(res.data.registration_created),
  };
}

interface RawCommunityDetailRes {
  community_view?: {
    community: RawLemmyCommunity;
  };
}

interface RawResolveObjectRes {
  community?: {
    community: RawLemmyCommunity;
  };
}

/**
 * Resolves a community handle (`games@lemmy.world` or `technology`) to its
 * local database ID on the user's home instance, then calls `/community/follow`.
 */
export async function followCommunityOnInstance(params: {
  instanceHost: string;
  jwt: string;
  lemmyName: string;
  follow: boolean;
}): Promise<SubscribedCommunitySummary> {
  const { instanceHost, jwt, lemmyName, follow } = params;
  const authHeader = { Authorization: `Bearer ${jwt}` };

  let localCommunity: RawLemmyCommunity | undefined;

  const lookup = await lemmyJsonFetch<RawCommunityDetailRes>(
    instanceHost,
    `community?name=${encodeURIComponent(lemmyName)}`,
    { method: "GET", headers: authHeader }
  );
  if (lookup.ok && lookup.data.community_view?.community) {
    localCommunity = lookup.data.community_view.community;
  } else if (lemmyName.includes("@")) {
    const [cName, cHost] = lemmyName.split("@");
    const actorUrl = `https://${cHost}/c/${cName}`;
    const resolved = await lemmyJsonFetch<RawResolveObjectRes>(
      instanceHost,
      `resolve_object?q=${encodeURIComponent(actorUrl)}`,
      { method: "GET", headers: authHeader }
    );
    localCommunity = resolved.data.community?.community;
  }

  if (!localCommunity) {
    throw new Error(`Could not find community ${lemmyName}`);
  }

  const followRes = await lemmyJsonFetch<RawCommunityDetailRes>(
    instanceHost,
    "community/follow",
    {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({
        community_id: localCommunity.id,
        follow,
      }),
    }
  );

  if (!followRes.ok) {
    throw new Error(
      friendlyLemmyError(
        followRes.data.error ?? "",
        "Could not update community subscription."
      )
    );
  }

  const finalCommunity =
    followRes.data.community_view?.community ?? localCommunity;
  const host = extractHost(finalCommunity.actor_id) || instanceHost;
  const name = stripDomain(finalCommunity.name);

  invalidateUserSiteCache(instanceHost, jwt);

  return {
    id: finalCommunity.id,
    slug: toCommunitySlug(finalCommunity),
    handle: formatCommunityHandle(finalCommunity.name),
    name,
    title: finalCommunity.title || name,
    icon: finalCommunity.icon,
    nsfw: Boolean(finalCommunity.nsfw),
    lemmyName: `${name}@${host}`,
  };
}

interface RawResolveContentRes {
  post?: { post?: { id: number } };
  comment?: { comment?: { id: number } };
}

const resolvedObjectIdCache = new Map<string, number>();

async function resolveLocalObjectId(params: {
  instanceHost: string;
  jwt: string;
  kind: "post" | "comment";
  id: number;
  apId?: string;
  sourceHost?: string;
}): Promise<number> {
  const { instanceHost, jwt, kind, id, apId, sourceHost } = params;
  if (!apId || (sourceHost && sourceHost.toLowerCase() === instanceHost.toLowerCase())) {
    return id;
  }

  const cacheKey = `${instanceHost}:${kind}:${apId}`;
  const cached = resolvedObjectIdCache.get(cacheKey);
  if (cached) return cached;

  try {
    const resolved = await lemmyJsonFetch<RawResolveContentRes>(
      instanceHost,
      `resolve_object?q=${encodeURIComponent(apId)}`,
      { method: "GET", headers: { Authorization: `Bearer ${jwt}` } }
    );
    const localId =
      kind === "post"
        ? resolved.data.post?.post?.id
        : resolved.data.comment?.comment?.id;

    if (typeof localId === "number" && localId > 0) {
      if (resolvedObjectIdCache.size > 400) {
        const oldest = resolvedObjectIdCache.keys().next().value;
        if (oldest) resolvedObjectIdCache.delete(oldest);
      }
      resolvedObjectIdCache.set(cacheKey, localId);
      return localId;
    }
  } catch {
    // Fall back to direct ID if resolve_object fails
  }

  return id;
}

export async function voteOnInstance(params: {
  instanceHost: string;
  jwt: string;
  kind: "post" | "comment";
  id: number;
  score: -1 | 0 | 1;
  apId?: string;
  sourceHost?: string;
}): Promise<{ score: number; myVote: -1 | 0 | 1 }> {
  const { instanceHost, jwt, kind, id, score, apId, sourceHost } = params;
  const localId = await resolveLocalObjectId({
    instanceHost,
    jwt,
    kind,
    id,
    apId,
    sourceHost,
  });

  if (kind === "post") {
    const res = await lemmyJsonFetch<{ post_view?: RawLemmyPostView }>(
      instanceHost,
      "post/like",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ post_id: localId, score }),
      }
    );
    if (!res.ok || !res.data.post_view) {
      throw new Error(
        friendlyLemmyError(res.data.error ?? "", "Could not save vote.", res.data.message)
      );
    }
    return {
      score: res.data.post_view.counts.score,
      myVote: normalizeVote(res.data.post_view.my_vote) ?? score,
    };
  }

  const res = await lemmyJsonFetch<{ comment_view?: RawLemmyCommentView }>(
    instanceHost,
    "comment/like",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({ comment_id: localId, score }),
    }
  );
  if (!res.ok || !res.data.comment_view) {
    throw new Error(
      friendlyLemmyError(res.data.error ?? "", "Could not save vote.", res.data.message)
    );
  }
  return {
    score: res.data.comment_view.counts.score,
    myVote: normalizeVote(res.data.comment_view.my_vote) ?? score,
  };
}

export async function createCommentOnInstance(params: {
  instanceHost: string;
  jwt: string;
  postId: number;
  parentId?: number;
  content: string;
  postApId?: string;
  parentApId?: string;
  sourceHost?: string;
}): Promise<CommentNode> {
  const {
    instanceHost,
    jwt,
    postId,
    parentId,
    content,
    postApId,
    parentApId,
    sourceHost,
  } = params;

  const localPostId = await resolveLocalObjectId({
    instanceHost,
    jwt,
    kind: "post",
    id: postId,
    apId: postApId,
    sourceHost,
  });

  const localParentId = parentId
    ? await resolveLocalObjectId({
        instanceHost,
        jwt,
        kind: "comment",
        id: parentId,
        apId: parentApId,
        sourceHost,
      })
    : undefined;

  const res = await lemmyJsonFetch<{ comment_view?: RawLemmyCommentView }>(
    instanceHost,
    "comment",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({
        post_id: localPostId,
        content,
        ...(localParentId ? { parent_id: localParentId } : {}),
      }),
    }
  );

  if (!res.ok || !res.data.comment_view) {
    throw new Error(
      friendlyLemmyError(
        res.data.error ?? "",
        "Could not post comment.",
        res.data.message
      )
    );
  }

  return normalizeSingleComment(res.data.comment_view, instanceHost);
}

export async function editCommentOnInstance(params: {
  instanceHost: string;
  jwt: string;
  commentId: number;
  content: string;
  apId?: string;
  sourceHost?: string;
}): Promise<CommentNode> {
  const { instanceHost, jwt, commentId, content, apId, sourceHost } = params;
  const localCommentId = await resolveLocalObjectId({
    instanceHost,
    jwt,
    kind: "comment",
    id: commentId,
    apId,
    sourceHost,
  });

  const res = await lemmyJsonFetch<{ comment_view?: RawLemmyCommentView }>(
    instanceHost,
    "comment",
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({
        comment_id: localCommentId,
        content,
      }),
    }
  );

  if (!res.ok || !res.data.comment_view) {
    throw new Error(
      friendlyLemmyError(
        res.data.error ?? "",
        "Could not update comment.",
        res.data.message
      )
    );
  }

  return normalizeSingleComment(res.data.comment_view, instanceHost);
}

export async function deleteCommentOnInstance(params: {
  instanceHost: string;
  jwt: string;
  commentId: number;
  apId?: string;
  sourceHost?: string;
}): Promise<CommentNode> {
  const { instanceHost, jwt, commentId, apId, sourceHost } = params;
  const localCommentId = await resolveLocalObjectId({
    instanceHost,
    jwt,
    kind: "comment",
    id: commentId,
    apId,
    sourceHost,
  });

  const res = await lemmyJsonFetch<{ comment_view?: RawLemmyCommentView }>(
    instanceHost,
    "comment/delete",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({
        comment_id: localCommentId,
        deleted: true,
      }),
    }
  );

  if (!res.ok || !res.data.comment_view) {
    throw new Error(
      friendlyLemmyError(
        res.data.error ?? "",
        "Could not delete comment.",
        res.data.message
      )
    );
  }

  return normalizeSingleComment(res.data.comment_view, instanceHost);
}
