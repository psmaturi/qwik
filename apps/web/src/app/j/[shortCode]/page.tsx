"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { Button, Field, FormError, Input, Select, Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import type { Estimate, FieldDef } from "@/lib/types";

interface BranchInfo {
  branch: { name: string; orgName: string; address: string | null; shortCode: string; isOpen: boolean };
  whatsappUrl: string | null;
  services: { id: string; name: string; description: string | null; waitingCount: number; openCounters: number; estimate: Estimate | null; fieldsSchema: FieldDef[]; full: boolean }[];
}

/** Web join page — the fallback for customers without WhatsApp. */
export default function JoinPage() {
  const { shortCode } = useParams<{ shortCode: string }>();
  const router = useRouter();
  const [info, setInfo] = useState<BranchInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string>("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState<{ slug: string; code: string } | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<BranchInfo>(`/public/b/${encodeURIComponent(shortCode)}`, { auth: false })
      .then((d) => {
        setInfo(d);
        const open = d.services.filter((s) => !s.full);
        if (open.length === 1) setServiceId(open[0]!.id);
      })
      .catch((e) => setLoadError(e instanceof ApiError && e.status === 404 ? "We couldn't find this place. Scan the QR code again." : "Couldn't load the queue. Check your connection."));
    const saved = localStorage.getItem(`tf:joined:${shortCode}`);
    if (saved) setExisting(JSON.parse(saved));
  }, [shortCode]);

  const service = info?.services.find((s) => s.id === serviceId);
  const fields = (service?.fieldsSchema ?? []).filter((f) => f.type !== "phone");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!service) {
      setFormError("Choose a service first.");
      return;
    }
    const next: Record<string, string> = {};
    for (const f of fields) if (f.required && !values[f.key]?.trim()) next[f.key] = `Enter ${f.label.toLowerCase()}`;
    setErrors(next);
    if (Object.keys(next).length) {
      setFormError("Some details are missing.");
      errorRef.current?.focus();
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const answers: Record<string, unknown> = {};
      for (const f of fields) if (values[f.key]?.trim()) answers[f.key] = f.type === "number" ? Number(values[f.key]) : values[f.key]!.trim();
      const res = await api<{ slug: string; displayCode: string }>(`/public/b/${encodeURIComponent(shortCode)}/tokens`, {
        method: "POST",
        auth: false,
        body: { serviceId: service.id, name: (answers.name as string) ?? null, phone: phone.trim() || null, fields: answers },
      });
      localStorage.setItem(`tf:joined:${shortCode}`, JSON.stringify({ slug: res.slug, code: res.displayCode }));
      router.push(`/t/${res.slug}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const fe = err.fieldErrors();
        setErrors(fe);
        setFormError(err.message);
      } else setFormError("Something went wrong. Try again.");
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-md place-items-center p-6 text-center">
        <p className="font-bold">{loadError}</p>
      </main>
    );
  }
  if (!info) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Spinner />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-4 py-6">
      <header>
        <p className="text-sm text-muted">Join the queue at</p>
        <h1 className="font-board text-3xl font-extrabold leading-tight">{info.branch.orgName}</h1>
        <p className="text-muted">
          {info.branch.name}
          {info.branch.address ? `, ${info.branch.address}` : ""}
        </p>
      </header>

      {existing && (
        <Link href={`/t/${existing.slug}`} className="rounded-[var(--radius-card)] bg-ink px-5 py-4 text-white hover:bg-ink-2">
          <span className="block text-sm text-white/70">You already have a token here</span>
          <span className="font-board text-2xl font-extrabold text-signal">{existing.code}</span>
          <span className="ml-2 underline underline-offset-4">See your place</span>
        </Link>
      )}

      {!info.branch.isOpen ? (
        <p className="rounded-[var(--radius-card)] border border-line bg-surface p-5 font-bold">Not taking new tokens right now. Please check with the front desk.</p>
      ) : (
        <>
          {info.whatsappUrl && (
            <a
              href={info.whatsappUrl}
              className="inline-flex h-14 items-center justify-center gap-2 rounded-[var(--radius-ctl)] bg-[#1f8f4e] text-lg font-bold text-white hover:bg-[#187a42]"
            >
              <MessageCircle className="size-5" aria-hidden />
              Join on WhatsApp
            </a>
          )}

          <form onSubmit={submit} noValidate className="flex flex-col gap-6">
            <div ref={errorRef} tabIndex={-1}>
              <FormError message={formError} />
            </div>

            <fieldset>
              <legend className="text-lg font-bold">{info.whatsappUrl ? "Or join here" : "What do you need?"}</legend>
              <div className="mt-3 flex flex-col gap-2">
                {info.services.map((s) => (
                  <label
                    key={s.id}
                    className={cx(
                      "flex cursor-pointer items-center gap-3 rounded-[var(--radius-card)] border bg-surface px-4 py-3.5",
                      s.id === serviceId ? "border-ink ring-1 ring-ink" : "border-line hover:border-ink-3",
                      s.full && "cursor-not-allowed opacity-60",
                    )}
                  >
                    <input
                      type="radio"
                      name="service"
                      value={s.id}
                      checked={s.id === serviceId}
                      disabled={s.full}
                      onChange={() => setServiceId(s.id)}
                      className="size-5 accent-ink"
                    />
                    <span className="flex-1">
                      <span className="block font-bold">{s.name}</span>
                      <span className="block text-sm text-muted">
                        {s.full ? "Queue is full right now" : s.openCounters === 0 ? `${s.waitingCount} waiting, counters closed` : s.waitingCount === 0 ? "No wait" : `${s.waitingCount} waiting, ${s.estimate?.label ?? ""}`}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {service && (
              <div className="flex flex-col gap-4">
                {fields.map((f) => {
                  const id = `f-${f.key}`;
                  return (
                    <Field key={f.key} label={f.label} htmlFor={id} error={errors[f.key]} optional={!f.required}>
                      {f.type === "select" ? (
                        <Select id={id} value={values[f.key] ?? ""} invalid={!!errors[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                          <option value="">Choose…</option>
                          {f.options?.map((o) => (
                            <option key={o}>{o}</option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          id={id}
                          inputMode={f.type === "number" ? "numeric" : undefined}
                          type={f.type === "number" ? "number" : "text"}
                          min={f.min}
                          max={f.max}
                          autoComplete={f.key === "name" ? "name" : "off"}
                          value={values[f.key] ?? ""}
                          invalid={!!errors[f.key]}
                          aria-describedby={errors[f.key] ? `${id}-error` : undefined}
                          onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                        />
                      )}
                    </Field>
                  );
                })}
                <Field label="Mobile number" htmlFor="phone" optional hint="Stops you getting two tokens by mistake. We won't message you without asking." error={errors.phone}>
                  <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} invalid={!!errors.phone} />
                </Field>
                <Button type="submit" variant="go" size="lg" loading={busy}>
                  Get my token
                </Button>
              </div>
            )}
          </form>
        </>
      )}
    </main>
  );
}
