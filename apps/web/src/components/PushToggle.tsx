"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, Share } from "lucide-react";
import { Button } from "./ui";
import { disablePush, enablePush, getPushState, type PushState } from "@/lib/push";

/**
 * "Notify me on this phone": a browser notification when it's almost your turn
 * and when you're called, even with the page in the background.
 */
export function PushToggle({ slug }: { slug: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPushState(slug).then(setState);
  }, [slug]);

  if (!state || state === "unsupported" || state === "disabled-on-server") return null;

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      setState(state === "on" ? await disablePush(slug) : await enablePush(slug));
    } catch {
      setError("Couldn't turn on notifications. Keep this page open instead; it updates by itself.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Notifications" className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
      {state === "on" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-[15px] font-bold text-go-dark">
            <Bell className="size-5" aria-hidden />
            We'll notify this phone when it's your turn
          </p>
          <Button variant="ghost" size="sm" loading={busy} onClick={() => void toggle()}>
            Turn off
          </Button>
        </div>
      ) : state === "ios-needs-install" ? (
        <div className="text-[15px]">
          <p className="flex items-center gap-2 font-bold">
            <Bell className="size-5" aria-hidden />
            Want a notification when it's your turn?
          </p>
          <p className="mt-1 text-muted">
            On iPhone, tap <Share className="inline size-4 align-text-bottom" aria-label="Share" /> then <span className="font-bold text-ink">Add to Home Screen</span>, and open this page from there.
          </p>
        </div>
      ) : state === "denied" ? (
        <p className="flex items-center gap-2 text-[15px] text-muted">
          <BellOff className="size-5" aria-hidden />
          Notifications are blocked for this site. Allow them in your browser settings, or keep this page open.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[15px]">
            <span className="block font-bold">Get a notification when it's your turn</span>
            <span className="text-muted">Works even if you close this page.</span>
          </p>
          <Button variant="ink" loading={busy} onClick={() => void toggle()}>
            <Bell className="size-4" aria-hidden />
            Notify me
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-sm font-bold text-stop">{error}</p>}
    </section>
  );
}
