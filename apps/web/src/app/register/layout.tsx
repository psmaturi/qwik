import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create your business account",
  description: "Set up a virtual queue for your clinic, bank, salon, restaurant or hotel in about ten minutes. Customers join by QR code.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
