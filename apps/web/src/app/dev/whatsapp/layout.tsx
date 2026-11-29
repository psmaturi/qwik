import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "WhatsApp simulator",
  description: "Try the Qwik WhatsApp bot without a phone.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
