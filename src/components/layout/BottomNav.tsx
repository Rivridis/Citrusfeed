"use client";

import { Compass, Flame, Home } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";

export function BottomNav() {
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);

  const tabs = [
    {
      href: "/",
      label: user ? "Following" : "Home",
      icon: Home,
      active: pathname === "/" || pathname === "/all",
    },
    {
      href: "/popular",
      label: "Popular",
      icon: Flame,
      active: pathname === "/popular",
    },
    {
      href: "/explore",
      label: "Explore",
      icon: Compass,
      active:
        pathname === "/explore" ||
        pathname.startsWith("/t/") ||
        pathname.startsWith("/c/"),
    },
  ];

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md flex items-center justify-around px-2"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            prefetch={false}
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 flex-1 h-full text-[11px] font-medium transition-colors",
              tab.active
                ? "text-[var(--accent)] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            <Icon className="h-5 w-5" />
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
