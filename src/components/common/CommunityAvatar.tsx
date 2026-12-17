"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

const PALETTE = [
  "bg-lime-700",
  "bg-sky-600",
  "bg-emerald-600",
  "bg-violet-600",
  "bg-rose-600",
  "bg-amber-600",
  "bg-indigo-600",
  "bg-teal-600",
];

function pickColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function CommunityAvatar({
  name,
  icon,
  size = "sm",
  className,
}: {
  name: string;
  icon?: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === "xs"
      ? "h-5 w-5 text-[10px]"
      : size === "sm"
        ? "h-6 w-6 text-xs"
        : size === "md"
          ? "h-9 w-9 text-sm"
          : "h-14 w-14 text-xl";

  if (icon && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={icon}
        alt={`c/${name}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn(
          "rounded-full object-cover shrink-0 bg-[var(--bg-subtle)]",
          dims,
          className
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "rounded-full flex items-center justify-center font-bold text-white shrink-0 select-none uppercase",
        dims,
        pickColor(name),
        className
      )}
    >
      {name.charAt(0) || "c"}
    </span>
  );
}
