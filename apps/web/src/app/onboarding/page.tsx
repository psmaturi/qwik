"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { Button, Field, FormError, Input, Logo, Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { RequireAuth, useAuth } from "@/lib/auth";
import type { Branch, FieldDef } from "@/lib/types";

interface Template {
  type: string;
  label: string;
  description: string;
  counterNoun: string;
  services: { name: string; prefix: string; strategy: string; fields: FieldDef[] }[];
  counters: { name: string; capacity: number }[];
}

const STEPS = ["Business type", "Branch details", "Check the setup", "Print your QR code"];

export default function OnboardingPage() {
  return (
    <RequireAuth roles={["OWNER"]}>
      <Suspense>
        <Wizard />
      </Suspense>
    </RequireAuth>
  );
}

function Wizard() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [step, setStep] = useState(0);
  const [type, setType] = useState(params.get("type") ?? user?.org.type ?? "OTHER");
  const [details, setDetails] = useState({ name: "", address: "" });
  const [created, setCreated] = useState<Branch | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ templates: Template[] }>("/templates", { auth: false }).then((r) => setTemplates(r.templates));
  }, []);
  useEffect(() => {
    if (user && !details.name) setDetails((d) => ({ ...d, name: user.org.name }));
  }, [user, details.name]);

  const tpl = templates?.find((t) => t.type === type);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const { branch } = await api<{ branch: Branch }>("/branches", {
        method: "POST",
        body: { name: details.name, address: details.address || null, template: type },
      });
      // Counters start closed; open them so the queue works straight away.
      const full = await api<{ branch: { counters: { id: string }[] } }>(`/branches/${branch.id}`);
      await Promise.all(full.branch.counters.map((c) => api(`/counters/${c.id}`, { method: "PATCH", body: { status: "OPEN" } })));
      const info = await api<{ qrDataUrl: string }>(`/branches/${branch.id}/qr-info`);
      setCreated(branch);
      setQr(info.qrDataUrl);
      setStep(3);
    } catch (e) {
      setError(e instanceof ApiError ? (e.code === "VALIDATION_ERROR" ? "Give the branch a name (at least 2 letters)." : e.message) : "Couldn't create the branch.");
    } finally {
      setBusy(false);
    }
  }

  if (!templates) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-4xl items-center justify-between px-6 py-5">
        <Link href="/app" aria-label="Qwik admin home">
          <Logo />
        </Link>
        {params.get("add") && (
          <Link href="/app" className="font-bold text-muted hover:text-ink">
            Cancel
          </Link>
        )}
      </header>
      <main className="mx-auto max-w-4xl px-6 pb-16">
        <ol className="flex flex-wrap gap-x-6 gap-y-2 border-b border-line pb-4" aria-label="Setup steps">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? "step" : undefined} className={cx("flex items-center gap-2 text-[15px]", i === step ? "font-bold" : "text-muted")}>
              <span className={cx("grid size-6 place-items-center rounded-full text-xs font-bold", i < step ? "bg-go text-white" : i === step ? "bg-ink text-white" : "bg-line-2")}>
                {i < step ? <Check className="size-3.5" aria-hidden /> : i + 1}
              </span>
              {s}
            </li>
          ))}
        </ol>

        <div className="mt-10">
          {step === 0 && (
            <section>
              <h1 className="font-board text-3xl font-extrabold">What kind of place is this?</h1>
              <p className="mt-2 text-muted">We'll set up typical queues and counters. You can rename or change anything later.</p>
              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                {templates.map((t) => (
                  <label
                    key={t.type}
                    className={cx("flex cursor-pointer gap-3 rounded-[var(--radius-card)] border bg-surface p-4", type === t.type ? "border-ink ring-1 ring-ink" : "border-line hover:border-ink-3")}
                  >
                    <input type="radio" name="type" checked={type === t.type} onChange={() => setType(t.type)} className="mt-1 size-4 accent-ink" />
                    <span>
                      <span className="block font-bold">{t.label}</span>
                      <span className="block text-sm text-muted">{t.description}</span>
                    </span>
                  </label>
                ))}
              </div>
              <Button className="mt-8" variant="ink" size="lg" onClick={() => setStep(1)}>
                Continue
              </Button>
            </section>
          )}

          {step === 1 && (
            <section className="max-w-xl">
              <h1 className="font-board text-3xl font-extrabold">Where is this branch?</h1>
              <p className="mt-2 text-muted">Customers see this when they join. Add more branches later from the admin panel.</p>
              <div className="mt-8 flex flex-col gap-5">
                <Field label="Branch name" htmlFor="b-name" hint="For example “City Clinic, MG Road”.">
                  <Input id="b-name" value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} />
                </Field>
                <Field label="Address" htmlFor="b-address" optional>
                  <Input id="b-address" value={details.address} onChange={(e) => setDetails({ ...details, address: e.target.value })} />
                </Field>
              </div>
              <div className="mt-8 flex gap-3">
                <Button variant="ink" size="lg" onClick={() => setStep(2)} disabled={details.name.trim().length < 2}>
                  Continue
                </Button>
                <Button variant="ghost" size="lg" onClick={() => setStep(0)}>
                  Back
                </Button>
              </div>
            </section>
          )}

          {step === 2 && tpl && (
            <section>
              <h1 className="font-board text-3xl font-extrabold">Here's your starting setup</h1>
              <p className="mt-2 text-muted">You can change all of this after setup.</p>
              <div className="mt-8 grid gap-8 md:grid-cols-2">
                <div>
                  <h2 className="text-lg font-bold">Queues</h2>
                  <ul className="mt-3 divide-y divide-line-2 rounded-[var(--radius-card)] border border-line bg-surface">
                    {tpl.services.map((s) => (
                      <li key={s.prefix} className="flex items-start gap-3 px-4 py-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink font-board font-extrabold text-signal">{s.prefix}</span>
                        <span>
                          <span className="block font-bold">{s.name}</span>
                          <span className="block text-sm text-muted">Asks: {s.fields.map((f) => f.label.toLowerCase()).join(", ")}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h2 className="text-lg font-bold">Counters</h2>
                  <ul className="mt-3 divide-y divide-line-2 rounded-[var(--radius-card)] border border-line bg-surface">
                    {tpl.counters.map((c) => (
                      <li key={c.name} className="flex justify-between px-4 py-3">
                        <span className="font-bold">{c.name}</span>
                        {c.capacity > 1 && <span className="text-muted">{c.capacity} seats</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="mt-6">
                <FormError message={error} />
              </div>
              <div className="mt-8 flex gap-3">
                <Button variant="go" size="lg" loading={busy} onClick={() => void create()}>
                  Create branch
                </Button>
                <Button variant="ghost" size="lg" onClick={() => setStep(1)}>
                  Back
                </Button>
              </div>
            </section>
          )}

          {step === 3 && created && (
            <section className="grid items-start gap-10 md:grid-cols-[1fr_auto]">
              <div>
                <h1 className="font-board text-3xl font-extrabold">You're ready</h1>
                <p className="mt-2 max-w-[52ch] text-muted">Print the QR code and put it at the entrance. Open the TV screen on any smart TV or laptop facing the waiting area.</p>
                <ul className="mt-8 flex flex-col gap-3 text-[15px]">
                  <li>
                    <Link href={`/app/branches/${created.id}/qr`} className="font-bold text-info underline underline-offset-4">
                      Print the QR poster
                    </Link>
                  </li>
                  <li>
                    <a href={`/display/${created.shortCode}`} target="_blank" rel="noreferrer" className="font-bold text-info underline underline-offset-4">
                      Open the TV screen
                    </a>
                  </li>
                  <li>
                    <a href={`/j/${created.shortCode}`} target="_blank" rel="noreferrer" className="font-bold text-info underline underline-offset-4">
                      Try joining as a customer
                    </a>
                  </li>
                </ul>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Button variant="go" size="lg" onClick={() => router.push("/staff")}>
                    Open the staff dashboard
                  </Button>
                  <Button variant="outline" size="lg" onClick={() => router.push(`/app/branches/${created.id}`)}>
                    Edit details
                  </Button>
                </div>
              </div>
              {qr && (
                <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5 text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qr} alt="Your branch QR code" className="size-56" />
                  <p className="mt-3 font-board text-lg font-extrabold">{created.shortCode}</p>
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
