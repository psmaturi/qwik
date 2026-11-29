import type { Metadata } from "next";

// Status links are private (they contain the customer's secret token slug).
export const metadata: Metadata = {
  title: "Your token",
  description: "Your live place in the queue.",
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
