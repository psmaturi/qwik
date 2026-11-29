"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Building2, LogOut, MonitorSmartphone, Settings, Users } from "lucide-react";
import { Logo, cx } from "@/components/ui";
import { RequireAuth, useAuth } from "@/lib/auth";

const NAV = [
  { href: "/app", label: "Branches", icon: Building2, match: (p: string) => p === "/app" || p.startsWith("/app/branches") },
  { href: "/app/staff", label: "Staff accounts", icon: Users, match: (p: string) => p.startsWith("/app/staff") },
  { href: "/app/analytics", label: "Analytics", icon: BarChart3, match: (p: string) => p.startsWith("/app/analytics") },
  { href: "/app/settings", label: "Settings", icon: Settings, match: (p: string) => p.startsWith("/app/settings") },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth roles={["OWNER", "MANAGER"]}>
      <Shell>{children}</Shell>
    </RequireAuth>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  return (
    <div className="grid min-h-dvh md:grid-cols-[248px_1fr]">
      <aside className="no-print flex flex-col gap-6 border-line bg-surface px-4 py-5 md:border-r">
        <Link href="/app" className="px-2">
          <Logo />
        </Link>
        <div className="px-2">
          <p className="font-bold leading-tight">{user?.org.name}</p>
          <p className="text-sm text-muted">
            {user?.name}, {user?.role === "OWNER" ? "owner" : "manager"}
          </p>
        </div>
        <nav aria-label="Admin" className="flex flex-row flex-wrap gap-1 md:flex-col">
          {NAV.map((n) => {
            const active = n.match(pathname);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex h-10 items-center gap-2.5 rounded-[var(--radius-ctl)] px-3 font-bold",
                  active ? "bg-ink text-white" : "text-ink hover:bg-line-2",
                )}
              >
                <n.icon className="size-4.5" aria-hidden />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-1">
          <Link href="/staff" className="flex h-10 items-center gap-2.5 rounded-[var(--radius-ctl)] px-3 font-bold hover:bg-line-2">
            <MonitorSmartphone className="size-4.5" aria-hidden />
            Staff dashboard
          </Link>
          <button type="button" onClick={() => void logout()} className="flex h-10 cursor-pointer items-center gap-2.5 rounded-[var(--radius-ctl)] px-3 text-left font-bold hover:bg-line-2">
            <LogOut className="size-4.5" aria-hidden />
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 px-5 py-6 md:px-10 md:py-8">{children}</main>
    </div>
  );
}
