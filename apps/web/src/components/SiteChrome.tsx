"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { Logo, TAGLINE } from "./Brand";

/** Demo links (seeded demo clinic) are shown only when the demo data exists. */
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
export const DEMO_CODE = "BR-DEMO";

const NAV = [
  { href: "/#how", label: "How it works" },
  { href: "/#who", label: "Who it's for" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="relative z-30">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5">
        <Link href="/" aria-label="Qwik home">
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="inline-flex h-10 items-center rounded-[var(--radius-ctl)] px-3 font-medium text-ink-3 hover:bg-line-2 hover:text-ink">
              {n.label}
            </Link>
          ))}
          <Link href="/login" className="ml-2 inline-flex h-10 items-center rounded-[var(--radius-ctl)] px-4 font-bold hover:bg-line-2">
            Sign in
          </Link>
          <Link href="/register" className="inline-flex h-10 items-center rounded-[var(--radius-ctl)] bg-ink px-4 font-bold text-white hover:bg-ink-2">
            Create account
          </Link>
        </nav>
        <button
          type="button"
          className="grid size-11 cursor-pointer place-items-center rounded-[var(--radius-ctl)] hover:bg-line-2 md:hidden"
          aria-expanded={open}
          aria-controls="site-mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
        </button>
      </div>
      {open && (
        <nav id="site-mobile-menu" aria-label="Main" className="absolute inset-x-0 top-full border-y border-line bg-surface px-5 pb-5 pt-2 shadow-lg md:hidden">
          <ul className="flex flex-col">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} onClick={() => setOpen(false)} className="flex h-12 items-center border-b border-line-2 font-bold">
                  {n.label}
                </Link>
              </li>
            ))}
            {DEMO_MODE && (
              <li>
                <Link href={`/j/${DEMO_CODE}`} onClick={() => setOpen(false)} className="flex h-12 items-center border-b border-line-2 font-bold">
                  Try the demo clinic
                </Link>
              </li>
            )}
          </ul>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Link href="/login" onClick={() => setOpen(false)} className="inline-flex h-12 items-center justify-center rounded-[var(--radius-ctl)] border border-line font-bold">
              Sign in
            </Link>
            <Link href="/register" onClick={() => setOpen(false)} className="inline-flex h-12 items-center justify-center rounded-[var(--radius-ctl)] bg-ink font-bold text-white">
              Create account
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}

function CurrentYear() {
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => setYear(new Date().getFullYear()), []);
  return <span suppressHydrationWarning>{year ?? new Date().getFullYear()}</span>;
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Link href="/" aria-label="Qwik home">
            <Logo />
          </Link>
          <p className="mt-3 font-display text-lg font-semibold text-ink-3">{TAGLINE}</p>
          <p className="mt-2 max-w-[42ch] text-[15px] text-muted">Customers only get messages about their own token. No marketing, ever.</p>
        </div>
        <nav aria-label="Product">
          <h2 className="text-sm font-bold text-muted">Product</h2>
          <ul className="mt-3 flex flex-col gap-2 text-[15px]">
            <li><Link href="/#how" className="hover:underline">How it works</Link></li>
            <li><Link href="/#who" className="hover:underline">Who it&apos;s for</Link></li>
            {DEMO_MODE && (
              <>
                <li><Link href={`/j/${DEMO_CODE}`} className="hover:underline">Try the demo clinic</Link></li>
                <li><a href={`/display/${DEMO_CODE}`} target="_blank" rel="noreferrer" className="hover:underline">Demo TV screen</a></li>
              </>
            )}
          </ul>
        </nav>
        <nav aria-label="Account">
          <h2 className="text-sm font-bold text-muted">For businesses</h2>
          <ul className="mt-3 flex flex-col gap-2 text-[15px]">
            <li><Link href="/register" className="hover:underline">Create an account</Link></li>
            <li><Link href="/login" className="hover:underline">Sign in</Link></li>
            <li><a href="https://github.com/psmaturi/qwik" target="_blank" rel="noreferrer" className="hover:underline">Source code on GitHub</a></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-line-2">
        <p className="mx-auto max-w-6xl px-5 py-5 text-sm text-muted sm:px-6">
          © <CurrentYear /> Qwik. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
