import type { Metadata } from "next";

export const metadata: Metadata = { title: "Staff accounts" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
