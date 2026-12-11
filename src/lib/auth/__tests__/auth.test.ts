import { describe, expect, it, vi } from "vitest";
import {
  getRotatedInstanceOrder,
  parseLoginIdentifier,
  SIGNUP_INSTANCES,
} from "@/config/instances";
import {
  getRotatedSignupConfig,
  loginToInstance,
  registerOnInstance,
} from "@/lib/lemmy/auth-api";
import {
  parseLemmyResponseBody,
  pickPrioritizedLoginFailure,
  resolveLoginTargets,
} from "@/lib/lemmy/auth-shared";
import {
  decryptPendingSelection,
  decryptSession,
  encryptPendingSelection,
  encryptSession,
} from "../session";

describe("Encrypted session cookies", () => {
  it("encrypts and decrypts a valid AuthSession", () => {
    const token = encryptSession({
      jwt: "header.payload.signature",
      instanceHost: "lemmy.zip",
      username: "alex",
      userId: 123,
      expiresAt: Date.now() + 60_000,
    });

    const parsed = decryptSession(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.username).toBe("alex");
    expect(parsed?.instanceHost).toBe("lemmy.zip");
    expect(parsed?.jwt).toBe("header.payload.signature");
  });

  it("rejects tampered or expired tokens", () => {
    const token = encryptSession({
      jwt: "secret-jwt",
      instanceHost: "lemmy.world",
      username: "alex",
      userId: 1,
      expiresAt: Date.now() - 1000,
    });
    expect(decryptSession(token)).toBeNull();
    expect(decryptSession(`${token}tampered`)).toBeNull();
  });

  it("encrypts and decrypts short-lived account selection tokens", () => {
    const selToken = encryptPendingSelection({
      jwt: "jwt-abc",
      instanceHost: "lemmy.zip",
      username: "alex",
      userId: 42,
    });
    const parsed = decryptPendingSelection(selToken);
    expect(parsed?.instanceHost).toBe("lemmy.zip");
    expect(parsed?.jwt).toBe("jwt-abc");
    // Session token must not decrypt as selection token
    const sessionToken = encryptSession({
      jwt: "jwt-abc",
      instanceHost: "lemmy.zip",
      username: "alex",
      userId: 42,
      expiresAt: Date.now() + 60_000,
    });
    expect(decryptPendingSelection(sessionToken)).toBeNull();
  });
});

