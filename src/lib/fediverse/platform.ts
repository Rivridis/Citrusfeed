import { PIEFED_INSTANCES, SIGNUP_INSTANCES } from "@/config/instances";

export type FediversePlatform = "lemmy" | "piefed";

export const DEFAULT_PIEFED_HOST = "piefed.social";

export const KNOWN_PIEFED_HOSTS = new Set<string>([
  ...PIEFED_INSTANCES.map((i) => i.host.toLowerCase()),
  "piefed.one",
  "piefed.donotequal.net",
  "feddit.online",
]);

const KNOWN_LEMMY_HOSTS_FAST = new Set<string>([
  ...SIGNUP_INSTANCES.map((i) => i.host.toLowerCase()),
  "lemmy.ml",
  "lemmy.zip",
  "beehaw.org",
  "programming.dev",
  "lemm.ee",
  "feddit.org",
  "feddit.uk",
  "feddit.de",
  "discuss.tchncs.de",
  "sopuli.xyz",
  "infosec.pub",
  "reddthat.com",
  "aussie.zone",
  "mander.xyz",
  "hexbear.net",
]);

const PLATFORM_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_PLATFORM_CACHE_ENTRIES = 128;

const detectedPlatformCache = new Map<
  string,
  { platform: FediversePlatform; expiresAt: number }
>();

/**
 * Synchronously classifies well-known instances or obvious host prefixes without network I/O.
 */
export function detectPlatformSync(host: string): FediversePlatform | null {
  const clean = host.trim().toLowerCase();
  if (!clean) return null;

  if (KNOWN_PIEFED_HOSTS.has(clean)) return "piefed";
  if (KNOWN_LEMMY_HOSTS_FAST.has(clean)) return "lemmy";

  if (/^piefed\./i.test(clean)) return "piefed";
  if (/^(?:lemmy|feddit)\./i.test(clean)) return "lemmy";

  const cached = detectedPlatformCache.get(clean);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.platform;
  }
  return null;
}

function setCachedPlatform(host: string, platform: FediversePlatform): void {
  const clean = host.trim().toLowerCase();
  if (!clean) return;
  if (detectedPlatformCache.size >= MAX_PLATFORM_CACHE_ENTRIES) {
    const oldestKey = detectedPlatformCache.keys().next().value;
    if (oldestKey) detectedPlatformCache.delete(oldestKey);
  }
  detectedPlatformCache.set(clean, {
    platform,
    expiresAt: Date.now() + PLATFORM_CACHE_TTL_MS,
  });
}

const NON_FEDIVERSE_HOST_RE =
  /(?:^|\.)(?:gmail|yahoo|outlook|hotmail|icloud|proton|protonmail|live|aol|google|youtube|youtu\.be|github|gitlab|reddit|wikipedia|twitter|x\.com|facebook|instagram|tiktok|imgur|redd\.it|streamable|example\.com|example\.org|example\.net)$/i;

export function isLikelyNonFediverseHost(host: string): boolean {
  return NON_FEDIVERSE_HOST_RE.test(host.trim().toLowerCase());
}

/**
 * Probes an unknown Fediverse instance to determine whether it runs PieFed (/api/alpha) or Lemmy (/api/v3).
 */
export async function detectInstancePlatform(
  host: string
): Promise<FediversePlatform> {
  const clean = host.trim().toLowerCase();
  const syncResult = detectPlatformSync(clean);
  if (syncResult) return syncResult;
  if (isLikelyNonFediverseHost(clean)) return "lemmy";

  try {
    const pieFedPromise = fetch(`https://${clean}/api/alpha/site`, {
      signal: AbortSignal.timeout(7_500),
      headers: { Accept: "application/json" },
    }).then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as {
        site?: { actor_id?: string };
        version?: string;
      } | null;
      return json?.site ? ("piefed" as const) : null;
    });

    const lemmyPromise = fetch(`https://${clean}/api/v3/site`, {
      signal: AbortSignal.timeout(7_500),
      headers: { Accept: "application/json" },
    }).then(async (res) => {
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as {
        site_view?: unknown;
      } | null;
      return json?.site_view ? ("lemmy" as const) : null;
    });

    const [pf, lm] = await Promise.allSettled([pieFedPromise, lemmyPromise]);
    if (pf.status === "fulfilled" && pf.value === "piefed") {
      setCachedPlatform(clean, "piefed");
      return "piefed";
    }
    if (lm.status === "fulfilled" && lm.value === "lemmy") {
      setCachedPlatform(clean, "lemmy");
      return "lemmy";
    }
  } catch {
    // Fall through to default below
  }

  return "lemmy";
}
