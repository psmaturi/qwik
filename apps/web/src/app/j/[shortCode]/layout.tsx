import type { Metadata } from "next";
import { fetchPublicBranch } from "@/lib/server-api";

// The join link is shared on WhatsApp and printed on posters: give it a real title and preview.
export async function generateMetadata({ params }: { params: Promise<{ shortCode: string }> }): Promise<Metadata> {
  const { shortCode } = await params;
  const info = await fetchPublicBranch(shortCode);
  if (!info) return { title: "Join the queue", description: "Join the queue from your phone and get notified when it's your turn." };
  const where = info.branch.orgName === info.branch.name ? info.branch.name : `${info.branch.orgName}, ${info.branch.name}`;
  const description = `Join the queue at ${where} from your phone. Wait anywhere and get notified when it's your turn.`;
  return {
    title: `Join the queue at ${info.branch.orgName}`,
    description,
    openGraph: { title: `Join the queue at ${info.branch.orgName}`, description },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
