import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Qwik to run your queue: call the next customer, manage counters and see analytics.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
