import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Brand";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-6xl px-6 py-5">
        <Link href="/" aria-label="Qwik home">
          <Logo />
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-start justify-center px-6 pb-24">
        <p className="rounded-lg bg-signal px-3 py-1 font-board text-2xl font-black text-ink">404</p>
        <h1 className="mt-5 font-board text-4xl font-extrabold leading-tight">This page isn&apos;t in the queue</h1>
        <p className="mt-3 text-lg text-muted">
          The link may be mistyped or out of date. If you scanned a QR code at a business, scan it again or ask the front desk for the link.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/" className="inline-flex h-12 items-center rounded-[var(--radius-ctl)] bg-go px-5 font-bold text-white hover:bg-go-dark">
            Go to the homepage
          </Link>
          <Link href="/login" className="inline-flex h-12 items-center rounded-[var(--radius-ctl)] border border-line bg-surface px-5 font-bold hover:border-ink-3">
            Sign in
          </Link>
        </div>
      </main>
    </div>
  );
}
