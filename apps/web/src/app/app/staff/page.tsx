"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Button, Field, FormError, Input, Select, Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Branch } from "@/lib/types";

interface User {
  id: string;
  name: string;
  email: string;
  role: "OWNER" | "MANAGER" | "STAFF" | "DISPLAY";
  branchId: string | null;
  isActive: boolean;
}

const ROLE: Record<User["role"], { label: string; help: string }> = {
  OWNER: { label: "Owner", help: "Everything, including billing and branches." },
  MANAGER: { label: "Manager", help: "Settings, queues, counters and staff for all branches." },
  STAFF: { label: "Counter staff", help: "Calls and serves people at one branch." },
  DISPLAY: { label: "Display only", help: "Read-only, for a screen." },
};

export default function StaffAccountsPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[] | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [u, b] = await Promise.all([api<{ users: User[] }>("/users"), api<{ branches: Branch[] }>("/branches")]);
    setUsers(u.users);
    setBranches(b.branches);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function setActive(u: User, isActive: boolean) {
    setError(null);
    try {
      if (isActive) await api(`/users/${u.id}`, { method: "PATCH", body: { isActive: true } });
      else await api(`/users/${u.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't update the account.");
    }
  }

  if (!users) return <Spinner />;
  const branchName = (id: string | null) => branches.find((b) => b.id === id)?.name ?? "All branches";

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-board text-3xl font-extrabold">Staff accounts</h1>
          <p className="mt-1 text-muted">Everyone signs in with their own account, so the history shows who called whom.</p>
        </div>
        {!adding && (
          <Button variant="ink" onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden />
            Add person
          </Button>
        )}
      </div>

      {adding && (
        <NewUser
          branches={branches}
          canAddManager={me?.role === "OWNER"}
          onDone={async () => {
            setAdding(false);
            await load();
          }}
          onCancel={() => setAdding(false)}
        />
      )}
      <FormError message={error} />

      <div className="relative overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
        <table className="w-full min-w-[680px] text-left">
          <thead className="border-b border-line text-sm text-muted">
            <tr>
              <th scope="col" className="px-5 py-3 font-normal">Name</th>
              <th scope="col" className="px-5 py-3 font-normal">Role</th>
              <th scope="col" className="px-5 py-3 font-normal">Branch</th>
              <th scope="col" className="px-5 py-3 font-normal">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-2">
            {users.map((u) => (
              <tr key={u.id} className={cx(!u.isActive && "text-muted")}>
                <td className="px-5 py-4">
                  <span className="font-bold">{u.name}</span>
                  {u.id === me?.id && <span className="ml-2 text-sm text-muted">(you)</span>}
                  <a href={`mailto:${u.email}`} className="block text-sm text-muted underline-offset-2 hover:text-ink hover:underline">
                    {u.email}
                  </a>
                </td>
                <td className="px-5 py-4">{ROLE[u.role].label}</td>
                <td className="px-5 py-4">{branchName(u.branchId)}</td>
                <td className="px-5 py-4 text-right">
                  {u.role !== "OWNER" && u.id !== me?.id && !(me?.role === "MANAGER" && u.role === "MANAGER") && (
                    <Button size="sm" variant={u.isActive ? "stop" : "outline"} onClick={() => void setActive(u, !u.isActive)}>
                      {u.isActive ? "Remove access" : "Restore access"}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NewUser({ branches, canAddManager, onDone, onCancel }: { branches: Branch[]; canAddManager: boolean; onDone: () => Promise<void>; onCancel: () => void }) {
  const [f, setF] = useState({ name: "", email: "", password: "", role: "STAFF" as User["role"], branchId: branches[0]?.id ?? "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roles: User["role"][] = canAddManager ? ["STAFF", "MANAGER", "DISPLAY"] : ["STAFF", "DISPLAY"];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      await api("/users", { method: "POST", body: { ...f, branchId: f.role === "MANAGER" ? null : f.branchId } });
      await onDone();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.code === "VALIDATION_ERROR" ? "Check the highlighted fields." : err.message);
      } else setError("Couldn't add the account.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-5 rounded-[var(--radius-card)] border border-ink bg-surface p-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <FormError message={error} />
      </div>
      <Field label="Name" htmlFor="nu-name" error={errors.name}>
        <Input id="nu-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} invalid={!!errors.name} />
      </Field>
      <Field label="Email" htmlFor="nu-email" error={errors.email}>
        <Input id="nu-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} invalid={!!errors.email} />
      </Field>
      <Field label="Temporary password" htmlFor="nu-pw" hint="At least 8 characters. Share it with them privately." error={errors.password}>
        <Input id="nu-pw" type="text" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} invalid={!!errors.password} />
      </Field>
      <Field label="Role" htmlFor="nu-role" hint={ROLE[f.role].help}>
        <Select id="nu-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as User["role"] })}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {ROLE[r].label}
            </option>
          ))}
        </Select>
      </Field>
      {f.role !== "MANAGER" && (
        <Field label="Branch" htmlFor="nu-branch">
          <Select id="nu-branch" value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="flex gap-3 sm:col-span-2">
        <Button type="submit" variant="ink" loading={busy}>
          Add person
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
