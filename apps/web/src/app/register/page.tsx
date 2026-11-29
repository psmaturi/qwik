"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { Button, Field, FormError, Input, Select } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const TYPES = [
  ["CLINIC", "Clinic or hospital"],
  ["BANK", "Bank or post office"],
  ["SALON", "Salon or barber"],
  ["RESTAURANT", "Restaurant"],
  ["HOTEL", "Hotel"],
  ["GOVERNMENT", "Government office"],
  ["OTHER", "Something else"],
] as const;

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ orgName: "", orgType: "CLINIC", name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errRef = useRef<HTMLDivElement>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      await register(form);
      router.replace(`/onboarding?type=${form.orgType}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.code === "VALIDATION_ERROR" ? "Check the highlighted fields." : err.message);
      } else setError("Couldn't create the account.");
      setBusy(false);
      requestAnimationFrame(() => errRef.current?.focus());
    }
  }

  return (
    <AuthShell title="Create your business account" subtitle={<>Already have one? <Link href="/login" className="font-bold text-info underline underline-offset-4">Sign in</Link></>}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div ref={errRef} tabIndex={-1}>
          <FormError message={error} />
        </div>
        <Field label="Business name" htmlFor="orgName" error={errors.orgName}>
          <Input id="orgName" autoComplete="organization" value={form.orgName} onChange={set("orgName")} invalid={!!errors.orgName} placeholder="City Clinic" />
        </Field>
        <Field label="Type of business" htmlFor="orgType" hint="We'll pre-fill queues and counters for you. You can change everything later.">
          <Select id="orgType" value={form.orgType} onChange={set("orgType")}>
            {TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Your name" htmlFor="name" error={errors.name}>
          <Input id="name" autoComplete="name" value={form.name} onChange={set("name")} invalid={!!errors.name} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" autoComplete="email" value={form.email} onChange={set("email")} invalid={!!errors.email} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 8 characters." error={errors.password}>
          <Input id="password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} invalid={!!errors.password} />
        </Field>
        <Button type="submit" variant="ink" size="lg" loading={busy}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
