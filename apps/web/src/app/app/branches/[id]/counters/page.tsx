"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useBranch } from "@/components/BranchContext";
import { Button, Field, FormError, Input, Select, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import type { Counter, CounterStatus } from "@/lib/types";

const STATUS_LABEL: Record<CounterStatus, string> = { OPEN: "Open", PAUSED: "Paused", CLOSED: "Closed" };

export default function CountersPage() {
  const { branch, reload } = useBranch();
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-2xl text-[15px] text-muted">
        A counter is where people are called to: a desk, a doctor's cabin, a chair or a table. Choose which queues each counter serves.
      </p>
      {branch.services.length === 0 && <p className="font-bold text-stop">Add a queue first, then counters can serve it.</p>}
      <ul className="flex flex-col gap-3">
        {branch.counters.map((c) => (
          <li key={c.id}>
            <CounterRow counter={c} onChange={reload} />
          </li>
        ))}
      </ul>
      {adding ? (
        <CounterRow
          counter={{ id: "", name: "", capacity: 1, status: "OPEN", serviceIds: branch.services.map((s) => s.id), assignedUserId: null, sortOrder: branch.counters.length }}
          onChange={async () => {
            setAdding(false);
            await reload();
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <Button variant="outline" className="self-start" onClick={() => setAdding(true)} disabled={branch.services.length === 0}>
          <Plus className="size-4" aria-hidden />
          Add counter
        </Button>
      )}
    </div>
  );
}

function CounterRow({ counter, onChange, onCancel }: { counter: Counter; onChange: () => Promise<void>; onCancel?: () => void }) {
  const { branch } = useBranch();
  const isNew = !counter.id;
  const [c, setC] = useState(counter);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [saved, setSaved] = useState(false);
  const editable = (x: Counter) => JSON.stringify([x.name, x.capacity, x.status, [...x.serviceIds].sort()]);
  const dirty = isNew || editable(c) !== editable(counter);
  const id = counter.id || "new";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    setError(null);
    setSaved(false);
    const body = { name: c.name, capacity: c.capacity, status: c.status, serviceIds: c.serviceIds, sortOrder: c.sortOrder };
    try {
      if (isNew) await api(`/branches/${branch.id}/counters`, { method: "POST", body });
      else await api(`/counters/${counter.id}`, { method: "PATCH", body });
      await onChange();
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.code === "VALIDATION_ERROR" ? "Give the counter a name." : err.message) : "Couldn't save.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!confirm(`Remove ${counter.name}?`)) return;
    setBusy("delete");
    try {
      await api(`/counters/${counter.id}`, { method: "DELETE" });
      await onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't remove the counter.");
      setBusy(null);
    }
  }

  return (
    <form onSubmit={save} className={cx("flex flex-col gap-4 rounded-[var(--radius-card)] border bg-surface p-5", isNew ? "border-ink" : "border-line")}>
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-[1fr_140px_160px]">
        <Field label="Name" htmlFor={`${id}-name`}>
          <Input id={`${id}-name`} value={c.name} placeholder="Counter 1" onChange={(e) => setC({ ...c, name: e.target.value })} />
        </Field>
        <Field label="Seats" htmlFor={`${id}-cap`} hint="Table size; 1 for desks">
          <Input id={`${id}-cap`} type="number" min={1} max={50} value={c.capacity} onChange={(e) => setC({ ...c, capacity: Number(e.target.value) })} />
        </Field>
        <Field label="Status" htmlFor={`${id}-status`}>
          <Select id={`${id}-status`} value={c.status} onChange={(e) => setC({ ...c, status: e.target.value as CounterStatus })}>
            {(Object.keys(STATUS_LABEL) as CounterStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <fieldset>
        <legend className="text-[15px] font-bold">Serves these queues</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {branch.services.map((s) => {
            const on = c.serviceIds.includes(s.id);
            return (
              <label key={s.id} className={cx("flex h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-ctl)] border px-3 text-[15px]", on ? "border-ink bg-ink text-white" : "border-line")}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={() => setC({ ...c, serviceIds: on ? c.serviceIds.filter((x) => x !== s.id) : [...c.serviceIds, s.id] })}
                />
                <span className="font-board font-bold">{s.prefix}</span>
                {s.name}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="ink" size="sm" loading={busy === "save"} disabled={!dirty}>
          {isNew ? "Create counter" : "Save"}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {saved && !dirty && (
          <span role="status" className="text-sm font-bold text-go">
            Saved
          </span>
        )}
        {!isNew && (
          <Button type="button" variant="stop" size="sm" className="ml-auto" loading={busy === "delete"} onClick={() => void remove()}>
            <Trash2 className="size-4" aria-hidden />
            Remove
          </Button>
        )}
      </div>
    </form>
  );
}
