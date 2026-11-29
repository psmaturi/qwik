"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button, Spinner, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Branch } from "@/lib/types";

interface Today {
  summary: { joined: number; completed: number; active: number; avgWaitSec: number | null; noShowRate: number | null };
}

export default function BranchesPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [today, setToday] = useState<Today["summary"] | null>(null);

  useEffect(() => {
    api<{ branches: Branch[] }>("/branches").then(({ branches: b }) => {
      if (b.length === 0 && user?.role === "OWNER") router.replace("/onboarding");
      setBranches(b);
    });
    const d = new Date().toISOString().slice(0, 10);
    api<Today>(`/analytics?from=${d}&to=${d}`).then((r) => setToday(r.summary)).catch(() => {});
  }, [router, user?.role]);

  if (!branches) return <Spinner />;

  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-board text-3xl font-extrabold">Branches</h1>
          <p className="mt-1 text-muted">Each branch has its own QR code, queues, counters and TV screen.</p>
        </div>
        {user?.role === "OWNER" && (
          <Button variant="ink" onClick={() => router.push("/onboarding?add=1")}>
            <Plus className="size-4" aria-hidden />
            Add branch
          </Button>
        )}
      </div>

      {today && (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line sm:grid-cols-4">
          {[
            ["Joined today", String(today.joined)],
            ["In the queue now", String(today.active)],
            ["Served today", String(today.completed)],
            ["Average wait today", today.avgWaitSec === null ? "—" : `${Math.round(today.avgWaitSec / 60)} min`],
          ].map(([k, v]) => (
            <div key={k} className="bg-surface px-5 py-4">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="mt-1 font-board text-3xl font-extrabold tabular">{v}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="relative overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
        <table className="w-full min-w-[720px] text-left">
          <thead className="border-b border-line text-sm text-muted">
            <tr>
              <th scope="col" className="px-5 py-3 font-normal">Branch</th>
              <th scope="col" className="px-5 py-3 font-normal">QR code</th>
              <th scope="col" className="px-5 py-3 font-normal">Queues</th>
              <th scope="col" className="px-5 py-3 font-normal">Status</th>
              <th scope="col" className="px-5 py-3 font-normal">
                <span className="sr-only">Links</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-2">
            {branches.map((b) => (
              <tr key={b.id}>
                <td className="px-5 py-4">
                  <Link href={`/app/branches/${b.id}`} className="font-bold underline-offset-4 hover:underline">
                    {b.name}
                  </Link>
                  {b.address && <p className="text-sm text-muted">{b.address}</p>}
                </td>
                <td className="px-5 py-4 font-board font-bold">{b.shortCode}</td>
                <td className="px-5 py-4 text-muted tabular">
                  {b._count?.services ?? 0} queues, {b._count?.counters ?? 0} counters
                </td>
                <td className="px-5 py-4">
                  <span className={cx("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-bold", b.isOpen ? "bg-go-soft text-go-dark" : "bg-line-2 text-muted")}>
                    {b.isOpen ? "Taking tokens" : "Closed"}
                  </span>
                </td>
                <td className="px-5 py-4">
                  <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-sm font-bold">
                    <Link href={`/app/branches/${b.id}`} className="text-info hover:underline">
                      Settings
                    </Link>
                    <Link href={`/app/branches/${b.id}/qr`} className="text-info hover:underline">
                      QR poster
                    </Link>
                    <a href={`/display/${b.shortCode}`} target="_blank" rel="noreferrer" className="text-info hover:underline">
                      TV screen
                    </a>
                    <a href={`/j/${b.shortCode}`} target="_blank" rel="noreferrer" className="text-info hover:underline">
                      Join page
                    </a>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
