"use client";

import { useEffect, useState } from "react";
import { BellRing, Clock } from "lucide-react";
import { cx } from "./ui";

/**
 * The landing page's one orchestrated moment: a token slip counts down from
 * position 4 to "It's your turn". Reduced motion shows the final state.
 */
const FRAMES = [
  { position: 4, wait: "15–25 min" },
  { position: 3, wait: "10–20 min" },
  { position: 2, wait: "about 10 min" },
  { position: 1, wait: "less than 5 min" },
];

export function HeroTicket() {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setFrame(FRAMES.length);
      return;
    }
    let i = 0;
    const t = setInterval(() => {
      i++;
      setFrame(i);
      if (i >= FRAMES.length) clearInterval(t);
    }, 1400);
    return () => clearInterval(t);
  }, []);

  const called = frame >= FRAMES.length;
  const f = FRAMES[Math.min(frame, FRAMES.length - 1)]!;

  return (
    <div className="mx-auto w-full max-w-sm" role="img" aria-label="A customer's token A27: position counts down until they are called to Cabin 2">
      <div className="ticket">
        <div className={cx("rounded-t-[18px] px-7 pb-6 pt-7 transition-colors duration-500", called ? "bg-signal" : "bg-surface")}>
          <p className="flex items-center gap-2 text-lg font-bold">
            {called && <BellRing className="size-5" aria-hidden />}
            {called ? "It's your turn" : "You're in the queue"}
          </p>
          <p className={cx("text-[15px]", called ? "text-ink" : "text-muted")}>City Clinic, General OPD</p>
          <p className="mt-3 font-board text-8xl font-black leading-none">A27</p>
          <p className={cx("mt-3 font-board text-2xl font-extrabold", !called && "invisible")}>Go to Cabin 2 now</p>
        </div>
        <div className="ticket-tear px-7 pb-7 pt-5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-sm text-muted">Your position</p>
              <p key={called ? "done" : f.position} className="animate-number-in font-board text-5xl font-black leading-none">
                {called ? "Now" : f.position}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm text-muted">Estimated wait</p>
              <p className="flex items-center gap-1.5 text-lg font-bold">
                <Clock className="size-4 text-muted" aria-hidden />
                {called ? "0 min" : f.wait}
              </p>
            </div>
          </div>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-line-2">
            <div className="h-full rounded-full bg-go transition-[width] duration-700" style={{ width: `${called ? 100 : 20 + (frame / FRAMES.length) * 70}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
