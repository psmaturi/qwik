"use client";

import { useState } from "react";
import { Button, Field, FormError, Input, Select } from "@/components/ui";
import { ApiError, api, setAccessToken } from "@/lib/api";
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

export default function SettingsPage() {
  const { user, reload } = useAuth();
  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <h1 className="font-board text-3xl font-extrabold">Settings</h1>
      {user?.role === "OWNER" && <OrgForm initialName={user.org.name} initialType={user.org.type} onSaved={reload} />}
      <PasswordForm />
    </div>
  );
}

function OrgForm({ initialName, initialType, onSaved }: { initialName: string; initialType: string; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(initialName);
  const [type, setType] = useState(initialType);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api("/org", { method: "PATCH", body: { name, type } });
      await onSaved();
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <h2 className="text-xl font-bold">Business</h2>
      <FormError message={error} />
      <Field label="Business name" htmlFor="org-name" hint="Shown on the TV screen, the join page and WhatsApp messages.">
        <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Type of business" htmlFor="org-type">
        <Select id="org-type" value={type} onChange={(e) => setType(e.target.value)}>
          {TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex items-center gap-4">
        <Button type="submit" variant="ink" loading={busy}>
          Save business details
        </Button>
        {saved && (
          <span role="status" className="font-bold text-go">
            Business details saved
          </span>
        )}
      </div>
    </form>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const r = await api<{ accessToken: string }>("/auth/change-password", { method: "POST", body: { currentPassword: current, newPassword: next } });
      setAccessToken(r.accessToken);
      setCurrent("");
      setNext("");
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.code === "VALIDATION_ERROR" ? "The new password needs at least 8 characters." : err.message) : "Couldn't change the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5 border-t border-line pt-8">
      <h2 className="text-xl font-bold">Your password</h2>
      <p className="-mt-3 text-[15px] text-muted">Changing it signs you out on every other device.</p>
      <FormError message={error} />
      <Field label="Current password" htmlFor="pw-current">
        <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </Field>
      <Field label="New password" htmlFor="pw-new" hint="At least 8 characters.">
        <Input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      </Field>
      <div className="flex items-center gap-4">
        <Button type="submit" variant="ink" loading={busy}>
          Change password
        </Button>
        {saved && (
          <span role="status" className="font-bold text-go">
            Password changed
          </span>
        )}
      </div>
    </form>
  );
}
