"use client";

import { useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { useBranch } from "@/components/BranchContext";
import { Button, Field, FormError, Input, Select, Toggle, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import type { FieldDef, Service, Strategy } from "@/lib/types";

const STRATEGY: Record<Strategy, { label: string; help: string }> = {
  FIFO: { label: "First come, first served", help: "Everyone is called in the order they joined." },
  PRIORITY: { label: "Priority first, with fairness", help: "Priority tokens (seniors, emergencies) go first, but normal tokens are never skipped for long." },
  CAPACITY_MATCH: { label: "Match group to table size", help: "For restaurants: a free table calls the earliest group that fits it." },
};

const blank: Omit<Service, "id"> = {
  name: "",
  description: null,
  prefix: "",
  avgServiceSec: 300,
  maxQueue: null,
  fieldsSchema: [{ key: "name", label: "Your name", type: "text", required: true }],
  strategy: "FIFO",
  priorityBurst: 2,
  maxPassOver: 3,
  isActive: true,
  sortOrder: 0,
};

export default function ServicesPage() {
  const { branch, reload } = useBranch();
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-2xl text-[15px] text-muted">
        A queue is one line of people, like “General OPD” or “Cash deposit”. Each queue has its own token letter and its own questions for customers.
      </p>
      <ul className="flex flex-col gap-3">
        {branch.services.map((s) => (
          <li key={s.id} className="rounded-[var(--radius-card)] border border-line bg-surface">
            <button
              type="button"
              onClick={() => setOpen(open === s.id ? null : s.id)}
              aria-expanded={open === s.id}
              className="flex w-full cursor-pointer items-center gap-4 px-5 py-4 text-left"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-ink font-board text-lg font-extrabold text-signal">{s.prefix}</span>
              <span className="flex-1">
                <span className="block font-bold">
                  {s.name}
                  {!s.isActive && <span className="ml-2 rounded-full bg-line-2 px-2 py-0.5 text-xs text-muted">Paused</span>}
                </span>
                <span className="block text-sm text-muted">
                  {STRATEGY[s.strategy].label}, about {Math.round(s.avgServiceSec / 60)} min per person, {s.fieldsSchema.length} question{s.fieldsSchema.length === 1 ? "" : "s"}
                </span>
              </span>
              <ChevronDown className={cx("size-5 text-muted transition-transform", open === s.id && "rotate-180")} aria-hidden />
            </button>
            {open === s.id && (
              <div className="border-t border-line px-5 py-5">
                <ServiceForm
                  initial={s}
                  onSaved={async () => {
                    await reload();
                  }}
                  onDeleted={async () => {
                    setOpen(null);
                    await reload();
                  }}
                  branchId={branch.id}
                />
              </div>
            )}
          </li>
        ))}
      </ul>

      {open === "new" ? (
        <div className="rounded-[var(--radius-card)] border border-ink bg-surface px-5 py-5">
          <h2 className="mb-4 text-lg font-bold">New queue</h2>
          <ServiceForm
            initial={{ ...blank, sortOrder: branch.services.length }}
            branchId={branch.id}
            onSaved={async () => {
              setOpen(null);
              await reload();
            }}
            onCancel={() => setOpen(null)}
          />
        </div>
      ) : (
        <Button variant="outline" className="self-start" onClick={() => setOpen("new")}>
          <Plus className="size-4" aria-hidden />
          Add queue
        </Button>
      )}
    </div>
  );
}

function keyFromLabel(label: string, taken: string[]) {
  const words = label.replace(/[^a-zA-Z0-9 ]/g, "").trim().split(/\s+/).filter(Boolean);
  let key = words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase())).join("") || "field";
  if (!/^[a-zA-Z]/.test(key)) key = `f${key}`;
  let k = key.slice(0, 36);
  let n = 2;
  while (taken.includes(k)) k = `${key.slice(0, 34)}${n++}`;
  return k;
}

