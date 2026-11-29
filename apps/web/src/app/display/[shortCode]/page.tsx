"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { Maximize, Volume2, VolumeX } from "lucide-react";
import { LiveIndicator, cx } from "@/components/ui";
import { useLive } from "@/lib/live";
import { announce, chime, unlockAudio } from "@/lib/sound";
import type { DisplayState } from "@/lib/types";

/**
 * TV display — meant to be read from across a waiting room. Amber-on-indigo
 * like a token board. Only token codes and counter names, never people's names.
 */
export default function DisplayPage() {
  const { shortCode } = useParams<{ shortCode: string }>();
  const [sound, setSound] = useState(false);
  const [voice, setVoice] = useState(true);
  const [flash, setFlash] = useState<{ code: string; key: number } | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  const { state, connected, updatedAt, error } = useLive<DisplayState>(
    { kind: "display", shortCode },
    {
      event: "display:update",
      on: {
        "display:called": (d: { displayCode: string; counterName: string }) => {
          setFlash({ code: d.displayCode, key: Date.now() });
          clearTimeout(flashTimer.current);
          flashTimer.current = setTimeout(() => setFlash(null), 2400);
          if (soundRef.current) {
            chime();
            if (voiceRef.current) setTimeout(() => announce(d.displayCode, d.counterName), 1100);
          }
        },
      },
    },
  );

  const [clock, setClock] = useState<Date | null>(null);
  useEffect(() => {
    setClock(new Date());
    const t = setInterval(() => setClock(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);

  if (error) {
    return (
      <main className="grid min-h-dvh place-items-center bg-ink p-10 text-center text-white">
        <div>
          <p className="font-board text-4xl font-extrabold">Display not found</p>
          <p className="mt-3 text-xl text-white/70">Check the branch code in the address: {shortCode}</p>
        </div>
      </main>
    );
  }

  const [latest, ...others] = state?.nowServing ?? [];

  return (
    <main className="flex min-h-dvh flex-col bg-ink text-white">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-white/10 px-[3vw] py-[2vh]">
        <div>
          <h1 className="font-board text-[clamp(1.4rem,2.4vw,2.6rem)] font-extrabold leading-tight">{state?.branch.orgName ?? "…"}</h1>
          <p className="text-[clamp(1rem,1.4vw,1.6rem)] text-white/70">{state?.branch.name}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <span className="no-print">
            <LiveIndicator connected={connected} updatedAt={updatedAt} dark />
          </span>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              setSound((s) => !s);
            }}
            className="no-print inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-white/20 px-3 text-sm hover:bg-white/10"
            aria-pressed={sound}
          >
            {sound ? <Volume2 className="size-4" aria-hidden /> : <VolumeX className="size-4" aria-hidden />}
            {sound ? "Sound on" : "Turn sound on"}
          </button>
          {sound && (
            <label className="no-print inline-flex cursor-pointer items-center gap-2 text-sm text-white/80">
              <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} className="size-4 accent-signal" />
              Voice
            </label>
          )}
          <button
            type="button"
            onClick={() => void document.documentElement.requestFullscreen?.()}
            className="no-print grid size-11 cursor-pointer place-items-center rounded-lg border border-white/20 hover:bg-white/10"
            aria-label="Full screen"
          >
            <Maximize className="size-4" aria-hidden />
          </button>
          <time className="font-board text-[clamp(1.4rem,2.4vw,2.6rem)] font-bold tabular" suppressHydrationWarning>
            {clock?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </time>
        </div>
      </header>

      <div className="grid flex-1 gap-[3vw] px-[3vw] py-[3vh] lg:grid-cols-[1.6fr_1fr]">
        <section aria-labelledby="now-serving" aria-live="polite">
          <h2 id="now-serving" className="text-[clamp(1.1rem,1.6vw,1.8rem)] font-bold text-white/70">
            Now serving
          </h2>

          {!state ? null : latest ? (
            <>
              <div
                className={cx(
                  "mt-[2vh] flex items-baseline justify-between gap-6 rounded-2xl border-2 border-signal px-[2.5vw] py-[3vh] transition-colors duration-300",
                  flash?.code === latest.displayCode ? "bg-signal text-ink" : "text-white",
                )}
              >
                <span className={cx("font-board text-[clamp(4rem,11vw,12rem)] font-black leading-none", flash?.code === latest.displayCode ? "text-ink" : "text-signal")}>
                  {latest.displayCode}
                </span>
                <span className="text-right">
                  <span className={cx("block text-[clamp(1rem,1.6vw,1.8rem)]", flash?.code === latest.displayCode ? "text-ink" : "text-white/70")}>please go to</span>
                  <span className="font-board text-[clamp(2rem,4.4vw,5rem)] font-extrabold leading-tight">{latest.counterName}</span>
                </span>
              </div>
              <ul className="mt-[2vh] divide-y divide-white/10">
                {others.map((s) => (
                  <li
                    key={`${s.counterId}-${s.displayCode}`}
                    className={cx("flex items-baseline justify-between gap-6 rounded-lg px-[1.5vw] py-[1.6vh] transition-colors", flash?.code === s.displayCode && "bg-signal text-ink")}
                  >
                    <span className={cx("font-board text-[clamp(2rem,5vw,5.5rem)] font-extrabold leading-none", flash?.code === s.displayCode ? "text-ink" : "text-signal")}>{s.displayCode}</span>
                    <span className="font-board text-[clamp(1.4rem,3vw,3.4rem)] font-bold">
                      <span aria-hidden className="mr-4 text-white/40">→</span>
                      {s.counterName}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-[4vh] font-board text-[clamp(1.6rem,3.2vw,3.6rem)] font-bold text-white/60">Waiting for the first call</p>
          )}
        </section>

        <aside aria-labelledby="up-next" className="flex flex-col gap-[3vh] border-white/10 lg:border-l lg:pl-[3vw]">
          <h2 id="up-next" className="text-[clamp(1.1rem,1.6vw,1.8rem)] font-bold text-white/70">
            Up next
          </h2>
          {state?.upNext.map((q) => (
            <div key={q.serviceId}>
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-[clamp(1.1rem,1.7vw,2rem)] font-bold">{q.serviceName}</h3>
                <span className="text-[clamp(0.95rem,1.2vw,1.4rem)] text-white/70 tabular">
                  {q.waitingCount === 0 ? "No wait" : `${q.waitingCount} waiting${q.estimate ? `, wait ${q.estimate.label}` : ""}`}
                </span>
              </div>
              <ol className="mt-2 flex flex-wrap gap-2">
                {q.codes.length === 0 && <li className="text-white/50">No one waiting</li>}
                {q.codes.map((c, i) => (
                  <li
                    key={c}
                    className={cx(
                      "rounded-lg px-3 py-1.5 font-board text-[clamp(1.2rem,2vw,2.4rem)] font-bold tabular",
                      i === 0 ? "bg-white text-ink" : "bg-white/10 text-white",
                    )}
                  >
                    {c}
                  </li>
                ))}
              </ol>
            </div>
          ))}

          <div className="mt-auto flex items-center gap-5 rounded-2xl bg-white p-4 text-ink">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/public/b/${encodeURIComponent(shortCode)}/qr.svg`} alt="QR code to join the queue" className="size-[clamp(6rem,9vw,10rem)]" />
            <div>
              <p className="font-board text-[clamp(1.1rem,1.6vw,1.9rem)] font-extrabold leading-tight">Scan to join from your phone</p>
              <p className="mt-1 text-[clamp(0.9rem,1.1vw,1.3rem)] text-muted">Wait anywhere. We'll message you when it's your turn.</p>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
