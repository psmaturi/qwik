"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { DEMO_MODE } from "@/components/SiteChrome";
import { Button, Field, FormError, Input } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

/** Only same-site paths: "/staff" yes, "//evil.com" or "/\evil.com" no (open-redirect guard). */
function safeNext(next: string | null): string | null {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : null;
}

function homeFor(role: string) {
  return role === "STAFF" ? "/staff" : "/app";
}

function LoginForm() {
  const { login, user, ready } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ready && user) router.replace(next ?? homeFor(user.role));
  }, [ready, user, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await login(email, password);
      router.replace(next ?? homeFor(u.role));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't sign in.");
      setBusy(false);
      requestAnimationFrame(() => errRef.current?.focus());
    }
  }

  return (
    <AuthShell title="Sign in" subtitle={<>New here? <Link href="/register" className="font-bold text-info underline underline-offset-4">Create a business account</Link></>}>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div ref={errRef} tabIndex={-1}>
          <FormError message={error} />
        </div>
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" variant="ink" size="lg" loading={busy}>
          Sign in
        </Button>
        {DEMO_MODE && (
        <p className="rounded-[var(--radius-ctl)] bg-line-2 px-4 py-3 text-sm text-muted">
          Demo: <span className="font-bold text-ink">owner@demo.qwik.test</span> or <span className="font-bold text-ink">staff@demo.qwik.test</span>, password <span className="font-bold text-ink">Demo@1234</span>
        </p>
        )}
      </form>
    </AuthShell>
  );
}
