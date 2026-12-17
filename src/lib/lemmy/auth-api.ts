import { createHash } from "node:crypto";
import {
  getRotatedInstanceOrder,
  isAllowedInstanceHost,
} from "@/config/instances";
import {
  detectInstancePlatform,
  detectPlatformSync,
  type FediversePlatform,
} from "@/lib/fediverse/platform";
import {
  createPieFedComment,
  createPieFedPost,
  deletePieFedComment,
  deletePieFedPost,
  editPieFedComment,
  editPieFedPost,
  fetchAuthenticatedPieFedSite,
  followPieFedCommunity,
  loginToPieFedInstance,
  updatePieFedNsfwSettings,
  uploadImageToPieFedInstance,
  votePieFedOnInstance,
} from "@/lib/piefed/api";
import {
  formatRateLimitMessage,
  friendlyLemmyError,
  parseLemmyResponseBody,
  parseRetryAfterSeconds,
} from "./auth-shared";
import {
  extractHost,
  formatAuthorHandle,
  formatCommunityHandle,
  normalizePost,
  normalizeSingleComment,
  normalizeVote,
  stripDomain,
  toCommunitySlug,
} from "./normalizers";
import type {
  CommentNode,
  FeedPost,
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
  platform?: FediversePlatform;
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

async function lemmyJsonFetch<T>(
  host: string,
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<{
  ok: boolean;
  status: number;
  retryAfterSeconds?: number;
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
    const parsed = parseLemmyResponseBody<T>(text, res.status);
    const retryAfterSeconds = parseRetryAfterSeconds(
      res.headers?.get?.("retry-after")
    );

    return { ok: res.ok, status: res.status, retryAfterSeconds, data: parsed };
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
  jwt: string,
  platform?: FediversePlatform
): Promise<CachedSiteResult> {
  const key = userSiteCacheKey(instanceHost, jwt);
  const now = Date.now();
  const cached = userSiteCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }

  const promise = (async (): Promise<CachedSiteResult> => {
    const resolvedPlatform =
      platform ?? (await detectInstancePlatform(instanceHost));
    if (resolvedPlatform === "piefed") {
      return fetchAuthenticatedPieFedSite(instanceHost, jwt);
    }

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
        showNsfw: localUser?.show_nsfw ?? false,
        blurNsfw: localUser?.blur_nsfw ?? true,
        platform: "lemmy",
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
  platform?: FediversePlatform;
}): Promise<{
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
}> {
  const effectivePlatform =
    params.platform ?? detectPlatformSync(params.instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    await updatePieFedNsfwSettings({
      instanceHost: params.instanceHost,
      jwt: params.jwt,
      showNsfw: Boolean(params.showNsfw),
    });
    invalidateUserSiteCache(params.instanceHost, params.jwt);
    return fetchAuthenticatedUserSite(params.instanceHost, params.jwt, "piefed");
  }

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
  platform?: FediversePlatform;
}): Promise<{
  jwt: string;
  user: PublicUserProfile;
  subscribedCommunities: SubscribedCommunitySummary[];
}> {
  const resolvedPlatform =
    params.platform ?? (await detectInstancePlatform(params.instanceHost));
  if (resolvedPlatform === "piefed") {
    return loginToPieFedInstance({
      instanceHost: params.instanceHost,
      username: params.usernameOrEmail,
      password: params.password,
    });
  }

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
    const code =
      res.data.error ?? (res.status === 429 ? "rate_limit_error" : "");
    const message =
      code === "rate_limit_error" || res.status === 429
        ? formatRateLimitMessage(res.retryAfterSeconds)
        : friendlyLemmyError(
            code,
            `Sign in failed (${res.status}).`,
            res.data.message
          );
    const err = new Error(message) as Error & {
      code?: string;
      status?: number;
      retryAfterSeconds?: number;
    };
    err.code = code || undefined;
    err.status = res.status;
    err.retryAfterSeconds = res.retryAfterSeconds;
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
    res.data.jwt,
    "lemmy"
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
        show_nsfw: false,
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
 * local database record on the user's home instance.
 */
async function resolveLocalCommunity(params: {
  instanceHost: string;
  jwt: string;
  lemmyName: string;
}): Promise<RawLemmyCommunity> {
  const { instanceHost, jwt, lemmyName } = params;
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

  return localCommunity;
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
  platform?: FediversePlatform;
}): Promise<SubscribedCommunitySummary> {
  const { instanceHost, jwt, lemmyName, follow } = params;
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    const summary = await followPieFedCommunity({
      instanceHost,
      jwt,
      lemmyName,
      follow,
    });
    invalidateUserSiteCache(instanceHost, jwt);
    return summary;
  }

  const authHeader = { Authorization: `Bearer ${jwt}` };
  const localCommunity = await resolveLocalCommunity({
    instanceHost,
    jwt,
    lemmyName,
  });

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
  platform?: FediversePlatform;
}): Promise<{ score: number; myVote: -1 | 0 | 1 }> {
  const { instanceHost, jwt, kind, id, score, apId, sourceHost } = params;
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    return votePieFedOnInstance({
      instanceHost,
      jwt,
      kind,
      id,
      score,
      apId,
      sourceHost,
    });
  }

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
  platform?: FediversePlatform;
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
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    return createPieFedComment({
      instanceHost,
      jwt,
      postId,
      parentId,
      content,
      postApId,
      parentApId,
      sourceHost,
    });
  }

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
  platform?: FediversePlatform;
}): Promise<CommentNode> {
  const { instanceHost, jwt, commentId, content, apId, sourceHost } = params;
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    return editPieFedComment({
      instanceHost,
      jwt,
      commentId,
      content,
      apId,
      sourceHost,
    });
  }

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
  platform?: FediversePlatform;
}): Promise<CommentNode> {
  const { instanceHost, jwt, commentId, apId, sourceHost } = params;
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    return deletePieFedComment({
      instanceHost,
      jwt,
      commentId,
      apId,
      sourceHost,
    });
  }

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

