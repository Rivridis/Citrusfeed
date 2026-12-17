export interface SignupInstanceConfig {
  host: string;
  label: string;
  description: string;
}

export const SIGNUP_INSTANCES: SignupInstanceConfig[] = [
  {
    host: "lemmy.world",
    label: "lemmy.world",
    description: "Largest general community hub",
  },
  {
    host: "sh.itjust.works",
    label: "sh.itjust.works",
    description: "Active general discussion server",
  },
];

export const PIEFED_INSTANCES: SignupInstanceConfig[] = [
  {
    host: "piefed.social",
    label: "piefed.social",
    description: "Flagship PieFed instance",
  },
  {
    host: "piefed.zip",
    label: "piefed.zip",
    description: "Active general PieFed community server",
  },
  {
    host: "piefed.ca",
    label: "piefed.ca",
    description: "Canadian PieFed community instance",
  },
  {
    host: "piefed.europe.pub",
    label: "piefed.europe.pub",
    description: "European PieFed server",
  },
];

const SUPPORTED_HOST_SET = new Set(SIGNUP_INSTANCES.map((i) => i.host));

export function isAllowedInstanceHost(host: string): boolean {
  const clean = host.trim().toLowerCase();
  if (!clean) return false;
  if (SUPPORTED_HOST_SET.has(clean)) return true;
  // Allow valid public hostnames without path/protocol/whitespace
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
    clean
  );
}

/**
 * Returns instances ordered for round-robin rotation starting from a given index
 * or prioritizing a requested host.
 */
export function getRotatedInstanceOrder(options?: {
  startIndex?: number;
  preferredHost?: string;
}): SignupInstanceConfig[] {
  const { startIndex = 0, preferredHost } = options ?? {};
  const len = SIGNUP_INSTANCES.length;
  const normalizedStart = ((startIndex % len) + len) % len;

  const rotated: SignupInstanceConfig[] = [];
  for (let i = 0; i < len; i++) {
    rotated.push(SIGNUP_INSTANCES[(normalizedStart + i) % len]);
  }

  if (preferredHost) {
    const idx = rotated.findIndex(
      (inst) => inst.host.toLowerCase() === preferredHost.toLowerCase()
    );
    if (idx > 0) {
      const [chosen] = rotated.splice(idx, 1);
      rotated.unshift(chosen);
    }
  }

  return rotated;
}

/**
 * Parses `alice@lemmy.zip` or `@alice@lemmy.zip` into `{ username, instanceHost }`.
 * Plain usernames or emails (without a Lemmy @user@host shape) fall back to `fallbackHost`.
 */
export function parseLoginIdentifier(
  rawInput: string,
  fallbackHost = "lemmy.world"
): { usernameOrEmail: string; instanceHost: string } {
  const trimmed = rawInput.trim();
  const withoutLeadingAt = trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;

  // Match @user@lemmy.host or user@lemmy.host when host is one of our rotated Lemmy hosts
  // or looks like a Lemmy server (not a standard email provider unless explicitly overridden).
  const atIndex = withoutLeadingAt.lastIndexOf("@");
  if (atIndex > 0) {
    const localPart = withoutLeadingAt.slice(0, atIndex);
    const domainPart = withoutLeadingAt.slice(atIndex + 1).toLowerCase();
    const isCommonEmail =
      /^(gmail|yahoo|outlook|hotmail|icloud|proton|protonmail|live|aol)\./i.test(
        domainPart
      );
    if (!isCommonEmail && isAllowedInstanceHost(domainPart)) {
      return {
        usernameOrEmail: localPart,
        instanceHost: domainPart,
      };
    }
  }

  return {
    usernameOrEmail: trimmed,
    instanceHost: fallbackHost.toLowerCase(),
  };
}
