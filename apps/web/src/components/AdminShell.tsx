"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Building2, LogOut, Menu, MonitorSmartphone, Settings, Users, X } from "lucide-react";
import { Logo, cx } from "@/components/ui";
import { RequireAuth, useAuth } from "@/lib/auth";

const NAV = [
  { href: "/app", label: "Branches", icon: Building2, match: (p: string) => p === "/app" || p.startsWith("/app/branches") },
  { href: "/app/staff", label: "Staff accounts", icon: Users, match: (p: string) => p.startsWith("/app/staff") },
  { href: "/app/analytics", label: "Analytics", icon: BarChart3, match: (p: string) => p.startsWith("/app/analytics") },
  { href: "/app/settings", label: "Settings", icon: Settings, match: (p: string) => p.startsWith("/app/settings") },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth roles={["OWNER", "MANAGER"]}>
      <Shell>{children}</Shell>
    </RequireAuth>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);

  // Close the mobile menu after navigating, and on Escape.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const navLinks = (
    <>
      <nav aria-label="Admin" className="flex flex-col gap-1">
        {NAV.map((n) => {
          const active = n.match(pathname);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={cx("flex h-11 items-center gap-2.5 rounded-[var(--radius-ctl)] px-3 font-bold", active ? "bg-ink text-white" : "text-ink hover:bg-line-2")}
            >
              <n.icon className="size-4.5" aria-hidden />
              {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-1 pt-4">
        <Link href="/staff" className="flex h-11 items-center gap-2.5 rounded-[var(--radius-ctl)] px-3 font-bold hover:bg-line-2">
          <MonitorSmartphone className="size-4.5" aria-hidden />
          Staff dashboard
        </Link>
        <button type="button" onClick={() => void logout()} className="flex h-11 cursor-pointer items-center gap-2.5 rounded-[var(--radius-ctl)] px-3 text-left font-bold hover:bg-line-2">
          <LogOut className="size-4.5" aria-hidden />
          Sign out
        </button>
      </div>
    </>
  );

  return (
    // minmax(0,1fr): wide tables scroll inside their own box instead of widening the page.
    <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)] md:grid-cols-[248px_minmax(0,1fr)]">
      {/* Mobile top bar */}
      <header className="no-print sticky top-0 z-20 flex items-center justify-between border-b border-line bg-surface px-4 py-3 md:hidden">
        <Link href="/app" aria-label="Qwik admin home">
          <Logo size="sm" />
        </Link>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="admin-mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          className="grid size-11 cursor-pointer place-items-center rounded-[var(--radius-ctl)] hover:bg-line-2"
        >
          {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
        </button>
      </header>
      {open && (
        <div id="admin-mobile-menu" className="no-print fixed inset-x-0 bottom-0 top-[61px] z-20 flex flex-col overflow-y-auto border-t border-line bg-surface px-4 py-4 md:hidden">
          <div className="mb-4 px-3">
            <p className="font-bold leading-tight">{user?.org.name}</p>
            <p className="text-sm text-muted">{user?.name}</p>
          </div>
          {navLinks}
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="no-print hidden flex-col gap-6 border-r border-line bg-surface px-4 py-5 md:flex">
        <Link href="/app" className="px-2" aria-label="Qwik admin home">
          <Logo />
        </Link>
        <div className="px-2">
          <p className="font-bold leading-tight">{user?.org.name}</p>
          <p className="text-sm text-muted">
            {user?.name}, {user?.role === "OWNER" ? "owner" : "manager"}
          </p>
        </div>
        {navLinks}
      </aside>
      <main className="min-w-0 px-4 py-6 sm:px-6 md:px-10 md:py-8">{children}</main>
    </div>
  );
}