export async function createPostOnInstance(params: {
  instanceHost: string;
  jwt: string;
  lemmyName: string;
  title: string;
  body?: string;
  url?: string;
  nsfw?: boolean;
  platform?: FediversePlatform;
}): Promise<FeedPost> {
  const { instanceHost, jwt, lemmyName, title, body, url, nsfw } = params;
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    return createPieFedPost({
      instanceHost,
      jwt,
      lemmyName,
      title,
      body,
      url,
      nsfw,
    });
  }

  const localCommunity = await resolveLocalCommunity({
    instanceHost,
    jwt,
    lemmyName,
  });

  const res = await lemmyJsonFetch<{ post_view?: RawLemmyPostView }>(
    instanceHost,
    "post",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({
        community_id: localCommunity.id,
        name: title,
        ...(body ? { body } : {}),
        ...(url ? { url } : {}),
        ...(nsfw !== undefined ? { nsfw } : {}),
      }),
    }
  );

  if (!res.ok || !res.data.post_view) {
    throw new Error(
      friendlyLemmyError(
        res.data.error ?? "",
        "Could not create post.",
        res.data.message
      )
    );
  }

  return normalizePost(res.data.post_view, instanceHost);
}

export async function editPostOnInstance(params: {
  instanceHost: string;
  jwt: string;
  postId: number;
  title: string;
  body?: string;
  url?: string;
  nsfw?: boolean;
  apId?: string;
  sourceHost?: string;
  platform?: FediversePlatform;
}): Promise<FeedPost> {
  const {
    instanceHost,
    jwt,
    postId,
    title,
    body,
    url,
    nsfw,
    apId,
    sourceHost,
  } = params;
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    return editPieFedPost({
      instanceHost,
      jwt,
      postId,
      title,
      body,
      url,
      nsfw,
      apId,
      sourceHost,
    });
  }

  const localPostId = await resolveLocalObjectId({
    instanceHost,
    jwt,
    kind: "post",
    id: postId,
    apId,
    sourceHost,
  });

  const res = await lemmyJsonFetch<{ post_view?: RawLemmyPostView }>(
    instanceHost,
    "post",
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({
        post_id: localPostId,
        name: title,
        body: body ?? "",
        ...(url !== undefined ? { url } : {}),
        ...(nsfw !== undefined ? { nsfw } : {}),
      }),
    }
  );

  if (!res.ok || !res.data.post_view) {
    throw new Error(
      friendlyLemmyError(
        res.data.error ?? "",
        "Could not update post.",
        res.data.message
      )
    );
  }

  return normalizePost(res.data.post_view, instanceHost);
}

