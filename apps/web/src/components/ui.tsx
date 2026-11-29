"use client";

import { forwardRef, useId } from "react";
import { Loader2 } from "lucide-react";
import type { TokenStatus } from "@/lib/types";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type Variant = "go" | "ink" | "outline" | "ghost" | "stop" | "signal";
type Size = "sm" | "md" | "lg" | "xl";

const variants: Record<Variant, string> = {
  go: "bg-go text-white hover:bg-go-dark disabled:bg-go/50",
  ink: "bg-ink text-white hover:bg-ink-2 disabled:bg-ink/50",
  outline: "border border-line bg-surface text-ink hover:border-ink-3 disabled:text-muted",
  ghost: "text-ink hover:bg-line-2 disabled:text-muted",
  stop: "border border-stop/30 bg-surface text-stop hover:bg-stop-soft disabled:opacity-50",
  signal: "bg-signal text-ink hover:brightness-95 disabled:opacity-50",
};
const sizes: Record<Size, string> = {
  sm: "h-9 px-3 text-sm gap-1.5",
  md: "h-11 px-4 text-[15px] gap-2",
  lg: "h-13 px-5 text-base gap-2",
  xl: "h-20 px-8 text-2xl gap-3",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "ink", size = "md", loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex cursor-pointer items-center justify-center rounded-[var(--radius-ctl)] font-bold transition-colors duration-150 disabled:cursor-not-allowed",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  optional,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  htmlFor: string;
  optional?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[15px] font-bold">
        {label}
        {optional && <span className="font-normal text-muted"> (optional)</span>}
      </label>
      {children}
      {hint && !error && (
        <p id={`${htmlFor}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${htmlFor}-error`} className="text-sm font-bold text-stop">
          {error}
        </p>
      )}
    </div>
  );
}

const controlClass =
  "h-11 w-full rounded-[var(--radius-ctl)] border border-line bg-surface px-3 text-base text-ink placeholder:text-muted/70 focus:border-info aria-[invalid=true]:border-stop";

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input(
  { className, invalid, ...rest },
  ref,
) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cx(controlClass, className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select(
  { className, invalid, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} aria-invalid={invalid || undefined} className={cx(controlClass, "pr-8", className)} {...rest}>
      {children}
    </select>
  );
});

export function Textarea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(controlClass, "h-auto min-h-24 py-2", className)} {...rest} />;
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="font-bold">
          {label}
        </label>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx("relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors", checked ? "bg-go" : "bg-line")}
      >
        <span className={cx("absolute left-0 top-1 size-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-6" : "translate-x-1")} />
      </button>
    </div>
  );
}

/** Error summary that receives focus after a failed submit (keyboard + screen-reader friendly). */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" tabIndex={-1} className="rounded-[var(--radius-ctl)] border border-stop/30 bg-stop-soft px-4 py-3 text-[15px] font-bold text-stop">
      {message}
    </div>
  );
}

const statusStyle: Record<TokenStatus, { label: string; cls: string }> = {
  WAITING: { label: "Waiting", cls: "bg-line-2 text-ink" },
  CALLED: { label: "Called", cls: "bg-signal text-ink" },
  SERVING: { label: "Serving", cls: "bg-go-soft text-go-dark" },
  COMPLETED: { label: "Done", cls: "bg-go-soft text-go-dark" },
  CANCELLED: { label: "Cancelled", cls: "bg-line-2 text-muted" },
  NO_SHOW: { label: "No-show", cls: "bg-stop-soft text-stop" },
  SKIPPED: { label: "On hold", cls: "bg-info-soft text-info" },
};

export function StatusBadge({ status }: { status: TokenStatus }) {
  const s = statusStyle[status];
  return <span className={cx("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-bold", s.cls)}>{s.label}</span>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-muted">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}…
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-line px-6 py-10 text-center">
      <p className="font-bold">{title}</p>
      {children && <div className="mt-1 text-[15px] text-muted">{children}</div>}
    </div>
  );
}

/** Connection indicator for live screens. */
export function LiveIndicator({ connected, updatedAt, dark }: { connected: boolean; updatedAt: Date | null; dark?: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-2 text-sm", dark ? "text-white/70" : "text-muted")} role="status" aria-live="polite">
      <span className={cx("size-2 rounded-full", connected ? "animate-pulse-dot bg-go" : "bg-stop")} aria-hidden />
      {connected ? `Live${updatedAt ? `, updated ${updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}` : "Reconnecting…"}
    </span>
  );
}

export function Logo({ dark, className }: { dark?: boolean; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-board text-lg font-extrabold", dark ? "text-white" : "text-ink", className)}>
      <span aria-hidden className="grid h-7 min-w-9 place-items-center rounded-md bg-signal px-1.5 text-[13px] text-ink">
        A27
      </span>
      TokenFlow
    </span>
  );
}

export function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return "—";
  if (sec < 60) return `${Math.round(sec)} s`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function minutesSince(iso: string | null, now = Date.now()): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}
