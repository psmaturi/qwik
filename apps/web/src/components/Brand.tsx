/**
 * Qwik brand marks, drawn from the logo sheet:
 *  - Mark: a green ring (the queue) with an orange token at its centre and an
 *    arrow out of the ring ("your turn — move").
 *  - Wordmark: "qwik" in Outfit ExtraBold, lowercase.
 * Colours: Qwik Green #047857, Token Orange #F97316, Ink #0F172A.
 */
const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(" ");

type Tone = "color" | "dark" | "mono" | "white";

const RING: Record<Tone, string> = { color: "#047857", dark: "#34D399", mono: "#0F172A", white: "#FFFFFF" };

/** The ring-and-arrow mark on its own (viewBox 0 0 100 100). */
export function QwikMark({ tone = "color", className, title }: { tone?: Tone; className?: string; title?: string }) {
  const ring = RING[tone];
  const dot = tone === "mono" ? "#0F172A" : "#F97316";
  return (
    <svg viewBox="0 0 100 100" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <circle cx="40" cy="40" r="27" fill="none" stroke={ring} strokeWidth="13" />
      <circle cx="40" cy="40" r={tone === "mono" ? 8 : 10} fill={dot} />
      <path d="M59 59 L81 81" stroke={ring} strokeWidth="12" strokeLinecap="round" />
      <path d="M87 64 V87 H64" fill="none" stroke={ring} strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** App icon: white mark on a rounded green square (favicon, home screen). */
export function QwikAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <rect width="100" height="100" rx="24" fill="#047857" />
      <g transform="translate(17 15) scale(0.68)">
        <circle cx="40" cy="40" r="27" fill="none" stroke="#fff" strokeWidth="13" />
        <circle cx="40" cy="40" r="10" fill="#F97316" />
        <path d="M59 59 L81 81" stroke="#fff" strokeWidth="12" strokeLinecap="round" />
        <path d="M87 64 V87 H64" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** Mark + "qwik" wordmark. */
export function Logo({ dark, className, size = "md" }: { dark?: boolean; className?: string; size?: "sm" | "md" | "lg" }) {
  const mark = { sm: "size-6", md: "size-8", lg: "size-14" }[size];
  const text = { sm: "text-xl", md: "text-[26px]", lg: "text-5xl" }[size];
  return (
    <span className={cx("inline-flex items-center gap-2", className)} aria-label="Qwik">
      <QwikMark tone={dark ? "dark" : "color"} className={mark} />
      <span aria-hidden className={cx("font-display font-extrabold leading-none tracking-[-0.03em]", text, dark ? "text-white" : "text-ink")}>
        qwik
      </span>
    </span>
  );
}

export const TAGLINE = "Your turn, right on time.";
