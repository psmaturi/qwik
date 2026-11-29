import type { Metadata, Viewport } from "next";
import { Inter, Outfit } from "next/font/google";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

// Brand fonts: Outfit ExtraBold for the wordmark, headings and token numbers; Inter for UI text.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const outfit = Outfit({ subsets: ["latin"], weight: ["500", "600", "700", "800", "900"], variable: "--font-outfit", display: "swap" });

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3100");
const DESCRIPTION =
  "Virtual queues without an app: customers scan a QR code, wait anywhere, and get a WhatsApp message or phone notification when it's their turn. For clinics, banks, salons, restaurants and hotels.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Qwik — your turn, right on time", template: "%s · Qwik" },
  description: DESCRIPTION,
  applicationName: "Qwik",
  openGraph: {
    type: "website",
    siteName: "Qwik",
    title: "Qwik — your turn, right on time",
    description: DESCRIPTION,
    locale: "en_IN",
  },
  twitter: { card: "summary_large_image", title: "Qwik — your turn, right on time", description: DESCRIPTION },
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
