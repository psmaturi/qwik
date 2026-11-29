"use client";

/**
 * Live state over Socket.io. Every subscription returns the full current state
 * in its ack, and the server pushes full snapshots with a version number — so
 * a reconnect re-syncs from the database, and an out-of-order (older) event is
 * simply ignored.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { getAccessToken, refreshSession } from "./api";

let socket: Socket | null = null;

function getSocket(): Socket {
  if (!socket) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4100";
    socket = io(url, { transports: ["websocket", "polling"], reconnectionDelayMax: 5000 });
  }
  return socket;
}

export type Subscription =
  | { kind: "staff"; branchId: string }
  | { kind: "display"; shortCode: string }
  | { kind: "token"; slug: string };

interface Versioned {
  version: number;
}

export interface LiveOptions<T> {
  /** Server event carrying a new full state. */
  event: string;
  /** Extra events (e.g. "display:called") */
  on?: Record<string, (data: any) => void>;
  /** Called with the new state when a "refresh" style event arrives. */
  refreshEvent?: string;
  onState?: (state: T) => void;
}

export function useLive<T extends Versioned>(sub: Subscription | null, opts: LiveOptions<T>) {
  const [state, setState] = useState<T | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const version = useRef(-1);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const key = sub ? JSON.stringify(sub) : null;

  const accept = useCallback((next: T) => {
    if (next.version < version.current) return; // stale, ignore
    version.current = next.version;
    setState(next);
    setUpdatedAt(new Date());
    optsRef.current.onState?.(next);
  }, []);

  const subscribe = useCallback(async () => {
    if (!key) return;
    const s = getSocket();
    const payload: Record<string, unknown> = JSON.parse(key);
    if (payload.kind === "staff") {
      payload.accessToken = getAccessToken() ?? (await refreshSession())?.accessToken;
    }
    s.emit("subscribe", payload, async (res: { ok: boolean; state?: T; error?: string }) => {
      if (res.ok && res.state) {
        version.current = -1; // full state from the DB always wins on (re)subscribe
        accept(res.state);
        setError(null);
      } else if (!res.ok) {
        if (res.error === "Unauthorized" && payload.kind === "staff") {
          const fresh = await refreshSession();
          if (fresh) return subscribe();
        }
        setError(res.error ?? "Couldn't connect");
      }
    });
  }, [key, accept]);

  useEffect(() => {
    if (!key) return;
    const s = getSocket();
    const onConnect = () => {
      setConnected(true);
      void subscribe();
    };
    const onDisconnect = () => setConnected(false);
    const onEvent = (data: T) => accept(data);
    const onRefresh = () => void subscribe();
    const extra = Object.entries(optsRef.current.on ?? {});

    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    s.on(optsRef.current.event, onEvent);
    if (optsRef.current.refreshEvent) s.on(optsRef.current.refreshEvent, onRefresh);
    for (const [ev, fn] of extra) s.on(ev, fn);
    if (s.connected) onConnect();

    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      s.off(optsRef.current.event, onEvent);
      if (optsRef.current.refreshEvent) s.off(optsRef.current.refreshEvent, onRefresh);
      for (const [ev, fn] of extra) s.off(ev, fn);
    };
  }, [key, subscribe, accept]);

  return { state, setState, connected, error, updatedAt, resync: subscribe };
}
