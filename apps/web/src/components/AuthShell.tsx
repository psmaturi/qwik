import Link from "next/link";
import { Logo } from "./ui";

/** Split layout for sign-in / sign-up: form on the left, a live token slip on the right. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(420px,0.9fr)]">
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/" className="self-start">
          <Logo />
        </Link>
        <div className="my-auto w-full max-w-md py-10">
          <h1 className="font-board text-3xl font-extrabold leading-tight">{title}</h1>
          {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>
      <aside aria-hidden className="hidden items-center justify-center bg-ink p-12 [--notch-bg:var(--color-ink)] lg:flex">
        <div className="w-full max-w-sm">
          <div className="ticket">
            <div className="rounded-t-[18px] bg-signal px-7 pb-6 pt-7">
              <p className="text-lg font-bold">It's your turn</p>
              <p className="text-[15px]">General OPD</p>
              <p className="mt-3 font-board text-8xl font-black leading-none">A27</p>
              <p className="mt-3 font-board text-2xl font-extrabold">Go to Cabin 2 now</p>
            </div>
            <div className="ticket-tear px-7 py-6 text-[15px] text-muted">
              Sent on WhatsApp the moment staff press Call next.
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
