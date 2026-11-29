import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Staff dashboard",
  description: "Call the next customer, serve and manage the live queue.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
