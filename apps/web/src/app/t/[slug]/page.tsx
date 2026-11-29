"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { BellRing, Clock, Star } from "lucide-react";
import { PushToggle } from "@/components/PushToggle";
import { Button, FormError, LiveIndicator, Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useLive } from "@/lib/live";
import { chime, unlockAudio } from "@/lib/sound";
import type { PublicStatus } from "@/lib/types";

const HEADLINE: Record<PublicStatus["status"], string> = {
  WAITING: "You're in the queue",
  CALLED: "It's your turn",
  SERVING: "You're being served",
  COMPLETED: "All done",
  CANCELLED: "You left the queue",
  NO_SHOW: "We missed you",
  SKIPPED: "You're on hold",
};

export default function StatusPage() {
  const { slug } = useParams<{ slug: string }>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"cancel" | "late" | null>(null);
  const lastStatus = useRef<string | null>(null);
  const firstAhead = useRef<number | null>(null);

  const { state, setState, connected, updatedAt, error: subError } = useLive<PublicStatus>(
    { kind: "token", slug },
    {
      event: "token:update",
      refreshEvent: "token:refresh",
      onState: (s) => {
        if (lastStatus.current && lastStatus.current !== "CALLED" && s.status === "CALLED") {
          chime();
          navigator.vibrate?.([300, 150, 300, 150, 600]);
        }
        lastStatus.current = s.status;
        if (s.status === "WAITING" && s.ahead !== null) {
          const key = `tf:first-ahead:${slug}`;
          const stored = Number(localStorage.getItem(key) ?? NaN);
          firstAhead.current = Number.isNaN(stored) ? s.ahead : Math.max(stored, s.ahead);
          localStorage.setItem(key, String(firstAhead.current));
        }
      },
    },
  );

  useEffect(() => {
    if (!state) return;
    document.title = state.status === "CALLED" ? `🔔 ${state.displayCode} — go to ${state.counterName}` : `${state.displayCode} · position ${state.position ?? "—"}`;
  }, [state]);

  async function act(action: "cancel" | "late" | "rejoin") {
    setBusy(action);
    setError(null);
    try {
      setState(await api<PublicStatus>(`/public/t/${slug}/${action}`, { method: "POST", auth: false }));
      setConfirming(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  }

  if (subError) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-md place-items-center p-6 text-center">
        <div>
          <h1 className="font-board text-2xl font-extrabold">Token not found</h1>
          <p className="mt-2 text-muted">This link may be mistyped or very old. Scan the QR code at the venue to join again.</p>
        </div>
      </main>
    );
  }
  if (!state) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Spinner label="Loading your token" />
      </main>
    );
  }

  const called = state.status === "CALLED";
  const total = Math.max(firstAhead.current ?? state.ahead ?? 0, state.ahead ?? 0);
  const progress = state.status === "WAITING" && total > 0 ? 1 - (state.ahead ?? 0) / (total + 1) : state.status === "WAITING" ? 0.9 : 1;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-4 py-6" onPointerDown={unlockAudio}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">{state.branch.orgName}</p>
          <p className="text-sm text-muted">{state.branch.name}</p>
        </div>
        <LiveIndicator connected={connected} updatedAt={updatedAt} />
      </header>

      {/* The token slip */}
      <section aria-labelledby="ticket-headline" className="ticket">
        <div className={cx("rounded-t-[18px] px-6 pb-5 pt-6 transition-colors", called ? "bg-signal" : "bg-surface")}>
          <h1 id="ticket-headline" className="flex items-center gap-2 text-lg font-bold">
            {called && <BellRing className="size-5" aria-hidden />}
            {HEADLINE[state.status]}
          </h1>
          <p className={cx("text-[15px]", called ? "text-ink" : "text-muted")}>{state.serviceName}</p>
          <p className="mt-3 font-board text-[5.5rem] font-black leading-none tracking-tight" aria-label={`Token ${state.displayCode}`}>
            {state.displayCode}
          </p>
          {called && (
            <p className="mt-3 font-board text-2xl font-extrabold" role="alert">
              Go to {state.counterName} now
            </p>
          )}
          {state.status === "SERVING" && <p className="mt-3 text-lg font-bold">At {state.counterName}</p>}
        </div>

        <div className="ticket-tear px-6 pb-6 pt-5">
          {state.status === "WAITING" && (
            <>
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="text-sm text-muted">Your position</p>
                  <p key={state.position} className="animate-number-in font-board text-5xl font-black leading-none">
                    {state.position}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-muted">Estimated wait</p>
                  <p className="flex items-center justify-end gap-1.5 text-xl font-bold">
                    <Clock className="size-5 text-muted" aria-hidden />
                    {state.estimate?.label ?? "Counters closed"}
                  </p>
                </div>
              </div>
              <div
                className="mt-4 h-2.5 overflow-hidden rounded-full bg-line-2"
                role="progressbar"
                aria-label="Progress through the queue"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
              >
                <div className="h-full rounded-full bg-go transition-[width] duration-700" style={{ width: `${Math.max(6, progress * 100)}%` }} />
              </div>
              <p className="mt-2 text-[15px] text-muted">
                {state.ahead === 0 ? "You're next. Please stay close." : `${state.ahead} ${state.ahead === 1 ? "person" : "people"} ahead of you.`}
              </p>
            </>
          )}
          {state.status === "SKIPPED" && <p className="text-[15px]">Staff put your token on hold. Please speak to the front desk.</p>}
          {state.status === "NO_SHOW" && (
            <p className="text-[15px]">We called you but couldn't find you. {state.canRejoin ? "You can rejoin once, at the back of the queue." : ""}</p>
          )}
          {state.status === "CANCELLED" && <p className="text-[15px]">Your token is cancelled. You can join again any time.</p>}
          {state.status === "COMPLETED" && <Rating slug={slug} given={state.feedbackGiven} />}
          {(state.status === "CALLED" || state.status === "SERVING") && (
            <p className="text-[15px] text-muted">Keep this page open. It updates by itself.</p>
          )}
        </div>
      </section>

      {state.nowServing.length > 0 && state.status === "WAITING" && (
        <section aria-label="Now serving" className="rounded-[var(--radius-card)] bg-ink px-5 py-4 text-white">
          <p className="text-sm text-white/70">Now serving</p>
          <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            {state.nowServing.map((n) => (
              <li key={n.displayCode} className="text-lg">
                <span className="font-board font-extrabold text-signal">{n.displayCode}</span> at {n.counterName}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(state.status === "WAITING" || state.status === "SKIPPED") && <PushToggle slug={slug} />}

      <FormError message={error} />

      <section aria-label="Actions" className="flex flex-col gap-3">
        {state.status === "NO_SHOW" && state.canRejoin && (
          <Button variant="go" size="lg" loading={busy === "rejoin"} onClick={() => act("rejoin")}>
            Rejoin the queue
          </Button>
        )}
        {(state.status === "CANCELLED" || (state.status === "NO_SHOW" && !state.canRejoin) || state.status === "COMPLETED") && (
          <Link href={`/j/${state.branch.shortCode}`} className="inline-flex h-12 items-center justify-center rounded-[var(--radius-ctl)] border border-line bg-surface font-bold hover:border-ink-3">
            Join a queue again
          </Link>
        )}

        {confirming ? (
          <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4" role="alertdialog" aria-labelledby="confirm-title">
            <p id="confirm-title" className="font-bold">
              {confirming === "cancel" ? "Leave the queue?" : "Move back 3 places?"}
            </p>
            <p className="mt-1 text-[15px] text-muted">
              {confirming === "cancel" ? "You'll lose your place. You can join again later." : "You can do this once. Use it if you're on your way but won't make it in time."}
            </p>
            <div className="mt-4 flex gap-3">
              <Button variant={confirming === "cancel" ? "stop" : "ink"} loading={busy === confirming} onClick={() => act(confirming)}>
                {confirming === "cancel" ? "Leave the queue" : "Move me back"}
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(null)}>
                Keep my place
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {state.canLate && (
              <Button variant="outline" size="lg" onClick={() => setConfirming("late")}>
                I'm running late
              </Button>
            )}
            {state.canCancel && (
              <Button variant="stop" size="lg" onClick={() => setConfirming("cancel")}>
                Leave the queue
              </Button>
            )}
          </div>
        )}
      </section>

      <p className="mt-auto pt-4 text-center text-sm text-muted">Bookmark this page to come back to your token.</p>
    </main>
  );
}

function Rating({ slug, given }: { slug: string; given: boolean }) {
  const [rating, setRating] = useState(0);
  const [sent, setSent] = useState(given);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) return <p className="text-[15px]">Thanks for your feedback.</p>;

  async function send(r: number) {
    setRating(r);
    setBusy(true);
    setError(null);
    try {
      await api(`/public/t/${slug}/feedback`, { method: "POST", body: { rating: r }, auth: false });
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send your rating.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={busy}>
      <legend className="text-[15px] font-bold">How was your visit?</legend>
      <div className="mt-3 flex gap-2">
        {[1, 2, 3, 4, 5].map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => send(r)}
            aria-label={`${r} star${r > 1 ? "s" : ""}`}
            className="grid size-12 cursor-pointer place-items-center rounded-[var(--radius-ctl)] border border-line hover:border-signal"
          >
            <Star className={cx("size-6", r <= rating ? "fill-signal text-signal" : "text-muted")} aria-hidden />
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-sm font-bold text-stop">{error}</p>}
    </fieldset>
  );
}
