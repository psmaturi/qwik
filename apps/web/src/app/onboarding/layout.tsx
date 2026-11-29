import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Set up your branch",
  description: "Choose your business type, add your branch and print your QR code.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
