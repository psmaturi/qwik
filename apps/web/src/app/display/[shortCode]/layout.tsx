import type { Metadata } from "next";
import { fetchPublicBranch } from "@/lib/server-api";

export async function generateMetadata({ params }: { params: Promise<{ shortCode: string }> }): Promise<Metadata> {
  const { shortCode } = await params;
  const info = await fetchPublicBranch(shortCode);
  return {
    title: info ? `Now serving at ${info.branch.orgName}` : "Now serving",
    description: "Live token display for the waiting area.",
    robots: { index: false, follow: false },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
