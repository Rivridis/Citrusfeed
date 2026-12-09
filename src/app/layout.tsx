import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { AppProviders } from "@/components/providers/AppProviders";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Citrusfeed — Clean Community Discussions",
    template: "%s | Citrusfeed",
  },
  description:
    "Browse trending posts, communities, and discussions with zero sign-up walls.",
  icons: {
    icon: "/logo.jpg",
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var raw=localStorage.getItem('citrusfeed-preferences');var theme='system';if(raw){var parsed=JSON.parse(raw);if(parsed&&parsed.state&&parsed.state.theme)theme=parsed.state.theme;}var dark=theme==='dark'||(theme==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',dark);}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Script id="citrusfeed-theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
