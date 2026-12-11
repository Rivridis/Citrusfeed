import type { Metadata } from "next";
import {
  ExternalLink,
  Globe,
  Heart,
  HelpCircle,
  Info,
  KeyRound,
  Layers,
  Server,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { DiscordIcon, GitHubIcon } from "@/components/common/BrandIcons";
import { AppShell } from "@/components/layout/AppShell";
import {
  DEFAULT_DONATE_URL,
  DISCORD_URL,
  GITHUB_URL,
  WEBSITE_VISITS_COUNT,
} from "@/config/links";

export const metadata: Metadata = {
  title: "About & Resources",
};

const DONATION_STEPS = [
  {
    step: "Step 1",
    title: "Proper Custom Domain",
    description:
      "Securing a dedicated domain name, SSL, and DNS setup so Citrusfeed has a permanent, easy-to-remember home.",
    icon: Globe,
  },
  {
    step: "Step 2",
    title: "Hosting a Custom Server",
    description:
      "Running our own dedicated, fast community server with instant signups—no waiting on third-party approvals—while staying connected to all public communities.",
    icon: Server,
  },
  {
    step: "Step 3",
    title: "Unified Single-Account Login",
    description:
      "Building a unified single-account system so one login works across Citrusfeed and our upcoming Mastodon integration without juggling separate accounts.",
    icon: KeyRound,
  },
  {
    step: "Step 4",
    title: "Future Mastodon Integration",
    description:
      "Adding seamless Mastodon support (timelines, profiles, and cross-Fediverse discovery via a dedicated companion experience or integrated view) alongside Lemmy.",
    icon: Layers,
  },
  {
    step: "Step 5",
    title: "Fast Media Caching & Reliability",
    description:
      "Funding dedicated media proxying, feed caching, and uptime monitoring so images, videos, and threads stay snappy during traffic spikes.",
    icon: Zap,
  },
  {
    step: "Step 6",
    title: "Ad-Free Future & Full Interactions",
    description:
      "Keeping Citrusfeed 100% ad-free and tracker-free while expanding into voting, commenting, post creation, and mobile polish.",
    icon: Sparkles,
  },
];

export default function AboutPage() {
  const donateUrl =
    process.env.NEXT_PUBLIC_DONATE_URL?.trim() || DEFAULT_DONATE_URL;

  return (
    <AppShell mobileTitle="Resources">
      <div className="px-3.5 py-4 lg:p-0 space-y-4">
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-[var(--accent)] font-bold text-sm">
              <Info className="h-4 w-4" />
              <span>About Citrusfeed</span>
            </div>
            <span className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)]">
              <Users className="h-3 w-3 text-[var(--accent)]" />
              <span>website visits:</span>
              <strong className="font-bold text-[var(--text-primary)] tabular-nums">
                {WEBSITE_VISITS_COUNT}
              </strong>
            </span>
          </div>
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
            Clean, topic-first community discussions
          </h1>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Citrusfeed is a fast, consumer-friendly web client for public Lemmy
            communities—designed so you can browse feeds, dive into nested
            discussions, and sync your favorite communities across devices
            without decentralized jargon.
          </p>
          <div className="pt-1 flex items-center flex-wrap gap-2.5">
            <a
              href={DISCORD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 h-9 rounded-full bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-bold transition-colors"
            >
              <DiscordIcon className="h-4 w-4" />
              <span>Join Discord</span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-bold transition-colors"
            >
              <GitHubIcon className="h-4 w-4" />
              <span>GitHub Repo</span>
              <ExternalLink className="h-3 w-3 text-[var(--text-muted)]" />
            </a>
          </div>
        </section>

        <section
          id="donate"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="flex items-center gap-2 text-rose-500 font-bold text-sm">
                <Heart className="h-4 w-4" />
                <span>Support &amp; Donate</span>
              </div>
              <p className="text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">
                Citrusfeed is completely ad-free with zero paywalls. Every
                contribution directly funds custom server hosting, unified
                accounts, and upcoming Mastodon integration milestones below.
              </p>
            </div>
            <a
              href={donateUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-bold shadow-sm transition-colors shrink-0"
            >
              <Heart className="h-4 w-4" />
              <span>Support on Ko-fi</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Where Donations Go (Transparency Roadmap)
            </h2>
            <div className="space-y-2">
              {DONATION_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="flex items-start gap-3 p-3 rounded-xl bg-[var(--bg-subtle)]/60 border border-[var(--border-subtle)]"
                  >
                    <span className="h-8 w-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--accent)]">
                          {item.step}
                        </span>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          {item.title}
                        </h3>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section
          id="help"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-[var(--text-primary)] font-bold text-sm">
            <HelpCircle className="h-4 w-4 text-[var(--accent)]" />
            <span>Help &amp; FAQ</span>
          </div>
          <div className="space-y-2.5 text-sm text-[var(--text-secondary)]">
            <div>
              <strong className="text-[var(--text-primary)]">
                How does cross-device login work?
              </strong>
              <p className="text-xs mt-0.5 leading-relaxed">
                Sign in with the email and password you registered with on any
                device. Citrusfeed syncs your Following feed and My Communities
                directly from your account.
              </p>
            </div>
            <div>
              <strong className="text-[var(--text-primary)]">
                Keyboard shortcuts:
              </strong>
              <p className="text-xs mt-0.5 leading-relaxed">
                Press{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] font-mono">
                  /
                </kbd>{" "}
                to focus Search, or{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] font-mono">
                  Esc
                </kbd>{" "}
                to close modals and drawers.
              </p>
            </div>
          </div>
        </section>

        <section
          id="privacy"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-2"
        >
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
            <ShieldCheck className="h-4 w-4" />
            <span>Privacy</span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Citrusfeed uses an encrypted, HTTP-only session cookie solely to
            authenticate your requests. Your password is never stored, and no
            third-party ad trackers are used.
          </p>
          <div className="pt-1">
            <Link
              href="/explore"
              prefetch={false}
              className="text-xs font-bold text-[var(--accent)] hover:underline"
            >
              Back to Explore →
            </Link>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
