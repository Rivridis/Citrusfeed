"use client";

import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export function shouldTrackApiFetch(reqUrl: string, origin: string): boolean {
  const isAppApi =
    reqUrl.startsWith("/api/") || reqUrl.startsWith(`${origin}/api/`);
  if (!isAppApi) return false;
  if (reqUrl.includes("/api/lemmy/vote")) return false;
  return true;
}

export function TopLoadingRibbonView({ active }: { active: boolean }) {
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (active) {
      const startTimer = window.setTimeout(() => {
        setVisible(true);
        setProgress((prev) => (prev > 15 && prev < 95 ? prev : 18));
      }, 0);

      const trickle = window.setInterval(() => {
        setProgress((prev) => {
          if (prev >= 88) return prev;
          const step = Math.max(2, (90 - prev) * 0.14);
          return Math.min(88, prev + step);
        });
      }, 220);

      return () => {
        window.clearTimeout(startTimer);
        window.clearInterval(trickle);
      };
    }

    // Grace window bridges brief handoff gaps (e.g. route commit -> client query start) so the ribbon never runs twice
    const doneTimer = window.setTimeout(() => {
      setProgress((prev) => {
        if (prev === 0) return 0;
        return 100;
      });
    }, 180);

    const hideTimer = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 440);

    return () => {
      window.clearTimeout(doneTimer);
      window.clearTimeout(hideTimer);
    };
  }, [active]);

  if (!visible && progress === 0) return null;

  return (
    <div
      role="progressbar"
      aria-label="Loading"
      aria-busy={active}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      className="fixed top-0 inset-x-0 z-[70] h-[2.5px] pointer-events-none overflow-hidden transition-opacity duration-200"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <div
        className="h-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent)] transition-[width] duration-200 ease-out"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}

export function TopLoadingRibbon() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const isFetching = useIsFetching();
  const isMutating = useIsMutating();
  const [navigating, setNavigating] = useState(false);
  const [pendingApiCount, setPendingApiCount] = useState(0);
  const lastRouteRef = useRef(routeKey);

  // Stop navigation loading when Next.js finishes committing the route change
  useEffect(() => {
    lastRouteRef.current = routeKey;
    const t = window.setTimeout(() => setNavigating(false), 0);
    return () => window.clearTimeout(t);
  }, [routeKey]);

  useEffect(() => {
    const startNav = (targetHref?: string | null) => {
      if (!targetHref) return;
      try {
        const url = new URL(targetHref, window.location.href);
        if (url.origin !== window.location.origin) return;
        const normalized = `${url.pathname}${url.search}`;
        const current = `${window.location.pathname}${window.location.search}`;
        if (normalized !== current) {
          queueMicrotask(() => setNavigating(true));
        }
      } catch {
        // Ignore malformed hrefs
      }
    };

    const handleClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }
      const anchor = (e.target as HTMLElement | null)?.closest("a");
      if (!anchor) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      startNav(anchor.getAttribute("href"));
    };

    const origPushState = window.history.pushState.bind(window.history);
    const patchedPushState: typeof window.history.pushState = (
      state,
      title,
      url
    ) => {
      if (typeof url === "string" || url instanceof URL) {
        startNav(String(url));
      }
      return origPushState(state, title, url);
    };
    window.history.pushState = patchedPushState;

    const handlePopState = () => {
      queueMicrotask(() => setNavigating(true));
    };

    const origFetch = window.fetch.bind(window);
    const patchedFetch: typeof window.fetch = (input, init) => {
      const reqUrl =
        typeof input === "string"
          ? input
          : input instanceof Request
            ? input.url
            : String(input);

      if (!shouldTrackApiFetch(reqUrl, window.location.origin)) {
        return origFetch(input, init);
      }

      queueMicrotask(() => setPendingApiCount((c) => c + 1));
      return origFetch(input, init).finally(() => {
        queueMicrotask(() => setPendingApiCount((c) => Math.max(0, c - 1)));
      });
    };
    window.fetch = patchedFetch;

    document.addEventListener("click", handleClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("popstate", handlePopState);
      if (window.history.pushState === patchedPushState) {
        window.history.pushState = origPushState;
      }
      if (window.fetch === patchedFetch) {
        window.fetch = origFetch;
      }
    };
  }, []);

  // Safety guard so cancelled navigations never strand the indicator
  useEffect(() => {
    if (!navigating) return;
    const safety = window.setTimeout(() => setNavigating(false), 12_000);
    return () => window.clearTimeout(safety);
  }, [navigating]);

  const active =
    navigating || isFetching > 0 || isMutating > 0 || pendingApiCount > 0;
  return <TopLoadingRibbonView active={active} />;
}