function ServiceForm({
  initial,
  branchId,
  onSaved,
  onDeleted,
  onCancel,
}: {
  initial: Omit<Service, "id"> & { id?: string };
  branchId: string;
  onSaved: () => Promise<void>;
  onDeleted?: () => Promise<void>;
  onCancel?: () => void;
}) {
  const [s, setS] = useState({ ...initial, avgMin: String(Math.round(initial.avgServiceSec / 60)), maxQueueStr: initial.maxQueue ? String(initial.maxQueue) : "" });
  const [fields, setFields] = useState<FieldDef[]>(initial.fieldsSchema);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    setError(null);
    setErrors({});
    setSaved(false);
    const body = {
      name: s.name,
      description: s.description || null,
      prefix: s.prefix,
      avgServiceSec: Math.max(1, Number(s.avgMin)) * 60,
      maxQueue: s.maxQueueStr ? Number(s.maxQueueStr) : null,
      strategy: s.strategy,
      priorityBurst: s.priorityBurst,
      maxPassOver: s.maxPassOver,
      isActive: s.isActive,
      sortOrder: s.sortOrder,
      fieldsSchema: fields.map((f) => ({
        ...f,
        options: f.type === "select" ? (f.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined,
        min: f.type === "number" ? f.min : undefined,
        max: f.type === "number" ? f.max : undefined,
      })),
    };
    try {
      if (initial.id) await api(`/services/${initial.id}`, { method: "PATCH", body });
      else await api(`/branches/${branchId}/services`, { method: "POST", body });
      await onSaved();
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.code === "VALIDATION_ERROR" ? "Check the highlighted fields." : err.message);
      } else setError("Couldn't save.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!initial.id || !confirm(`Remove the queue “${initial.name}”? Queues with history are paused instead of deleted.`)) return;
    setBusy("delete");
    try {
      await api(`/services/${initial.id}`, { method: "DELETE" });
      await onDeleted?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't remove the queue.");
      setBusy(null);
    }
  }

  const idp = initial.id ?? "new";
  const updateField = (i: number, patch: Partial<FieldDef>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <FormError message={error} />
      <div className="grid gap-5 sm:grid-cols-[1fr_140px_180px]">
        <Field label="Queue name" htmlFor={`${idp}-name`} error={errors.name}>
          <Input id={`${idp}-name`} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} invalid={!!errors.name} placeholder="General OPD" />
        </Field>
        <Field label="Token letter" htmlFor={`${idp}-prefix`} error={errors.prefix} hint="A gives A1, A2…">
          <Input id={`${idp}-prefix`} value={s.prefix} maxLength={3} onChange={(e) => setS({ ...s, prefix: e.target.value.toUpperCase() })} invalid={!!errors.prefix} />
        </Field>
        <Field label="Minutes per person" htmlFor={`${idp}-avg`} hint="Starting guess. Real times take over.">
          <Input id={`${idp}-avg`} type="number" min={1} max={240} value={s.avgMin} onChange={(e) => setS({ ...s, avgMin: e.target.value })} />
        </Field>
      </div>

      <fieldset>
        <legend className="font-bold">Who gets called next</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {(Object.keys(STRATEGY) as Strategy[]).map((k) => (
            <label key={k} className={cx("flex cursor-pointer gap-3 rounded-[var(--radius-ctl)] border px-3 py-3", s.strategy === k ? "border-ink ring-1 ring-ink" : "border-line")}>
              <input type="radio" name={`${idp}-strategy`} checked={s.strategy === k} onChange={() => setS({ ...s, strategy: k })} className="mt-1 size-4 accent-ink" />
              <span>
                <span className="block font-bold">{STRATEGY[k].label}</span>
                <span className="block text-sm text-muted">{STRATEGY[k].help}</span>
              </span>
            </label>
          ))}
        </div>
        {s.strategy === "PRIORITY" && (
          <div className="mt-3 max-w-xs">
            <Field label="Normal token after every" htmlFor={`${idp}-burst`} hint="priority tokens in a row">
              <Input id={`${idp}-burst`} type="number" min={1} max={10} value={s.priorityBurst} onChange={(e) => setS({ ...s, priorityBurst: Number(e.target.value) })} />
            </Field>
          </div>
        )}
        {s.strategy === "CAPACITY_MATCH" && (
          <div className="mt-3 max-w-xs">
            <Field label="Give priority after being passed over" htmlFor={`${idp}-pass`} hint="times (stops big groups waiting forever)">
              <Input id={`${idp}-pass`} type="number" min={1} max={20} value={s.maxPassOver} onChange={(e) => setS({ ...s, maxPassOver: Number(e.target.value) })} />
            </Field>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className="font-bold">Questions customers answer when joining</legend>
        <p className="text-sm text-muted">Asked one by one on WhatsApp, and as a form on the web. Add “Party size” as a number for table matching.</p>
        <div className="mt-3 flex flex-col gap-2">
          {fields.map((f, i) => (
            <div key={i} className="grid items-end gap-2 rounded-[var(--radius-ctl)] border border-line-2 bg-paper p-3 sm:grid-cols-[1.4fr_130px_1.2fr_auto_auto]">
              <Field label="Question" htmlFor={`${idp}-q${i}`}>
                <Input
                  id={`${idp}-q${i}`}
                  value={f.label}
                  onChange={(e) => {
                    const label = e.target.value;
                    const isNew = !initial.fieldsSchema.some((x) => x.key === f.key);
                    updateField(i, isNew && f.key !== "name" && f.key !== "partySize" ? { label, key: keyFromLabel(label, fields.filter((_, j) => j !== i).map((x) => x.key)) } : { label });
                  }}
                />
              </Field>
              <Field label="Answer type" htmlFor={`${idp}-t${i}`}>
                <Select id={`${idp}-t${i}`} value={f.type} onChange={(e) => updateField(i, { type: e.target.value as FieldDef["type"] })}>
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="select">Choice</option>
                  <option value="phone">Phone</option>
                </Select>
              </Field>
              {f.type === "select" ? (
                <Field label="Choices (comma separated)" htmlFor={`${idp}-o${i}`}>
                  <Input id={`${idp}-o${i}`} value={(f.options ?? []).join(", ")} onChange={(e) => updateField(i, { options: e.target.value.split(",") })} />
                </Field>
              ) : f.type === "number" ? (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Min" htmlFor={`${idp}-min${i}`}>
                    <Input id={`${idp}-min${i}`} type="number" value={f.min ?? ""} onChange={(e) => updateField(i, { min: e.target.value === "" ? undefined : Number(e.target.value) })} />
                  </Field>
                  <Field label="Max" htmlFor={`${idp}-max${i}`}>
                    <Input id={`${idp}-max${i}`} type="number" value={f.max ?? ""} onChange={(e) => updateField(i, { max: e.target.value === "" ? undefined : Number(e.target.value) })} />
                  </Field>
                </div>
              ) : (
                <span />
              )}
              <label className="flex h-11 items-center gap-2 text-sm font-bold">
                <input type="checkbox" checked={!!f.required} onChange={(e) => updateField(i, { required: e.target.checked })} className="size-4 accent-ink" />
                Required
              </label>
              <button
                type="button"
                aria-label={`Remove question ${f.label || i + 1}`}
                onClick={() => setFields(fields.filter((_, j) => j !== i))}
                className="grid size-11 cursor-pointer place-items-center rounded-lg text-muted hover:bg-stop-soft hover:text-stop"
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>
        {errors.fieldsSchema && <p className="mt-2 text-sm font-bold text-stop">{errors.fieldsSchema}</p>}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() => setFields([...fields, { key: keyFromLabel("Question", fields.map((f) => f.key)), label: "", type: "text", required: false }])}
        >
          <Plus className="size-4" aria-hidden />
          Add question
        </Button>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Maximum people waiting" htmlFor={`${idp}-max`} optional hint="New joins are refused when the queue is this long.">
          <Input id={`${idp}-max`} type="number" min={1} value={s.maxQueueStr} onChange={(e) => setS({ ...s, maxQueueStr: e.target.value })} />
        </Field>
        <div className="self-center">
          <Toggle checked={s.isActive} onChange={(v) => setS({ ...s, isActive: v })} label="Accepting people" description="Pause a queue without deleting it." />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="ink" loading={busy === "save"}>
          {initial.id ? "Save queue" : "Create queue"}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {saved && (
          <span role="status" className="font-bold text-go">
            Saved
          </span>
        )}
        {initial.id && (
          <Button type="button" variant="stop" className="ml-auto" loading={busy === "delete"} onClick={() => void remove()}>
            <Trash2 className="size-4" aria-hidden />
            Remove queue
          </Button>
        )}
      </div>
    </form>
  );
}
