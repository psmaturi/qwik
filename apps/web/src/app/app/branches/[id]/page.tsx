"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { useBranch } from "@/components/BranchContext";
import { Button, Field, FormError, Input, Select, Toggle } from "@/components/ui";
import { ApiError, api } from "@/lib/api";

const DAYS = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
] as const;

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Kathmandu", "Asia/Dhaka", "Asia/Colombo", "Europe/London", "America/New_York", "UTC"];

export default function BranchDetailsPage() {
  const { branch, reload } = useBranch();
  const [form, setForm] = useState({
    name: branch.name,
    address: branch.address ?? "",
    timezone: branch.timezone,
    isOpen: branch.isOpen,
    noShowGraceMin: String(Math.round(branch.noShowGraceSec / 60)),
    almostTurnThreshold: String(branch.almostTurnThreshold),
  });
  const [hours, setHours] = useState<Record<string, [string, string][]>>(branch.openHours ?? {});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    setSaved(false);
    try {
      await api(`/branches/${branch.id}`, {
        method: "PATCH",
        body: {
          name: form.name,
          address: form.address || null,
          timezone: form.timezone,
          isOpen: form.isOpen,
          noShowGraceSec: Math.round(Number(form.noShowGraceMin) * 60),
          almostTurnThreshold: Number(form.almostTurnThreshold),
          openHours: Object.fromEntries(Object.entries(hours).filter(([, v]) => v.length > 0)),
        },
      });
      await reload();
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.code === "VALIDATION_ERROR" ? "Check the highlighted fields." : err.message);
      } else setError("Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex max-w-2xl flex-col gap-8">
      <p className="rounded-[var(--radius-ctl)] bg-info-soft px-4 py-3 text-[15px] text-info">
        Changes here show up for customers straight away. Your printed QR code stays the same.
      </p>
      <FormError message={error} />

      <section className="flex flex-col gap-5">
        <h2 className="text-xl font-bold">Shown to customers</h2>
        <Field label="Branch name" htmlFor="name" error={errors.name}>
          <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} invalid={!!errors.name} />
        </Field>
        <Field label="Address" htmlFor="address" optional error={errors.address}>
          <Input id="address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </Field>
        <Toggle
          checked={form.isOpen}
          onChange={(v) => setForm({ ...form, isOpen: v })}
          label="Taking new tokens"
          description="Turn off to stop new joins (for example after closing time). People already waiting are not affected."
        />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">Opening hours</h2>
        <p className="-mt-2 text-[15px] text-muted">Shown on the join page.</p>
        <div className="divide-y divide-line-2 rounded-[var(--radius-card)] border border-line bg-surface">
          {DAYS.map(([key, label]) => {
            const slots = hours[key] ?? [];
            return (
              <div key={key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="w-full font-bold sm:w-28">{label}</span>
                {slots.length === 0 && <span className="text-muted">Closed</span>}
                {slots.map((slot, i) => (
                  <span key={i} className="flex w-full items-center gap-1.5 sm:w-auto">
                    <Input
                      type="time"
                      aria-label={`${label} opens`}
                      className="h-9 min-w-0 flex-1 sm:w-32 sm:flex-none"
                      value={slot[0]}
                      onChange={(e) => setHours({ ...hours, [key]: slots.map((s, j) => (j === i ? [e.target.value, s[1]] : s)) })}
                    />
                    <span className="text-muted">to</span>
                    <Input
                      type="time"
                      aria-label={`${label} closes`}
                      className="h-9 min-w-0 flex-1 sm:w-32 sm:flex-none"
                      value={slot[1]}
                      onChange={(e) => setHours({ ...hours, [key]: slots.map((s, j) => (j === i ? [s[0], e.target.value] : s)) })}
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${label} time slot`}
                      onClick={() => setHours({ ...hours, [key]: slots.filter((_, j) => j !== i) })}
                      className="grid size-9 cursor-pointer place-items-center rounded-lg text-muted hover:bg-line-2"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </span>
                ))}
                {slots.length < 2 && (
                  <button
                    type="button"
                    onClick={() => setHours({ ...hours, [key]: [...slots, slots.length ? ["16:00", "20:00"] : ["09:00", "18:00"]] })}
                    className="ml-auto inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm font-bold text-info hover:bg-info-soft"
                  >
                    <Plus className="size-4" aria-hidden />
                    {slots.length ? "Add break" : "Add hours"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {errors.openHours && <p className="text-sm font-bold text-stop">{errors.openHours}</p>}
      </section>

      <section className="flex flex-col gap-5">
        <h2 className="text-xl font-bold">Queue behaviour</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Wait before no-show" htmlFor="grace" hint="Minutes after calling before the next person is called automatically." error={errors.noShowGraceSec}>
            <Input id="grace" type="number" min={1} max={60} value={form.noShowGraceMin} onChange={(e) => setForm({ ...form, noShowGraceMin: e.target.value })} />
          </Field>
          <Field label="“Almost your turn” message" htmlFor="threshold" hint="Sent when this many people are ahead. 0 turns it off." error={errors.almostTurnThreshold}>
            <Input id="threshold" type="number" min={0} max={20} value={form.almostTurnThreshold} onChange={(e) => setForm({ ...form, almostTurnThreshold: e.target.value })} />
          </Field>
          <Field label="Time zone" htmlFor="tz" hint="Token numbers restart at midnight in this time zone.">
            <Select id="tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
              {[...new Set([form.timezone, ...TIMEZONES])].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </Field>
        </div>
      </section>

      <div className="flex items-center gap-4">
        <Button type="submit" variant="ink" loading={busy}>
          Save changes
        </Button>
        {saved && (
          <span role="status" className="font-bold text-go">
            Changes saved
          </span>
        )}
      </div>
    </form>
  );
}
