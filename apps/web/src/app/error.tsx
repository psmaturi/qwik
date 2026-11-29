"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Logo } from "@/components/Brand";

/** Shown when a page crashes: a way forward instead of a blank screen. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-6xl px-6 py-5">
        <Link href="/" aria-label="Qwik home">
          <Logo />
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-start justify-center px-6 pb-24">
        <h1 className="font-board text-4xl font-extrabold leading-tight">Something went wrong on this page</h1>
        <p className="mt-3 text-lg text-muted">
          Your place in any queue is safe: it&apos;s saved on our server. Try again, or go back to the homepage.
        </p>
        {error.digest && <p className="mt-2 text-sm text-muted">Reference: {error.digest}</p>}
        <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" onClick={reset} className="inline-flex h-12 cursor-pointer items-center rounded-[var(--radius-ctl)] bg-go px-5 font-bold text-white hover:bg-go-dark">
            Try again
          </button>
          <Link href="/" className="inline-flex h-12 items-center rounded-[var(--radius-ctl)] border border-line bg-surface px-5 font-bold hover:border-ink-3">
            Go to the homepage
          </Link>
        </div>
      </main>
    </div>
  );
}
