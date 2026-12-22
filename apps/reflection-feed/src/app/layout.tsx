import type { Metadata, Viewport } from "next";
import { Outfit } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Downloaded once at build time and served from this Worker, so a visit makes no request to Google.
const outfit = Outfit({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-outfit" });

export const metadata: Metadata = {
  title: "ReflectionFeed",
  description: "A private feed that brings your notes, sermons and highlights back for reflection.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

/** The root layout: the Outfit typeface and a plain white page. */
export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="en" className={outfit.variable}>
      <body className="min-h-screen bg-white font-sans text-gray-900 antialiased">{children}</body>
    </html>
  );
}
