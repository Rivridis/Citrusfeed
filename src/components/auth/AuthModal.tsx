"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Server,
  SlidersHorizontal,
  User,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { PIEFED_INSTANCES, SIGNUP_INSTANCES } from "@/config/instances";
import { DEFAULT_PIEFED_HOST, type FediversePlatform } from "@/lib/fediverse/platform";
import type {
  PublicUserProfile,
  SignupInstanceMetadata,
  SubscribedCommunitySummary,
} from "@/lib/lemmy/auth-api";
import {
  type LoginFailure,
  pickPrioritizedLoginFailure,
  resolveLoginTargets,
} from "@/lib/lemmy/auth-shared";
import { directLoginOnHost } from "@/lib/lemmy/browser-auth";
import { cn } from "@/lib/utils";
import { syncPendingSubscriptionsIfAny, useAuthStore } from "@/stores/auth";

export function AuthModal() {
  const queryClient = useQueryClient();
  const {
    authModalOpen,
    authModalTab,
    pendingHandle,
    closeAuthModal,
    openLogin,
    openSignup,
    openOnboarding,
    setSessionData,
    setPendingOnboarding,
    pendingSubscriptions,
  } = useAuthStore();

  // Login state
  const [loginPlatform, setLoginPlatform] = useState<FediversePlatform>("lemmy");
  const [loginId, setLoginId] = useState<string | null>(null);
  const [loginPassword, setLoginPassword] = useState("");
  const [pieFedServer, setPieFedServer] = useState(DEFAULT_PIEFED_HOST);
  const [showCustomServer, setShowCustomServer] = useState(false);
  const [customServer, setCustomServer] = useState("");
  const [totpHost, setTotpHost] = useState<string | undefined>(undefined);
  const [totpToken, setTotpToken] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [accountChoices, setAccountChoices] = useState<
    Array<{
      selectionToken: string;
      user: PublicUserProfile;
      subscribedCount: number;
    }>
  >([]);

  // Signup state
  const [rotateCount, setRotateCount] = useState(0);
  const [refreshCount, setRefreshCount] = useState(0);
  const [pinnedHost, setPinnedHost] = useState<string | undefined>(undefined);
  const [afterHost, setAfterHost] = useState<string | undefined>(undefined);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const signupPasswordInputRef = useRef<HTMLInputElement>(null);
  const signupPasswordVerifyInputRef = useRef<HTMLInputElement>(null);
  const answerInputRef = useRef<HTMLTextAreaElement>(null);
  const captchaInputRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupPasswordVerify, setSignupPasswordVerify] = useState("");
  const [answer, setAnswer] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [captchaInvert, setCaptchaInvert] = useState(false);
  const [showAudio, setShowAudio] = useState(false);
  const [signupLoading, setSignupLoading] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);
  const [pendingResult, setPendingResult] = useState<{
    email: string;
    fullHandle: string;
    verifyEmailSent: boolean;
    instanceHost: string;
  } | null>(null);

  const effectiveLoginId = loginId ?? pendingHandle ?? "";

  const {
    data: signupConfig,
    isFetching: configLoading,
    error: configQueryError,
  } = useQuery<SignupInstanceMetadata>({
    queryKey: ["signup-config", rotateCount, refreshCount, pinnedHost, afterHost],
    enabled: authModalOpen && authModalTab === "signup",
    staleTime: 0,
    gcTime: 0,
    retry: false,
    // Keep the form + any signup error mounted while refreshing CAPTCHA on the same host
    placeholderData: (previousData) => (pinnedHost ? previousData : undefined),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (pinnedHost) {
        params.set("host", pinnedHost);
      } else if (rotateCount > 0) {
        params.set("rotate", "1");
        if (afterHost) params.set("after", afterHost);
      }
      const qs = params.toString();
      const res = await fetch(
        `/api/lemmy/auth/signup-config${qs ? `?${qs}` : ""}`
      );
      const data = (await res.json()) as SignupInstanceMetadata & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not load signup server.");
      }
      return data;
    },
  });

  const configError =
    configQueryError instanceof Error ? configQueryError.message : null;

  const triggerRotateServer = () => {
    setAfterHost(signupConfig?.host);
    setPinnedHost(undefined);
    setSignupError(null);
    setCaptchaAnswer("");
    setRotateCount((c) => c + 1);
  };

  const triggerRefreshCaptcha = () => {
    setAfterHost(undefined);
    setPinnedHost(signupConfig?.host);
    setCaptchaAnswer("");
    setRefreshCount((c) => c + 1);
  };

  const handleCloseModal = () => {
    setPendingResult(null);
    closeAuthModal();
  };

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPendingResult(null);
        closeAuthModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authModalOpen, closeAuthModal]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setTimeout(() => {
      setCooldownSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  if (!authModalOpen) return null;

  type LoginApiResponse = {
    user?: PublicUserProfile;
    subscribedCommunities?: SubscribedCommunitySummary[];
    multipleAccounts?: boolean;
    accounts?: Array<{
      selectionToken: string;
      user: PublicUserProfile;
      subscribedCount: number;
    }>;
    error?: string;
    code?: string;
    detectedHost?: string;
    retryAfterSeconds?: number;
  };

  const completeAuthenticatedSession = async (data: LoginApiResponse) => {
    if (data.multipleAccounts && data.accounts?.length) {
      setAccountChoices(data.accounts);
      return;
    }
    if (!data.user) {
      throw new Error(data.error || "Sign in failed.");
    }
    setSessionData(data.user, data.subscribedCommunities ?? []);
    await syncPendingSubscriptionsIfAny();
    await queryClient.invalidateQueries({ queryKey: ["feed"] });

    const updatedSubs = useAuthStore.getState().subscribedCommunities;
    setAccountChoices([]);
    closeAuthModal();
    if (updatedSubs.length === 0) {
      openOnboarding();
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginLoading || cooldownSeconds > 0) return;

    const rawIdentifier = effectiveLoginId.trim();
    if (!rawIdentifier || !loginPassword) {
      setLoginError(
        loginPlatform === "piefed"
          ? "Username and password are required."
          : "Email and password are required."
      );
      return;
    }

    const activeCustomHost =
      loginPlatform === "piefed"
        ? pieFedServer.trim() || DEFAULT_PIEFED_HOST
        : customServer.trim() || totpHost || undefined;

    const resolved = resolveLoginTargets({
      rawIdentifier,
      customHost: activeCustomHost,
      platform: loginPlatform === "piefed" ? "piefed" : undefined,
    });
    if (!resolved.ok) {
      setLoginError(resolved.error);
      return;
    }

    setLoginError(null);
    setLoginLoading(true);

    try {
      const targetPlatform =
        resolved.platform ?? (loginPlatform === "piefed" ? "piefed" : undefined);

      const directResults = await Promise.all(
        resolved.candidateHosts.map((host) =>
          directLoginOnHost({
            host,
            usernameOrEmail: resolved.loginIdentifier,
            password: loginPassword,
            totpToken:
              targetPlatform !== "piefed" && needsTotp && totpToken.trim()
                ? totpToken.trim()
                : undefined,
            platform: targetPlatform,
          })
        )
      );

      const directSuccesses = directResults.filter((r) => r.kind === "ok");
      const directErrors = directResults.filter((r) => r.kind === "error");
      const corsBlockedHosts = directResults
        .filter((r) => r.kind === "cors_or_network")
        .map((r) => r.host);

      if (directSuccesses.length > 0) {
        const res = await fetch("/api/lemmy/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accounts: directSuccesses.map((s) => ({
              instanceHost: s.host,
              jwt: s.jwt,
              platform: s.platform,
            })),
          }),
        });
        const data = (await res.json()) as LoginApiResponse;
        if (!res.ok) {
          throw new Error(data.error || "Sign in failed.");
        }
        await completeAuthenticatedSession(data);
        return;
      }

      const failures: LoginFailure[] = directErrors.map((err) => ({
        host: err.host,
        message: err.message,
        code: err.code,
        status: err.status,
        retryAfterSeconds: err.retryAfterSeconds,
      }));

      // Fall back to server proxy only if direct browser login was blocked by CORS/network
      if (corsBlockedHosts.length > 0) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          throw new Error(
            "You appear to be offline. Please check your connection and try again."
          );
        }

        const fallbackHost =
          corsBlockedHosts.length === 1
            ? corsBlockedHosts[0]
            : activeCustomHost;

        const res = await fetch("/api/lemmy/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            usernameOrEmail:
              corsBlockedHosts.length === 1
                ? resolved.loginIdentifier
                : rawIdentifier,
            password: loginPassword,
            ...(fallbackHost ? { instanceHost: fallbackHost } : {}),
            ...(targetPlatform ? { platform: targetPlatform } : {}),
            ...(targetPlatform !== "piefed" && needsTotp && totpToken.trim()
              ? { totpToken: totpToken.trim() }
              : {}),
          }),
        });
        const data = (await res.json()) as LoginApiResponse;

        if (res.ok && ((data.multipleAccounts && data.accounts?.length) || data.user)) {
          await completeAuthenticatedSession(data);
          return;
        }

        failures.push({
          host: data.detectedHost ?? fallbackHost,
          message: data.error || "Sign in failed.",
          code: data.code ?? (res.status === 429 ? "rate_limit_error" : undefined),
          status: res.status,
          retryAfterSeconds: data.retryAfterSeconds,
        });
      }

      const prioritized = pickPrioritizedLoginFailure(failures);
      if (prioritized?.code === "missing_totp_token") {
        setNeedsTotp(true);
        if (prioritized.host) setTotpHost(prioritized.host);
      } else if (
        prioritized?.code === "rate_limit_error" ||
        prioritized?.status === 429
      ) {
        const wait = Math.min(
          Math.max(prioritized.retryAfterSeconds ?? 10, 5),
          60
        );
        setCooldownSeconds(wait);
      }

      throw new Error(prioritized?.message || "Sign in failed.");
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSelectAccount = async (selectionToken: string) => {
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await fetch("/api/lemmy/auth/select-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectionToken }),
      });
      const data = (await res.json()) as {
        user?: PublicUserProfile;
        subscribedCommunities?: SubscribedCommunitySummary[];
        error?: string;
      };
      if (!res.ok || !data.user) {
        throw new Error(data.error || "Could not sign in.");
      }
      setSessionData(data.user, data.subscribedCommunities ?? []);
      await syncPendingSubscriptionsIfAny();
      await queryClient.invalidateQueries({ queryKey: ["feed"] });

      const updatedSubs = useAuthStore.getState().subscribedCommunities;
      setAccountChoices([]);
      closeAuthModal();
      if (updatedSubs.length === 0) {
        openOnboarding();
      }
    } catch (err) {
      setAccountChoices([]);
      setLoginError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setLoginLoading(false);
    }
  };

  const failSignupValidation = (
    message: string,
    el?: HTMLElement | null
  ): void => {
    setSignupError(message);
    if (el) {
      el.focus();
      el.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signupConfig) {
      setSignupError("Still loading server details. Please wait a moment.");
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      failSignupValidation(
        "Please enter a valid email address.",
        emailInputRef.current
      );
      return;
    }
    if (username.trim().length < 3) {
      failSignupValidation(
        "Username must be at least 3 characters.",
        usernameInputRef.current
      );
      return;
    }
    if (signupPassword.length < 10) {
      failSignupValidation(
        "Password must be at least 10 characters.",
        signupPasswordInputRef.current
      );
      return;
    }
    if (signupPassword !== signupPasswordVerify) {
      failSignupValidation(
        "Passwords do not match.",
        signupPasswordVerifyInputRef.current
      );
      return;
    }
    if (
      signupConfig.registrationMode === "RequireApplication" &&
      !answer.trim()
    ) {
      failSignupValidation(
        "Please answer the server verification question above.",
        answerInputRef.current
      );
      return;
    }
    if (
      signupConfig.captchaEnabled &&
      signupConfig.captcha &&
      !captchaAnswer.trim()
    ) {
      failSignupValidation(
        "Please type the CAPTCHA characters shown above.",
        captchaInputRef.current
      );
      return;
    }

    setSignupError(null);
    setSignupLoading(true);

    try {
      const res = await fetch("/api/lemmy/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instanceHost: signupConfig.host,
          username,
          password: signupPassword,
          passwordVerify: signupPasswordVerify,
          email: email || undefined,
          answer: answer || undefined,
          captchaUuid: signupConfig.captcha?.uuid,
          captchaAnswer: captchaAnswer || undefined,
        }),
      });

      const data = (await res.json()) as {
        authenticated?: boolean;
        pendingApproval?: boolean;
        verifyEmailSent?: boolean;
        fullHandle?: string;
        instanceHost?: string;
        user?: PublicUserProfile;
        subscribedCommunities?: SubscribedCommunitySummary[];
        error?: string;
      };

      if (!res.ok) {
        triggerRefreshCaptcha();
        throw new Error(data.error || "Could not create account.");
      }

      if (data.authenticated && data.user) {
        setSessionData(data.user, data.subscribedCommunities ?? []);
        await queryClient.invalidateQueries({ queryKey: ["feed"] });
        closeAuthModal();
        openOnboarding();
        return;
      }

      const fullHandle = data.fullHandle || `${username}@${signupConfig.host}`;
      const cleanEmail = email.trim();
      setPendingOnboarding(pendingSubscriptions, cleanEmail || fullHandle);
      setLoginId(cleanEmail);
      setPendingResult({
        email: cleanEmail,
        fullHandle,
        verifyEmailSent: Boolean(data.verifyEmailSent),
        instanceHost: signupConfig.host,
      });
    } catch (err) {
      setSignupError(
        err instanceof Error ? err.message : "Could not create account."
      );
    } finally {
      setSignupLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={handleCloseModal}
      role="dialog"
      aria-modal="true"
      aria-label="Account authentication"
    >
      <div
        className="relative w-full max-w-[440px] rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Close Bar & Brand */}
        <div className="px-6 pt-5 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.jpg"
                alt="Citrusfeed logo"
                className="h-9 w-9 rounded-full object-cover shadow-sm ring-1 ring-[var(--border-subtle)] shrink-0"
              />
              <div>
                <h2 className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]">
                  {authModalTab === "login"
                    ? "Welcome back"
                    : "Join Citrusfeed"}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Save communities &amp; sync your Home feed across devices
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Close modal"
              className="p-2 -mr-1 -mt-1 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Segmented Pill Switcher */}
          <div className="mt-4 grid grid-cols-2 p-1 rounded-full bg-[var(--bg-subtle)] text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setPendingResult(null);
                openLogin();
              }}
              className={cn(
                "py-2 rounded-full transition-all cursor-pointer",
                authModalTab === "login"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => openSignup()}
              className={cn(
                "py-2 rounded-full transition-all cursor-pointer",
                authModalTab === "signup"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              Sign Up
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="px-6 pb-6 overflow-y-auto">
          {authModalTab === "login" ? (
            accountChoices.length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  We found multiple accounts matching this email. Choose which
                  one you&apos;d like to open:
                </p>
                <div className="space-y-2">
                  {accountChoices.map((choice) => (
                    <button
                      key={choice.user.fullHandle}
                      type="button"
                      disabled={loginLoading}
                      onClick={() => handleSelectAccount(choice.selectionToken)}
                      className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-hover)] text-left transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {choice.user.avatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={choice.user.avatar}
                            alt={choice.user.handle}
                            className="h-9 w-9 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <span className="h-9 w-9 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                            <User className="h-4 w-4" />
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {choice.user.handle}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)] truncate">
                            {choice.user.instanceHost} · {choice.subscribedCount}{" "}
                            {choice.subscribedCount === 1
                              ? "community"
                              : "communities"}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[var(--accent)] shrink-0">
                        Select →
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setAccountChoices([])}
                  className="w-full text-center text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] pt-1 cursor-pointer"
                >
                  ← Back to Log In
                </button>
              </div>
            ) : (
              <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
              {/* Account Platform Switcher (Lemmy default + PieFed option) */}
              <div
                role="group"
                aria-label="Account platform"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] text-xs font-semibold"
              >
                <button
                  type="button"
                  aria-pressed={loginPlatform === "lemmy"}
                  onClick={() => {
                    setLoginPlatform("lemmy");
                    setLoginError(null);
                    setCooldownSeconds(0);
                  }}
                  className={cn(
                    "py-1.5 rounded-lg transition-all cursor-pointer",
                    loginPlatform === "lemmy"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  Lemmy
                </button>
                <button
                  type="button"
                  aria-pressed={loginPlatform === "piefed"}
                  onClick={() => {
                    setLoginPlatform("piefed");
                    setLoginError(null);
                    setCooldownSeconds(0);
                    setNeedsTotp(false);
                    setTotpHost(undefined);
                    setTotpToken("");
                  }}
                  className={cn(
                    "py-1.5 rounded-lg transition-all cursor-pointer",
                    loginPlatform === "piefed"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  PieFed
                </button>
              </div>

              {loginPlatform === "piefed" && (
                <div>
                  <label
                    htmlFor="citrusfeed-piefed-server"
                    className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
                  >
                    PieFed Server
                  </label>
                  <input
                    id="citrusfeed-piefed-server"
                    type="text"
                    list="citrusfeed-piefed-servers"
                    value={pieFedServer}
                    onChange={(e) => {
                      setPieFedServer(e.target.value);
                      setLoginError(null);
                      setCooldownSeconds(0);
                    }}
                    placeholder="piefed.social"
                    className="w-full h-11 px-4 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40 transition-all"
                  />
                  <datalist id="citrusfeed-piefed-servers">
                    {PIEFED_INSTANCES.map((inst) => (
                      <option key={inst.host} value={inst.host} />
                    ))}
                  </datalist>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  {loginPlatform === "piefed"
                    ? "Username"
                    : customServer.trim()
                      ? "Email or Username"
                      : "Email"}
                </label>
                <input
                  type="text"
                  inputMode={
                    loginPlatform === "piefed" || customServer.trim()
                      ? "text"
                      : "email"
                  }
                  required
                  value={effectiveLoginId}
                  onChange={(e) => {
                    setLoginId(e.target.value);
                    setNeedsTotp(false);
                    setTotpHost(undefined);
                    setTotpToken("");
                  }}
                  placeholder={
                    loginPlatform === "piefed"
                      ? "username or user@piefed.social"
                      : customServer.trim()
                        ? "you@example.com or username"
                        : "you@example.com"
                  }
                  autoComplete={loginPlatform === "piefed" ? "username" : "email"}
                  className="w-full h-11 px-4 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40 transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Password"
                    autoComplete="current-password"
                    className="w-full h-11 pl-4 pr-11 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {loginPlatform === "lemmy" && needsTotp && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    2FA Authenticator Code
                  </label>
                  <input
                    type="text"
                    required
                    value={totpToken}
                    onChange={(e) => setTotpToken(e.target.value)}
                    placeholder="6-digit code"
                    className="w-full h-11 px-4 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                  />
                </div>
              )}

              {loginPlatform === "lemmy" && (
              /* Subtle Power-User Editable Server Option */
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowCustomServer((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>
                    {customServer.trim()
                      ? `Server: ${customServer.trim()}`
                      : "Use a specific server (power users)"}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 transition-transform",
                      showCustomServer && "rotate-180"
                    )}
                  />
                </button>

                {showCustomServer && (
                  <div className="mt-2.5 p-3 rounded-2xl bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)] space-y-2">
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                      Home Server Domain (leave blank to auto-detect)
                    </label>
                    <input
                      type="text"
                      list="citrusfeed-known-servers"
                      value={customServer}
                      onChange={(e) => {
                        setCustomServer(e.target.value);
                        setCooldownSeconds(0);
                        setNeedsTotp(false);
                        setTotpHost(undefined);
                        setTotpToken("");
                      }}
                      placeholder="e.g. lemmy.world or programming.dev"
                      className="w-full h-9 px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                    />
                    <datalist id="citrusfeed-known-servers">
                      {SIGNUP_INSTANCES.map((inst) => (
                        <option key={inst.host} value={inst.host} />
                      ))}
                    </datalist>
                    <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                      Standard users just enter their email above—Citrusfeed
                      automatically finds your server.
                    </p>
                  </div>
                )}
              </div>
              )}

              {loginError && (
                <div
                  role="alert"
                  className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500 font-medium"
                >
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                disabled={loginLoading || cooldownSeconds > 0}
                className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
              >
                {loginLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {cooldownSeconds > 0
                    ? `Try again in ${cooldownSeconds}s`
                    : loginPlatform === "piefed"
                      ? "Log In with PieFed"
                      : "Log In"}
                </span>
              </button>

              {loginPlatform === "lemmy" && (
                <p className="text-center text-xs text-[var(--text-secondary)] pt-1">
                  New to Citrusfeed?{" "}
                  <button
                    type="button"
                    onClick={() => openSignup()}
                    className="font-bold text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    Sign Up
                  </button>
                </p>
              )}
            </form>
            )
          ) : pendingResult ? (
            <div className="space-y-4 text-center py-2">
              <CheckCircle2 className="h-11 w-11 text-emerald-500 mx-auto" />
              <div className="space-y-2">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  Application Submitted!
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {pendingResult.verifyEmailSent
                    ? "Check your email inbox (and spam) to verify your address. "
                    : ""}
                  Once approved by{" "}
                  <span className="font-semibold text-[var(--text-primary)]">
                    {pendingResult.instanceHost}
                  </span>
                  , sign in anytime with your email:
                </p>
                <div className="inline-block px-3.5 py-1.5 rounded-xl bg-[var(--bg-subtle)] font-mono text-xs font-semibold text-[var(--text-primary)]">
                  {pendingResult.email || pendingResult.fullHandle}
                </div>
              </div>

              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    closeAuthModal();
                    openOnboarding();
                  }}
                  className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  Pick Your Topics &amp; Communities Now →
                </button>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Your community picks will sync automatically on your first
                  sign in.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSignupSubmit} noValidate className="space-y-3.5">
              {/* Rotated Instance Pill */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-[var(--bg-subtle)]/75 border border-[var(--border-subtle)] text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                  <span className="text-[var(--text-secondary)] truncate">
                    Hosted on{" "}
                    <strong className="text-[var(--text-primary)]">
                      {signupConfig?.host ?? "Selecting…"}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  disabled={configLoading}
                  onClick={triggerRotateServer}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent)] hover:underline shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw
                    className={cn("h-3 w-3", configLoading && "animate-spin")}
                  />
                  <span>Switch</span>
                </button>
              </div>

              {configLoading && !signupConfig ? (
                <div className="py-10 flex flex-col items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                  <span>Preparing signup form…</span>
                </div>
              ) : configError && !signupConfig ? (
                <div className="p-3.5 rounded-2xl bg-rose-500/10 text-xs text-rose-500 space-y-2">
                  <p>{configError}</p>
                  <button
                    type="button"
                    onClick={triggerRotateServer}
                    className="font-bold underline"
                  >
                    Try another server
                  </button>
                </div>
              ) : signupConfig ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Email (used to sign in)
                    </label>
                    <input
                      ref={emailInputRef}
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                      className="w-full h-10 px-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                      Username
                    </label>
                    <input
                      ref={usernameInputRef}
                      type="text"
                      required
                      minLength={3}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Choose a username"
                      autoComplete="username"
                      className="w-full h-10 px-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Password
                      </label>
                      <input
                        ref={signupPasswordInputRef}
                        type="password"
                        required
                        minLength={10}
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="10+ characters"
                        autoComplete="new-password"
                        className="w-full h-10 px-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                        Confirm Password
                      </label>
                      <input
                        ref={signupPasswordVerifyInputRef}
                        type="password"
                        required
                        minLength={10}
                        value={signupPasswordVerify}
                        onChange={(e) =>
                          setSignupPasswordVerify(e.target.value)
                        }
                        placeholder="Repeat password"
                        autoComplete="new-password"
                        className="w-full h-10 px-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                      />
                    </div>
                  </div>

                  {signupConfig.registrationMode === "RequireApplication" && (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                        Server Verification Question
                      </label>
                      {signupConfig.applicationQuestion && (
                        <div className="max-h-32 overflow-y-auto p-3 rounded-2xl bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)] text-xs">
                          <MarkdownContent
                            content={signupConfig.applicationQuestion}
                            compact
                          />
                        </div>
                      )}
                      <textarea
                        ref={answerInputRef}
                        required
                        rows={2}
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                        placeholder="Write your response to the server prompt above…"
                        className="w-full p-3 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                      />
                    </div>
                  )}

                  {signupConfig.captchaEnabled && signupConfig.captcha && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          CAPTCHA Verification
                        </label>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setCaptchaInvert((v) => !v)}
                            className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {captchaInvert ? "Dark bg" : "Invert colors"}
                          </button>
                          {signupConfig.captcha.wav && (
                            <button
                              type="button"
                              onClick={() => setShowAudio((v) => !v)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>Audio</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div
                          className={cn(
                            "flex-1 rounded-2xl overflow-hidden border border-[var(--border-subtle)] flex items-center justify-center p-2",
                            captchaInvert ? "bg-white" : "bg-zinc-950"
                          )}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`data:image/png;base64,${signupConfig.captcha.png}`}
                            alt="Signup CAPTCHA"
                            className={cn(
                              "w-[220px] h-[120px] object-contain select-none",
                              captchaInvert
                                ? "invert contrast-150"
                                : "contrast-150 brightness-125"
                            )}
                          />
                        </div>
                        <button
                          type="button"
                          disabled={configLoading}
                          onClick={triggerRefreshCaptcha}
                          aria-label="Refresh CAPTCHA"
                          title="New CAPTCHA"
                          className="p-3 rounded-2xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className={cn(
                              "h-4 w-4",
                              configLoading && "animate-spin"
                            )}
                          />
                        </button>
                      </div>
                      {showAudio && signupConfig.captcha.wav && (
                        <audio
                          controls
                          src={`data:audio/wav;base64,${signupConfig.captcha.wav}`}
                          className="w-full h-8"
                        />
                      )}
                      <input
                        ref={captchaInputRef}
                        type="text"
                        required
                        value={captchaAnswer}
                        onChange={(e) => setCaptchaAnswer(e.target.value)}
                        placeholder="Type the characters shown above"
                        className="w-full h-10 px-3.5 rounded-2xl bg-[var(--bg-subtle)] border border-transparent focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                      />
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Hard to read? Try Invert colors, Refresh, Audio, or
                        Switch server above.
                      </p>
                    </div>
                  )}

                  {(signupError || configError) && (
                    <div
                      role="alert"
                      className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500 font-medium"
                    >
                      {signupError || configError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={signupLoading}
                    className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                  >
                    {signupLoading && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    <span>Create Account</span>
                  </button>

                  <p className="text-center text-xs text-[var(--text-secondary)] pt-0.5">
                    Already have an account?{" "}
                    <button
                      type="button"
                      onClick={() => openLogin()}
                      className="font-bold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Log In
                    </button>
                  </p>
                </>
              ) : null}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