describe("Signup rotation and login parsing", () => {
  it("rotates cleanly across lemmy.world and sh.itjust.works", () => {
    expect(SIGNUP_INSTANCES).toHaveLength(2);
    const first = getRotatedInstanceOrder({ startIndex: 0 }).map(
      (i) => i.host
    );
    const second = getRotatedInstanceOrder({ startIndex: 1 }).map(
      (i) => i.host
    );
    expect(first).toEqual(["lemmy.world", "sh.itjust.works"]);
    expect(second).toEqual(["sh.itjust.works", "lemmy.world"]);
  });

  it("parses federated @user@host handles vs standard emails", () => {
    expect(parseLoginIdentifier("alex@lemmy.zip")).toEqual({
      usernameOrEmail: "alex",
      instanceHost: "lemmy.zip",
    });
    expect(parseLoginIdentifier("@alex@sh.itjust.works")).toEqual({
      usernameOrEmail: "alex",
      instanceHost: "sh.itjust.works",
    });
    expect(parseLoginIdentifier("alex@gmail.com", "sh.itjust.works")).toEqual({
      usernameOrEmail: "alex@gmail.com",
      instanceHost: "sh.itjust.works",
    });
  });

  it("skips instances with enable_nsfw=false when rotating signup servers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "Open",
                enable_nsfw: false,
                captcha_enabled: false,
              },
            },
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "RequireApplication",
                enable_nsfw: true,
                require_email_verification: true,
                captcha_enabled: false,
              },
            },
          }),
      });

    vi.stubGlobal("fetch", fetchMock);
    const config = await getRotatedSignupConfig({ startIndex: 0 });
    expect(config.host).toBe("sh.itjust.works");
    vi.unstubAllGlobals();
  });

  it("surfaces specific Lemmy registration and denial reasons instead of generic errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: "invalid_password" }),
      })
    );
    await expect(
      registerOnInstance({
        instanceHost: "sh.itjust.works",
        username: "alex",
        password: "123",
        passwordVerify: "123",
      })
    ).rejects.toThrow(/10–60 characters/);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            error: "registration_denied",
            message: "Disposable email not permitted",
          }),
      })
    );
    await expect(
      loginToInstance({
        instanceHost: "lemmy.world",
        usernameOrEmail: "alex@temp.mail",
        password: "password1234",
      })
    ).rejects.toThrow(/Disposable email not permitted/);
    vi.unstubAllGlobals();
  });

  it("skips instances where captcha_enabled=true but get_captcha fails", async () => {
    const fetchMock = vi
      .fn()
      // 1st server site -> captcha_enabled: true
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "RequireApplication",
                enable_nsfw: true,
                captcha_enabled: true,
              },
            },
          }),
      })
      // 1st server get_captcha -> fails
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        text: async () => JSON.stringify({ error: "captcha_failed" }),
      })
      // 2nd server site -> valid
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            site_view: {
              local_site: {
                registration_mode: "RequireApplication",
                enable_nsfw: true,
                captcha_enabled: true,
              },
            },
          }),
      })
      // 2nd server get_captcha -> valid
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            ok: {
              uuid: "cap-123",
              png: "iVBORw0KGgo=",
            },
          }),
      });

    vi.stubGlobal("fetch", fetchMock);
    const config = await getRotatedSignupConfig({ startIndex: 0 });
    expect(config.host).toBe("sh.itjust.works");
    expect(config.captcha?.uuid).toBe("cap-123");
    vi.unstubAllGlobals();
  });

  it("resolves login targets without unnecessary multi-host fanout for explicit handles", () => {
    expect(resolveLoginTargets({ rawIdentifier: "alice@gmail.com" })).toEqual({
      ok: true,
      loginIdentifier: "alice@gmail.com",
      candidateHosts: ["lemmy.world", "sh.itjust.works"],
    });

    expect(
      resolveLoginTargets({ rawIdentifier: "alice@company.com" })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice@company.com",
      candidateHosts: ["lemmy.world", "sh.itjust.works"],
    });

    expect(
      resolveLoginTargets({ rawIdentifier: "alice@lemmy.world" })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice",
      candidateHosts: ["lemmy.world"],
    });

    expect(
      resolveLoginTargets({ rawIdentifier: "@alice@programming.dev" })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice",
      candidateHosts: ["programming.dev"],
    });

    expect(
      resolveLoginTargets({
        rawIdentifier: "alice@gmail.com",
        customHost: "https://lemmy.ml/",
      })
    ).toEqual({
      ok: true,
      loginIdentifier: "alice@gmail.com",
      candidateHosts: ["lemmy.ml"],
    });

    expect(
      resolveLoginTargets({
        rawIdentifier: "alice@gmail.com",
        customHost: "127.0.0.1",
      })
    ).toEqual({
      ok: false,
      error: "Please enter a valid server domain (e.g. lemmy.world).",
    });
  });

  it("handles HTTP 429 HTML responses cleanly and prioritizes rate_limit_error over incorrect_login", async () => {
    expect(
      parseLemmyResponseBody("<!DOCTYPE html><html>429 Too Many Requests</html>", 429)
    ).toEqual({ error: "rate_limit_error" });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ "retry-after": "45" }),
        text: async () => "<!DOCTYPE html><html>Rate limited</html>",
      })
    );

    await expect(
      loginToInstance({
        instanceHost: "lemmy.world",
        usernameOrEmail: "alex@example.com",
        password: "password1234",
      })
    ).rejects.toMatchObject({
      code: "rate_limit_error",
      status: 429,
      retryAfterSeconds: 45,
      message: "Too many sign-in attempts. Please wait 45 seconds and try again.",
    });
    vi.unstubAllGlobals();

    const picked = pickPrioritizedLoginFailure([
      { host: "sh.itjust.works", code: "incorrect_login", message: "Incorrect" },
      { host: "lemmy.world", code: "rate_limit_error", status: 429, message: "Too many" },
    ]);
    expect(picked?.host).toBe("lemmy.world");
    expect(picked?.code).toBe("rate_limit_error");
  });
});
