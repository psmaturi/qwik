import Link from "next/link";
import { Logo } from "@/components/ui";
import { TAGLINE } from "@/components/Brand";
import { HeroTicket } from "@/components/HeroTicket";

const STEPS = [
  { title: "Scan the QR code", body: "At the entrance. WhatsApp opens with the message ready, so joining takes one tap. No app to download." },
  { title: "Wait anywhere", body: "Sit, shop or step out for chai. Their place and estimated wait update live on their phone." },
  { title: "Get called", body: "Staff press Call next. The customer gets a WhatsApp message and the TV shows the token and counter." },
];

const BUSINESSES = [
  { name: "Clinics and hospitals", queue: "One per doctor or department", counter: "Doctor's cabin", extra: "Priority for emergencies and senior citizens" },
  { name: "Banks and post offices", queue: "Cash, loans, KYC", counter: "Counters 1–5", extra: "One counter can serve several queues" },
  { name: "Salons", queue: "Haircut, facial, colour", counter: "Chair or stylist", extra: "Optional preferred stylist" },
  { name: "Restaurants", queue: "One waitlist", counter: "Tables for 2, 4, 6", extra: "Groups matched to tables that fit" },
  { name: "Hotels", queue: "Check-in, concierge, dining", counter: "Reception desk", extra: "Booking ID asked while waiting" },
  { name: "Government offices", queue: "Per service or document", counter: "Window", extra: "Same flow, no app install" },
];

export default function Landing() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Link href="/login" className="inline-flex h-10 items-center rounded-[var(--radius-ctl)] px-4 font-bold hover:bg-line-2">
            Sign in
          </Link>
          <Link href="/register" className="inline-flex h-10 items-center rounded-[var(--radius-ctl)] bg-ink px-4 font-bold text-white hover:bg-ink-2">
            Create account
          </Link>
        </nav>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-6 pb-20 pt-10 lg:grid-cols-[1.1fr_0.9fr] lg:pt-16">
          <div>
            <h1 className="max-w-[14ch] font-board text-[clamp(2.6rem,6vw,4.6rem)] font-black leading-[0.98]">Let people wait anywhere.</h1>
            <p className="mt-6 max-w-[54ch] text-lg leading-relaxed text-muted">
              Customers scan a QR code, join your queue on WhatsApp and get a message when it's their turn. Staff call the next person with one tap, and the TV
              shows who's being served.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className="inline-flex h-13 items-center rounded-[var(--radius-ctl)] bg-go px-6 text-lg font-bold text-white hover:bg-go-dark">
                Set up your queue
              </Link>
              <Link href="/j/BR-DEMO" className="inline-flex h-13 items-center rounded-[var(--radius-ctl)] border border-line bg-surface px-6 text-lg font-bold hover:border-ink-3">
                Join the demo clinic
              </Link>
            </div>
            <p className="mt-4 text-sm text-muted">Works for walk-ins without WhatsApp too: staff can add them, or they join on the web.</p>
          </div>
          <HeroTicket />
        </section>

        <section aria-labelledby="how" className="bg-ink py-20 text-white">
          <div className="mx-auto max-w-6xl px-6">
            <h2 id="how" className="font-board text-3xl font-extrabold">
              How a visit works
            </h2>
            <ol className="mt-10 grid gap-10 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="font-board text-5xl font-black text-signal">{i + 1}</span>
                  <h3 className="mt-3 text-xl font-bold">{s.title}</h3>
                  <p className="mt-2 max-w-[38ch] leading-relaxed text-white/75">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="who" className="mx-auto max-w-6xl px-6 py-20">
          <h2 id="who" className="font-board text-3xl font-extrabold">
            One system for every kind of counter
          </h2>
          <p className="mt-3 max-w-[60ch] text-lg text-muted">
            Pick your business type and we set up the queues and counters. Change names, questions and timings any time. Your printed QR code keeps working.
          </p>
          <div className="mt-10 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead>
                <tr className="border-b-2 border-ink text-sm">
                  <th scope="col" className="py-3 pr-6">Business</th>
                  <th scope="col" className="py-3 pr-6">Queues</th>
                  <th scope="col" className="py-3 pr-6">Called to</th>
                  <th scope="col" className="py-3">Handled for you</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {BUSINESSES.map((b) => (
                  <tr key={b.name}>
                    <th scope="row" className="py-4 pr-6 font-bold">
                      {b.name}
                    </th>
                    <td className="py-4 pr-6 text-muted">{b.queue}</td>
                    <td className="py-4 pr-6 text-muted">{b.counter}</td>
                    <td className="py-4 text-muted">{b.extra}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-24">
          <div className="flex flex-col items-start justify-between gap-6 rounded-[var(--radius-card)] bg-signal px-8 py-10 md:flex-row md:items-center">
            <div>
              <h2 className="font-board text-3xl font-extrabold">Ready in ten minutes</h2>
              <p className="mt-2 max-w-[52ch] text-lg">Create an account, choose your business type, and print your QR code. That's the setup.</p>
            </div>
            <Link href="/register" className="inline-flex h-13 shrink-0 items-center rounded-[var(--radius-ctl)] bg-ink px-6 text-lg font-bold text-white hover:bg-ink-2">
              Create a free account
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-sm text-muted">
          <span className="flex flex-wrap items-center gap-3">
            <Logo size="sm" />
            <span className="font-display text-base font-semibold text-ink-3">{TAGLINE}</span>
          </span>
          <p>Customers only get messages about their own token. No marketing, ever.</p>
        </div>
      </footer>
    </div>
  );
}
