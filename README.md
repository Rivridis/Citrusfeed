<div align="center">

<img src="public/logo.jpg" alt="Citrusfeed Logo" width="96" height="96" style="border-radius: 50%;" />

# Citrusfeed

**A fast, consumer-friendly web client for Lemmy, familiar discussions without the decentralized jargon.**

<p>
  <a href="#features">Features</a> •
  <a href="#tech-stack">Tech Stack</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#getting-started">Getting Started</a> •
  <a href="#roadmap-and-support">Roadmap &amp; Support</a> •
  <a href="https://discord.gg/eVKE3A3fH9">Discord</a> •
  <a href="https://github.com/Rivridis/Citrusfeed">GitHub</a>
</p>

![Next.js](https://img.shields.io/badge/Next.js-16.5.1-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19.3-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-38B2AC?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-3.2-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)
[![Discord](https://img.shields.io/badge/Discord-Join_Community-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/eVKE3A3fH9)
[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support_Citrusfeed-65A30D?style=for-the-badge&logo=kofi&logoColor=white)](https://ko-fi.com/rivridis)

<br />
<br />

<img src="homescreen.png" alt="Citrusfeed home feed showing Following feed, My Communities sidebar, and Popular Communities" width="900" style="border-radius: 12px;" />

</div>

---

## What is Citrusfeed?

**Citrusfeed** is a modern, topic-first web frontend for public [Lemmy](https://join-lemmy.org/) communities designed to feel immediately natural to everyday discussion-forum users.

Decentralized networks often overwhelm newcomers with `!community@instance.tld` syntax, server selection screens, and account walls before showing a single post. Citrusfeed strips away that friction:

- **Zero Login Walls** — Opens straight into live public feeds (`Home` / `Popular`, `All`, `Explore`, and topic hubs) on first visit.
- **Clean Presentation** — Formats communities as `c/Community` and authors as clean usernames without `@domain` or `u/` clutter, keeping federation details neatly tucked inside community info panels.
- **Fresh Citrus Theme** — High-contrast light and dark modes styled with a crisp lime-citrus palette instead of recycled orange clones.
- **Optional Synced Accounts** — Sign up or sign in to sync subscribed communities and preferences across devices.
- Transparency Note: This was made using a coding agent, though all the design decisions made are purely mine.
---

## Features

### 📰 Browsing & Discovery
- **Instant Live Feeds**: Browse **Popular**, **All**, **Following** (when signed in), and topic pages (`/t/[topic]`) with **Hot**, **Top** (time-windowed), and **New** sorting.
- **Smart Search & Deduplication**: Global search across posts and communities with **Active**, **Top (Month)**, and **New** sorting, member & monthly-active counts, and automatic deduplication that favors live communities over dormant mirrors.
- **Explore Directory**: Curated everyday topic categories alongside live community discovery at `/explore` and `/communities`.
- **Deep Comment Trees**: Collapsible, indented nested discussion threads with OP badges, markdown formatting (`GFM`, `::: spoiler` blocks), and sanitized HTML.

### 🔐 Seamless Accounts & Multi-Server Login
- **Email / Username Login & Rotation**: Supports signing in across default hubs (`lemmy.world`, `sh.itjust.works`) or any custom public instance host via expandable advanced options.
- **Conflict Resolution**: Automatically detects multi-instance matches and lets you pick the exact account cleanly.
- **Guided Topic Onboarding**: Pick topics (`What are you into?`) and batch-subscribe to active communities right after signup.
- **HTTP-Only Session Cookies**: Credentials and tokens stay server-side behind Next.js API routes.

### 🛡️ Media & Safety Controls
- **Media Previews & Lightbox**: Supports single images, swipeable/stepped galleries, thumbnails with fallback handling, link preview cards, and text previews.
- **NSFW Blur-to-Reveal & Search Filters**: NSFW media stays blurred by default with per-user controls (**Show NSFW in Search**, **Blur NSFW Media**) synced to account settings.
- **18+ Age Confirmation Gate**: Prompts `"Are you 18 or older?"` whenever enabling NSFW visibility or unblurring NSFW media (with an instant child-safe redirect on `"No"`).

### 📱 Responsive Desktop & Mobile Shell
- **Desktop**: Sticky top bar with global search, collapsible left navigation sidebar, centered post stream, and contextual right community info sidebar.
- **Mobile**: Compact slide-out navigation drawer, full-width thumb-friendly cards, and a persistent bottom navigation bar.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | [Next.js 16.5.1](https://nextjs.org/) (App Router, Turbopack) |
| **UI & Styling** | [React 19.3](https://react.dev/), [Tailwind CSS v4](https://tailwindcss.com/), [Lucide Icons](https://lucide.dev/) |
| **Language** | [TypeScript 5](https://www.typescriptlang.org/) |
| **Data & Caching** | [TanStack Query v5](https://tanstack.com/query/latest) |
| **Client State** | [Zustand v5](https://zustand.docs.pmnd.rs/) (persisted theme, blur, sidebar, and recent communities) |
| **Markdown** | `react-markdown`, `remark-gfm`, `rehype-sanitize` |
| **Testing** | [Vitest 3](https://vitest.dev/), Testing Library (`@testing-library/react`), [Playwright](https://playwright.dev/) |

---

## Architecture

```text
src/
├── app/
│   ├── page.tsx                  # Home / Following / Popular entry feed
│   ├── popular/ & all/           # Public feed routes
│   ├── explore/ & communities/   # Topic & community discovery directories
│   ├── search/                   # SSR + interactive post & community search
│   ├── t/[topic]/                # Topic category feeds
│   ├── c/[slug]/                 # Community header, info panel, and feed
│   ├── post/[id]/                # Full post thread and nested comments
│   ├── about/                    # Project overview, support & transparent roadmap
│   └── api/lemmy/                # Server-side Lemmy gateway, auth, settings & subscriptions
├── components/
│   ├── auth/                     # AuthModal & OnboardingModal
│   ├── comments/                 # Recursive collapsible CommentItem & CommentSection
│   ├── common/                   # AdultConfirmModal, CommunityAvatar, MarkdownContent
│   ├── community/                # CommunityHeader, CommunityInfoPanel, SubscribeButton
│   ├── feed/                     # PostCard, PostFeed, PostMediaPreview, SortBar
│   ├── layout/                   # AppShell, TopBar, LeftSidebar, RightSidebar, BottomNav
│   └── search/                   # SearchResultsView
├── config/
│   ├── instances.ts              # Signup instance rotation & host validation
│   └── topics.ts                 # Curated everyday topic taxonomy
├── lib/
│   ├── auth/session.ts           # Signed HTTP-only session cookie helpers
│   └── lemmy/                    # Lemmy API client, auth client, normalizers & types
└── stores/
    ├── auth.ts                   # Auth user, subscriptions & modal state
    └── preferences.ts            # Theme, NSFW blur, age gate & UI preferences
```

---

## Getting Started

### Prerequisites
- **Node.js 20+** and `npm`

### Installation & Local Development

```bash
# 1. Clone the repository
git clone https://github.com/Rivridis/Citrusfeed.git
cd Citrusfeed

# 2. Install dependencies
npm install

# 3. Start the development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Environment Variables (Optional)

Citrusfeed runs out of the box with sensible defaults. For production deployments, you can set:

| Variable | Description | Default |
| :--- | :--- | :--- |
| `SESSION_SECRET` | Secret key used to sign HTTP-only session cookies | Built-in dev fallback |
| `LEMMY_GATEWAY_URL` | Base Lemmy instance used for public unauthenticated reads | Default public gateway |
| `NEXT_PUBLIC_DONATE_URL` | Support link shown on the `/about` resources page | `https://ko-fi.com/rivridis` |

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Create an optimized production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint across the repository |
| `npm run test` | Run unit & component test suites with Vitest |
| `npm run test:watch` | Run Vitest in watch mode |

---

## Roadmap and Support

Citrusfeed is completely ad-free with zero paywalls. Community support on [Ko-fi](https://ko-fi.com/rivridis) directly funds custom server hosting, unified accounts, and **upcoming Mastodon integration** (also visible in `/about#donate`):

1. **Proper Custom Domain** — Dedicated domain, SSL, and DNS setup.
2. **Hosting a Custom Server** — Dedicated high-speed community server with instant signups while staying connected to public communities.
3. **Unified Single-Account Login** — One login across Citrusfeed and our upcoming Mastodon integration without juggling separate accounts.
4. **Future Mastodon Integration** — Seamless Mastodon support (timelines, profiles, and cross-Fediverse discovery via a dedicated companion experience or integrated view) alongside Lemmy.
5. **Fast Media Caching & Reliability** — Dedicated media proxying, feed caching, and uptime monitoring.
6. **Ad-Free Future & Full Interactions** — Expanding into voting, commenting, post creation, and mobile polish without ads.

## Community and Links

- **Discord**: [Join the Citrusfeed Discord](https://discord.gg/eVKE3A3fH9)
- **GitHub**: [Rivridis/Citrusfeed](https://github.com/Rivridis/Citrusfeed)
- **Donate**: [Ko-fi](https://ko-fi.com/rivridis)

<div align="center">
  <br />
  <a href="https://discord.gg/eVKE3A3fH9">
    <img src="https://img.shields.io/badge/Discord-Join_Our_Server-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Join Citrusfeed Discord" />
  </a>
  &nbsp;
  <a href="https://ko-fi.com/rivridis">
    <img src="https://img.shields.io/badge/Buy_Me_a_Coffee_on_Ko--fi-Support_the_Project-65A30D?style=for-the-badge&logo=kofi&logoColor=white" alt="Support Citrusfeed on Ko-fi" />
  </a>
</div>