export async function deletePostOnInstance(params: {
  instanceHost: string;
  jwt: string;
  postId: number;
  apId?: string;
  sourceHost?: string;
  platform?: FediversePlatform;
}): Promise<void> {
  const { instanceHost, jwt, postId, apId, sourceHost } = params;
  const effectivePlatform =
    params.platform ?? detectPlatformSync(instanceHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    await deletePieFedPost({
      instanceHost,
      jwt,
      postId,
      apId,
      sourceHost,
    });
    return;
  }

  const localPostId = await resolveLocalObjectId({
    instanceHost,
    jwt,
    kind: "post",
    id: postId,
    apId,
    sourceHost,
  });

  const res = await lemmyJsonFetch<{ post_view?: RawLemmyPostView }>(
    instanceHost,
    "post/delete",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({
        post_id: localPostId,
        deleted: true,
      }),
    }
  );

  if (!res.ok) {
    throw new Error(
      friendlyLemmyError(
        res.data.error ?? "",
        "Could not delete post.",
        res.data.message
      )
    );
  }
}

interface RawPictrsUploadResponse {
  msg?: string;
  error?: string;
  files?: Array<{
    file: string;
    delete_token?: string;
  }>;
}

export async function uploadImageToInstance(params: {
  instanceHost: string;
  jwt: string;
  file: Blob;
  filename: string;
  platform?: FediversePlatform;
}): Promise<{ url: string; deleteToken?: string }> {
  const cleanHost = params.instanceHost.trim().toLowerCase();
  if (!isAllowedInstanceHost(cleanHost)) {
    throw new Error("Invalid server address");
  }
  const effectivePlatform =
    params.platform ?? detectPlatformSync(cleanHost) ?? "lemmy";
  if (effectivePlatform === "piefed") {
    return uploadImageToPieFedInstance({
      instanceHost: cleanHost,
      jwt: params.jwt,
      file: params.file,
      filename: params.filename,
    });
  }

  const formData = new FormData();
  formData.append("images[]", params.file, params.filename);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);

  try {
    const res = await fetch(`https://${cleanHost}/pictrs/image`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${params.jwt}`,
        Cookie: `jwt=${params.jwt}`,
        "User-Agent": "Citrusfeed/1.0 (Lemmy Web Client)",
      },
      body: formData,
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await res.text();
    const data = parseLemmyResponseBody<RawPictrsUploadResponse>(
      text,
      res.status
    );
    const uploaded = data.files?.[0];
    if (!res.ok || !uploaded?.file) {
      throw new Error(
        friendlyLemmyError(
          data.error ?? "image_upload_failed",
          "Could not upload image. Please try another file.",
          data.msg
        )
      );
    }

    const filePath = uploaded.file;
    const url = /^https?:\/\//i.test(filePath)
      ? filePath
      : `https://${cleanHost}/pictrs/image/${filePath}`;

    return {
      url,
      deleteToken: uploaded.delete_token,
    };
  } finally {
    clearTimeout(timer);
  }
}
