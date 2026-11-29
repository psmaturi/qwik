"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Spinner, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import type { BranchDetail } from "@/lib/types";
import { BranchContext } from "@/components/BranchContext";

export default function BranchLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const [branch, setBranch] = useState<BranchDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setBranch((await api<{ branch: BranchDetail }>(`/branches/${id}`)).branch);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load the branch.");
    }
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (branch) document.title = `${branch.name} · Qwik admin`;
  }, [branch]);

  if (error) return <p className="font-bold text-stop">{error}</p>;
  if (!branch) return <Spinner />;

  const base = `/app/branches/${id}`;
  const tabs = [
    { href: base, label: "Business details" },
    { href: `${base}/services`, label: `Queues (${branch.services.length})` },
    { href: `${base}/counters`, label: `Counters (${branch.counters.length})` },
    { href: `${base}/qr`, label: "QR poster" },
  ];

  return (
    <BranchContext.Provider value={{ branch, reload }}>
      <div className="flex max-w-5xl flex-col gap-6">
        <div className="no-print">
          <Link href="/app" className="inline-flex items-center gap-1 text-sm font-bold text-muted hover:text-ink">
            <ChevronLeft className="size-4" aria-hidden />
            All branches
          </Link>
          <h1 className="mt-2 font-board text-3xl font-extrabold">{branch.name}</h1>
          <p className="text-muted">
            Branch code <span className="font-board font-bold text-ink">{branch.shortCode}</span>
          </p>
        </div>
        <nav aria-label="Branch sections" className="no-print relative flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
          {tabs.map((t) => {
            const active = pathname === t.href;
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cx("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 font-bold", active ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
        {children}
      </div>
    </BranchContext.Provider>
  );
}
