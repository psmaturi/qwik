import type { Metadata, Viewport } from "next";
import { Inter, Outfit } from "next/font/google";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

// Brand fonts: Outfit ExtraBold for the wordmark, headings and token numbers; Inter for UI text.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const outfit = Outfit({ subsets: ["latin"], weight: ["500", "600", "700", "800", "900"], variable: "--font-outfit", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Qwik — your turn, right on time", template: "%s · Qwik" },
  description: "Customers scan a QR code, join the queue on WhatsApp, and get called when it's their turn. For clinics, banks, salons, restaurants and hotels.",
};

export const viewport: Viewport = {
  themeColor: "#047857",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable}`}>
      <body className="min-h-dvh font-sans">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
