"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpToLine, Bell, LogOut, MonitorPlay, Pause, Play, Plus, RotateCcw, Settings, Star, UserX, X } from "lucide-react";
import { Button, Empty, Field, FormError, Input, LiveIndicator, Logo, Select, StatusBadge, cx, minutesSince } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { RequireAuth, useAuth } from "@/lib/auth";
import { useLive } from "@/lib/live";
import type { Branch, StaffSnapshot, StaffToken } from "@/lib/types";

export default function StaffPage() {
  return (
    <RequireAuth roles={["OWNER", "MANAGER", "STAFF"]}>
      <StaffConsole />
    </RequireAuth>
  );
}

const channelLabel = { WHATSAPP: "WhatsApp", WEB: "Web", STAFF: "Desk" } as const;

function useNow(intervalMs = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function StaffConsole() {
  const { user, logout } = useAuth();
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [counterId, setCounterId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showWalkIn, setShowWalkIn] = useState(false);
  const now = useNow();

  useEffect(() => {
    api<{ branches: Branch[] }>("/branches").then(({ branches: list }) => {
      setBranches(list);
      const saved = localStorage.getItem("tf:staff:branch");
      const pick = list.find((b) => b.id === saved) ?? list.find((b) => b.id === user?.branchId) ?? list[0];
      setBranchId(pick?.id ?? null);
    });
  }, [user?.branchId]);

  const { state, connected, updatedAt } = useLive<StaffSnapshot>(branchId ? { kind: "staff", branchId } : null, { event: "queue:updated" });

  useEffect(() => {
    if (!state) return;
    const saved = localStorage.getItem(`tf:staff:counter:${state.branch.id}`);
    setCounterId((cur) => {
      if (cur && state.counters.some((c) => c.id === cur)) return cur;
      return state.counters.find((c) => c.id === saved)?.id ?? state.counters[0]?.id ?? null;
    });
  }, [state]);

  const counter = state?.counters.find((c) => c.id === counterId) ?? null;
  const current = counter?.current ?? null;
  const myServices = useMemo(() => state?.services.filter((s) => counter?.serviceIds.includes(s.id)) ?? [], [state, counter]);
  const nextUp = useMemo(() => {
    const all = myServices.flatMap((s) => s.tokens.slice(0, 1));
    return all.sort((a, b) => Number(b.priority > 0) - Number(a.priority > 0) || a.joinedAt.localeCompare(b.joinedAt))[0] ?? null;
  }, [myServices]);

  const run = useCallback(async (key: string, fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (okMsg) setNotice(okMsg);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }, []);

  const callNext = useCallback(() => {
    if (!counterId) return;
    void run("call", async () => {
      const r = await api<{ token: StaffToken | null; message?: string }>(`/counters/${counterId}/call-next`, { method: "POST" });
      if (!r.token) setNotice("Nobody is waiting for this counter.");
    });
  }, [counterId, run]);

  const tokenAction = (t: { id: string }, action: string, okMsg?: string) => run(`${action}:${t.id}`, () => api(`/tokens/${t.id}/${action}`, { method: "POST" }), okMsg);

  // Keyboard: N = call next, S = start, D = done, R = recall (when not typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "n" && !current && counter?.status === "OPEN") callNext();
      if (k === "s" && current?.status === "CALLED") void tokenAction(current, "start");
      if (k === "d" && current?.status === "SERVING") void tokenAction(current, "complete");
      if (k === "r" && current?.status === "CALLED") void tokenAction(current, "recall");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const setCounterStatus = (status: "OPEN" | "PAUSED" | "CLOSED") =>
    counter && run(`counter:${status}`, () => api(`/counters/${counter.id}`, { method: "PATCH", body: { status } }));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line bg-surface px-5 py-3">
        <Link href="/staff" aria-label="Staff dashboard home">
          <Logo />
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          {branches && branches.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted">Branch</span>
              <Select
                className="h-10 w-auto"
                value={branchId ?? ""}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  setCounterId(null);
                  localStorage.setItem("tf:staff:branch", e.target.value);
                }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {state && (
            <label className="flex items-center gap-2 text-sm">
              <span className="whitespace-nowrap text-muted">My counter</span>
              <Select
                className="h-10 w-auto font-bold"
                value={counterId ?? ""}
                onChange={(e) => {
                  setCounterId(e.target.value);
                  localStorage.setItem(`tf:staff:counter:${state.branch.id}`, e.target.value);
                }}
              >
                {state.counters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <LiveIndicator connected={connected} updatedAt={updatedAt} />
          {state && (
            <a href={`/display/${state.branch.shortCode}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-ctl)] px-3 text-sm font-bold hover:bg-line-2">
              <MonitorPlay className="size-4" aria-hidden />
              TV screen
            </a>
          )}
          {user?.role !== "STAFF" && (
            <Link href="/app" className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-ctl)] px-3 text-sm font-bold hover:bg-line-2">
              <Settings className="size-4" aria-hidden />
              Admin
            </Link>
          )}
          <Button variant="ghost" size="sm" onClick={() => void logout()}>
            <LogOut className="size-4" aria-hidden />
            Sign out
          </Button>
        </div>
      </header>

      {!state ? (
        <div className="grid flex-1 place-items-center text-muted">{branches?.length === 0 ? <NoBranch /> : "Loading queue…"}</div>
      ) : (
        <div className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-0 lg:grid-cols-[minmax(340px,420px)_minmax(0,1fr)]">
          {/* ---- My counter ---- */}
          <section aria-labelledby="my-counter" className="flex flex-col gap-5 border-line bg-surface p-5 lg:border-r">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 id="my-counter" className="font-board text-2xl font-extrabold">
                {counter?.name ?? "No counter"}
              </h1>
              {counter && (
                <div className="flex gap-1" role="group" aria-label="Counter status">
                  {(["OPEN", "PAUSED", "CLOSED"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setCounterStatus(s)}
                      aria-pressed={counter.status === s}
                      className={cx(
                        "h-9 cursor-pointer rounded-lg px-3 text-sm font-bold",
                        counter.status === s ? (s === "OPEN" ? "bg-go text-white" : s === "PAUSED" ? "bg-signal text-ink" : "bg-ink text-white") : "text-muted hover:bg-line-2",
                      )}
                    >
                      {s === "OPEN" ? "Open" : s === "PAUSED" ? "Paused" : "Closed"}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <FormError message={error} />
            {notice && (
              <p role="status" className="rounded-[var(--radius-ctl)] bg-info-soft px-4 py-3 text-[15px] font-bold text-info">
                {notice}
              </p>
            )}

            {current ? (
              <CurrentToken token={current} now={now} busy={busy} onAction={(a) => void tokenAction(current, a)} />
            ) : (
              <div className="flex flex-col gap-3">
                <Button variant="go" size="xl" className="w-full" loading={busy === "call"} disabled={counter?.status !== "OPEN"} onClick={callNext}>
                  <Bell className="size-6" aria-hidden />
                  Call next
                </Button>
                <p className="text-[15px] text-muted">
                  {counter?.status !== "OPEN"
                    ? "Open the counter to start calling."
                    : nextUp
                      ? `Next up: ${nextUp.displayCode}${nextUp.name ? `, ${nextUp.name}` : ""}.`
                      : "No one is waiting for this counter."}
                  {counter?.status === "OPEN" && <span className="hidden lg:inline"> Press <kbd className="rounded border border-line bg-line-2 px-1.5 font-sans text-xs font-bold">N</kbd> to call.</span>}
                </p>
              </div>
            )}

            <div>
              <h2 className="text-sm font-bold text-muted">Other counters</h2>
              <ul className="mt-2 divide-y divide-line-2">
                {state.counters
                  .filter((c) => c.id !== counterId)
                  .map((c) => (
                    <li key={c.id} className="flex items-center justify-between py-2 text-[15px]">
                      <span>{c.name}</span>
                      <span className={cx("font-bold", c.status !== "OPEN" && "text-muted")}>
                        {c.current ? <span className="font-board">{c.current.displayCode}</span> : c.status === "OPEN" ? "Free" : c.status === "PAUSED" ? "Paused" : "Closed"}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          </section>

          {/* ---- Queue ---- */}
          <section aria-labelledby="queue-title" className="flex flex-col gap-6 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="queue-title" className="font-board text-2xl font-extrabold">
                Queue
              </h2>
              <Button variant="outline" onClick={() => setShowWalkIn((v) => !v)} aria-expanded={showWalkIn}>
                {showWalkIn ? <X className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
                {showWalkIn ? "Close" : "Add walk-in"}
              </Button>
            </div>

            {showWalkIn && <WalkInForm snapshot={state} defaultServiceId={myServices[0]?.id} onDone={(code) => { setShowWalkIn(false); setNotice(`Added ${code} to the queue.`); }} />}

            {state.services.map((svc) => (
              <div key={svc.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
                  <h3 className="text-lg font-bold">
                    {svc.name}
                    {!counter?.serviceIds.includes(svc.id) && <span className="ml-2 text-sm font-normal text-muted">(not served at your counter)</span>}
                  </h3>
                  <p className="text-sm text-muted tabular">
                    {svc.waitingCount} waiting{svc.newJoinerEstimate ? `, new joiners wait ${svc.newJoinerEstimate.label}` : ""}
                  </p>
                </div>
                {svc.tokens.length === 0 ? (
                  <p className="py-4 text-[15px] text-muted">No one waiting.</p>
                ) : (
                  <div className="relative overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-[15px]">
                      <thead className="text-sm text-muted">
                        <tr>
                          <th scope="col" className="py-2 pr-3 font-normal">#</th>
                          <th scope="col" className="py-2 pr-3 font-normal">Token</th>
                          <th scope="col" className="py-2 pr-3 font-normal">Name</th>
                          <th scope="col" className="py-2 pr-3 font-normal">Details</th>
                          <th scope="col" className="py-2 pr-3 font-normal">Waiting</th>
                          <th scope="col" className="py-2 pr-3 font-normal">Via</th>
                          <th scope="col" className="py-2 font-normal">
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-2">
                        {svc.tokens.map((t) => (
                          <tr key={t.id} className="align-middle">
                            <td className="py-2.5 pr-3 tabular text-muted">{t.position}</td>
                            <td className="py-2.5 pr-3">
                              <span className="font-board text-lg font-extrabold">{t.displayCode}</span>
                              {t.priority > 0 && (
                                <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-signal-soft px-2 py-0.5 text-xs font-bold text-signal-ink">
                                  <Star className="size-3" aria-hidden />
                                  Priority
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              {t.name ?? <span className="text-muted">—</span>}
                              {t.phoneMasked && <span className="block text-xs text-muted">{t.phoneMasked}</span>}
                            </td>
                            <td className="max-w-56 py-2.5 pr-3 text-sm text-muted">{fieldSummary(t)}</td>
                            <td className="py-2.5 pr-3 tabular">{minutesSince(t.joinedAt, now)} min</td>
                            <td className="py-2.5 pr-3 text-sm">{channelLabel[t.channel]}</td>
                            <td className="py-2.5">
                              <div className="flex justify-end gap-1">
                                {counter && counter.serviceIds.includes(svc.id) && !current && counter.status === "OPEN" && (
                                  <Button size="sm" variant="outline" loading={busy === `pick:${t.id}`} onClick={() => run(`pick:${t.id}`, () => api(`/counters/${counter.id}/call/${t.id}`, { method: "POST" }))}>
                                    Call
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={t.priority > 0 ? `Remove priority from ${t.displayCode}` : `Give ${t.displayCode} priority`}
                                  title={t.priority > 0 ? "Remove priority" : "Give priority (senior citizen, emergency)"}
                                  onClick={() => run(`prio:${t.id}`, () => api(`/tokens/${t.id}/priority`, { method: "PATCH", body: { priority: t.priority > 0 ? 0 : 1 } }))}
                                >
                                  <ArrowUpToLine className="size-4" aria-hidden />
                                </Button>
                                <Button size="sm" variant="ghost" aria-label={`Remove ${t.displayCode} from the queue`} title="Remove from queue" onClick={() => void tokenAction(t, "cancel", `${t.displayCode} removed.`)}>
                                  <X className="size-4" aria-hidden />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}

            {state.parked.length > 0 && (
              <div>
                <h3 className="border-b border-line pb-2 text-lg font-bold">On hold and missed</h3>
                <ul className="divide-y divide-line-2">
                  {state.parked.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <span className="flex items-center gap-3">
                        <span className="font-board text-lg font-extrabold">{t.displayCode}</span>
                        <StatusBadge status={t.status} />
                        <span>{t.name}</span>
                      </span>
                      <span className="flex gap-2">
                        {t.status === "SKIPPED" && (
                          <Button size="sm" variant="outline" onClick={() => void tokenAction(t, "restore", `${t.displayCode} is back in the queue.`)}>
                            <RotateCcw className="size-4" aria-hidden />
                            Back to queue
                          </Button>
                        )}
                        {t.status === "NO_SHOW" && t.rejoinCount < 1 && (
                          <Button size="sm" variant="outline" onClick={() => void tokenAction(t, "rejoin", `${t.displayCode} rejoined at the back.`)}>
                            <RotateCcw className="size-4" aria-hidden />
                            Rejoin at back
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {state.recent.length > 0 && (
              <details className="text-[15px]">
                <summary className="cursor-pointer font-bold text-muted">Recently finished ({state.recent.length})</summary>
                <ul className="mt-2 divide-y divide-line-2">
                  {state.recent.map((t) => (
                    <li key={t.id} className="flex items-center gap-3 py-2">
                      <span className="font-board font-extrabold">{t.displayCode}</span>
                      <StatusBadge status={t.status} />
                      <span className="text-muted">{t.name}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function fieldSummary(t: StaffToken): string {
  const entries = Object.entries(t.fields ?? {}).filter(([k, v]) => k !== "name" && v !== "" && v !== null && v !== undefined);
  const parts = entries.map(([k, v]) => (k === "partySize" ? `Party of ${v}` : String(v)));
  return parts.join(", ") || "";
}

function CurrentToken({ token, now, busy, onAction }: { token: StaffToken; now: number; busy: string | null; onAction: (a: string) => void }) {
  const since = token.status === "SERVING" ? token.servedAt : token.calledAt;
  const is = (a: string) => busy === `${a}:${token.id}`;
  return (
    <div className={cx("rounded-[var(--radius-card)] border-2 p-5", token.status === "CALLED" ? "border-signal bg-signal-soft" : "border-go bg-go-soft")}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <StatusBadge status={token.status} />
          <p className="mt-2 font-board text-6xl font-black leading-none">{token.displayCode}</p>
        </div>
        <p className="text-right text-sm text-muted tabular">
          {token.status === "SERVING" ? "Serving for" : "Called"}
          <span className="block text-xl font-bold text-ink">{minutesSince(since, now)} min</span>
        </p>
      </div>
      <p className="mt-3 text-lg font-bold">{token.name ?? "Walk-in"}</p>
      {fieldSummary(token) && <p className="text-[15px] text-muted">{fieldSummary(token)}</p>}
      {token.priority > 0 && <p className="mt-1 text-sm font-bold text-signal-ink">Priority token</p>}

      <div className="mt-5 flex flex-col gap-2">
        {token.status === "CALLED" ? (
          <>
            <Button variant="go" size="lg" loading={is("start")} onClick={() => onAction("start")}>
              <Play className="size-5" aria-hidden />
              Start serving
            </Button>
            <div className="grid grid-cols-3 gap-2">
              <Button variant="outline" className="px-2" loading={is("recall")} onClick={() => onAction("recall")}>
                <Bell className="size-4" aria-hidden />
                Recall
              </Button>
              <Button variant="outline" className="px-2" loading={is("skip")} onClick={() => onAction("skip")} title="Put on hold, keeps their place">
                <Pause className="size-4" aria-hidden />
                Hold
              </Button>
              <Button variant="stop" className="whitespace-nowrap px-2" loading={is("no-show")} onClick={() => onAction("no-show")}>
                <UserX className="size-4" aria-hidden />
                No-show
              </Button>
            </div>
          </>
        ) : (
          <Button variant="go" size="lg" loading={is("complete")} onClick={() => onAction("complete")}>
            Done
          </Button>
        )}
      </div>
    </div>
  );
}

function WalkInForm({ snapshot, defaultServiceId, onDone }: { snapshot: StaffSnapshot; defaultServiceId?: string; onDone: (code: string) => void }) {
  const [serviceId, setServiceId] = useState(defaultServiceId ?? snapshot.services[0]?.id ?? "");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [priority, setPriority] = useState(false);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const service = snapshot.services.find((s) => s.id === serviceId);
  const fields = (service?.fieldsSchema ?? []).filter((f) => f.key !== "name" && f.type !== "phone");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const f: Record<string, unknown> = {};
      for (const d of fields) if (extra[d.key]) f[d.key] = d.type === "number" ? Number(extra[d.key]) : extra[d.key];
      const r = await api<{ token: { displayCode: string } }>(`/services/${serviceId}/tokens`, {
        method: "POST",
        body: { name: name || null, phone: phone || null, priority: priority ? 1 : 0, fields: { ...(name ? { name } : { name: "Walk-in" }), ...f } },
      });
      onDone(r.token.displayCode);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't add the walk-in.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 rounded-[var(--radius-card)] border border-line bg-surface p-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <FormError message={error} />
      </div>
      <Field label="Service" htmlFor="wi-service">
        <Select id="wi-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {snapshot.services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Name" htmlFor="wi-name" optional>
        <Input id="wi-name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Mobile number" htmlFor="wi-phone" optional>
        <Input id="wi-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      {fields.map((d) => (
        <Field key={d.key} label={d.label} htmlFor={`wi-${d.key}`} optional={!d.required}>
          {d.type === "select" ? (
            <Select id={`wi-${d.key}`} value={extra[d.key] ?? ""} onChange={(e) => setExtra({ ...extra, [d.key]: e.target.value })}>
              <option value="">Choose…</option>
              {d.options?.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </Select>
          ) : (
            <Input id={`wi-${d.key}`} type={d.type === "number" ? "number" : "text"} min={d.min} max={d.max} value={extra[d.key] ?? ""} onChange={(e) => setExtra({ ...extra, [d.key]: e.target.value })} />
          )}
        </Field>
      ))}
      <label className="flex items-center gap-2 self-end pb-2.5 text-[15px] font-bold">
        <input type="checkbox" checked={priority} onChange={(e) => setPriority(e.target.checked)} className="size-5 accent-ink" />
        Priority (senior citizen, emergency)
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" variant="ink" loading={busy}>
          Add to queue
        </Button>
      </div>
    </form>
  );
}

function NoBranch() {
  return (
    <Empty title="No branch set up yet">
      <Link className="font-bold text-info underline" href="/onboarding">
        Set up your first branch
      </Link>
    </Empty>
  );
}
