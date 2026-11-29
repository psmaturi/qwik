"use client";

/**
 * Small inline-SVG charts built to the dataviz method:
 *  - categorical slots in fixed order (validated: blue, orange, aqua — light surface)
 *  - orange/aqua are < 3:1 on white → relief: direct labels + a table view always available
 *  - thin marks (2px lines, 4px rounded bar ends), recessive grid, one y-axis per chart
 *  - hover layer: crosshair + tooltip on lines, per-mark tooltip on bars / cells
 *  - text in text inks, never in series colours
 */
import { useEffect, useRef, useState } from "react";

export const SERIES = ["#257de0", "#f47230", "#00b894"] as const;
// Sequential blue ramp (100 → 700) for magnitude (heatmap).
export const SEQ = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e!.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString([], { day: "numeric", month: "short" });

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span className="h-0.5 w-4 rounded-full" style={{ background: i.color, height: 3 }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  const left = Math.min(Math.max(x + 12, 0), width - 180);
  return (
    <div className="pointer-events-none absolute z-10 w-44 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg" style={{ left, top: Math.max(0, y - 10) }}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------

export interface LinePoint {
  date: string;
  [k: string]: number | string | null;
}

/** Multi-series line chart over days (same unit only — never a second axis). */
export function LineChart({ data, series, height = 220, unit = "" }: { data: LinePoint[]; series: { key: string; label: string }[]; height?: number; unit?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { t: 12, r: 92, b: 28, l: 36 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))));
  const x = (i: number) => m.l + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => m.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.ceil(data.length / Math.max(2, Math.floor(iw / 70)));

  // End labels: start at each line's last value, then push apart so they never overlap.
  const lastRow = data.at(-1);
  const endY = series
    .map((s, si) => ({ si, y: y(Number(lastRow?.[s.key]) || 0) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < endY.length; i++) if (endY[i]!.y - endY[i - 1]!.y < 15) endY[i]!.y = endY[i - 1]!.y + 15;
  const shift = Math.max(0, (endY.at(-1)?.y ?? 0) - (m.t + ih));
  const labelY = new Map(endY.map((e) => [e.si, e.y - shift]));

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = data.length <= 1 ? 0 : Math.round((px / r.width) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  }

  return (
    <div ref={ref} className="relative">
      <svg width={width} height={height} role="img" aria-label={`${series.map((s) => s.label).join(" and ")} per day`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} stroke="#e8ebf3" />
            <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px]">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          i % labelEvery === 0 || i === data.length - 1 ? (
            <text key={d.date} x={x(i)} y={height - 8} textAnchor="middle" className="fill-muted text-[11px]">
              {fmtDay(d.date)}
            </text>
          ) : null,
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={m.t + ih} stroke="#5a6478" strokeDasharray="3 3" />}
        {series.map((s, si) => {
          const pts = data.map((d, i) => `${x(i)},${y(Number(d[s.key]) || 0)}`).join(" ");
          const last = data.at(-1);
          return (
            <g key={s.key}>
              <polyline points={pts} fill="none" stroke={SERIES[si]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {data.length === 1 && <circle cx={x(0)} cy={y(Number(data[0]![s.key]) || 0)} r={4} fill={SERIES[si]} stroke="#fff" strokeWidth={2} />}
              {hover !== null && <circle cx={x(hover)} cy={y(Number(data[hover]![s.key]) || 0)} r={4.5} fill={SERIES[si]} stroke="#fff" strokeWidth={2} />}
              {/* Direct label at the line end (relief for low-contrast hues + no colour-only identity). */}
              {last && (
                <text x={x(data.length - 1) + 8} y={labelY.get(si)} dy="0.32em" className="fill-ink text-[12px] font-bold">
                  {s.label}
                </text>
              )}
            </g>
          );
        })}
        <rect x={m.l} y={m.t} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
      </svg>
      {hover !== null && data[hover] && (
        <Tooltip x={x(hover)} y={m.t} width={width}>
          <p className="font-bold">{fmtDay(data[hover]!.date)}</p>
          {series.map((s, si) => (
            <p key={s.key} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ background: SERIES[si] }} aria-hidden />
                {s.label}
              </span>
              <span className="font-bold tabular">
                {Number(data[hover]![s.key]) || 0}
                {unit}
              </span>
            </p>
          ))}
        </Tooltip>
      )}
    </div>
  );
}

/** Single-series vertical bars (e.g. average wait per day, in minutes). */
export function BarChart({ data, height = 200, format }: { data: { label: string; value: number | null }[]; height?: number; format: (v: number) => string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { t: 12, r: 8, b: 28, l: 36 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const max = niceMax(Math.max(1, ...data.map((d) => d.value ?? 0)));
  const slot = iw / Math.max(1, data.length);
  const bw = Math.max(4, Math.min(28, slot - 4));
  const y = (v: number) => m.t + ih - (v / max) * ih;
  const labelEvery = Math.ceil(data.length / Math.max(2, Math.floor(iw / 70)));

  return (
    <div ref={ref} className="relative">
      <svg width={width} height={height} role="img" aria-label="Average wait per day">
        {[0, max / 2, max].map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} stroke="#e8ebf3" />
            <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px]">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = m.l + slot * i + slot / 2;
          const v = d.value ?? 0;
          const h = Math.max(0, m.t + ih - y(v));
          return (
            <g key={d.label} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              {/* Hit target bigger than the mark */}
              <rect x={cx - slot / 2} y={m.t} width={slot} height={ih} fill="transparent" />
              {h > 0 && <path d={roundedTop(cx - bw / 2, y(v), bw, h, Math.min(4, bw / 2))} fill={SERIES[0]} opacity={hover === null || hover === i ? 1 : 0.55} />}
              {(i % labelEvery === 0 || i === data.length - 1) && (
                <text x={cx} y={height - 8} textAnchor="middle" className="fill-muted text-[11px]">
                  {fmtDay(d.label)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] && (
        <Tooltip x={m.l + slot * hover + slot / 2} y={m.t} width={width}>
          <p className="font-bold">{fmtDay(data[hover]!.label)}</p>
          <p>{data[hover]!.value === null ? "No one called" : format(data[hover]!.value!)}</p>
        </Tooltip>
      )}
    </div>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Day × hour heatmap of joins. Sequential single-hue ramp; per-cell tooltip. */
export function Heatmap({ cells }: { cells: { dow: number; hour: number; count: number }[] }) {
  const [hover, setHover] = useState<{ dow: number; hour: number; count: number; x: number; y: number } | null>(null);
  const byKey = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c.count]));
  const active = cells.filter((c) => c.count > 0).map((c) => c.hour);
  const from = active.length ? Math.max(0, Math.min(...active) - 1) : 8;
  const to = active.length ? Math.min(23, Math.max(...active) + 1) : 20;
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const max = Math.max(1, ...cells.map((c) => c.count));
  const step = (n: number) => (n === 0 ? "#f1f3f8" : SEQ[Math.min(SEQ.length - 1, Math.floor((n / max) * (SEQ.length - 1) + 0.0001))]!);
  const peak = cells.reduce((a, c) => (c.count > (a?.count ?? 0) ? c : a), null as (typeof cells)[number] | null);

  return (
    <div className="relative">
      <div className="relative overflow-x-auto">
        <table className="border-separate" style={{ borderSpacing: 2 }} aria-label="Joins by day of week and hour">
          <thead>
            <tr>
              <th scope="col" className="sr-only">
                Day
              </th>
              {hours.map((h) => (
                <th key={h} scope="col" className="w-7 text-center text-[11px] font-normal text-muted">
                  {h % 3 === 0 || h === from ? `${h}` : ""}
                  <span className="sr-only">:00</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((d, di) => (
              <tr key={d}>
                <th scope="row" className="pr-2 text-left text-[12px] font-normal text-muted">
                  {d}
                </th>
                {hours.map((h) => {
                  const n = byKey.get(`${di + 1}-${h}`) ?? 0;
                  return (
                    <td
                      key={h}
                      className="h-7 w-7 rounded-[4px] p-0"
                      style={{ background: step(n) }}
                      onPointerEnter={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        const p = e.currentTarget.closest(".relative")!.getBoundingClientRect();
                        setHover({ dow: di, hour: h, count: n, x: r.left - p.left, y: r.top - p.top + 30 });
                      }}
                      onPointerLeave={() => setHover(null)}
                    >
                      <span className="sr-only">
                        {d} {h}:00, {n} joined
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span>Fewer</span>
        <span className="flex gap-0.5" aria-hidden>
          {["#f1f3f8", ...SEQ].map((c) => (
            <span key={c} className="h-3 w-5 rounded-sm" style={{ background: c }} />
          ))}
        </span>
        <span>More joins</span>
        {peak && peak.count > 0 && (
          <span className="ml-auto text-ink">
            Busiest: <span className="font-bold">{DAYS[peak.dow - 1]} {peak.hour}:00–{peak.hour + 1}:00</span>
          </span>
        )}
      </div>
      {hover && (
        <div className="pointer-events-none absolute z-10 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg" style={{ left: hover.x, top: hover.y }}>
          <p className="font-bold">
            {DAYS[hover.dow]} {hover.hour}:00–{hover.hour + 1}:00
          </p>
          <p>{hover.count} joined</p>
        </div>
      )}
    </div>
  );
}

/** Part-to-whole in one row: a 100% bar with 2px gaps, legend and direct labels. */
export function SplitBar({ parts }: { parts: { label: string; value: number }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (total === 0) return <p className="text-[15px] text-muted">No tokens in this period.</p>;
  return (
    <div>
      <div className="flex h-4 gap-[2px] overflow-hidden rounded-[4px]" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {parts.map((p, i) =>
          p.value > 0 ? <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: SERIES[i] }} title={`${p.label}: ${p.value}`} /> : null,
        )}
      </div>
      <ul className="mt-3 grid gap-1 text-[15px] sm:grid-cols-3">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className="size-2.5 rounded-sm" style={{ background: SERIES[i] }} aria-hidden />
            {p.label}
            <span className="ml-auto font-bold tabular sm:ml-1">
              {Math.round((p.value / total) * 100)}%<span className="font-normal text-muted"> ({p.value})</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bars for the 1–5 rating distribution (single series, value labels). */
export function RatingBars({ distribution }: { distribution: { rating: number; count: number }[] }) {
  const max = Math.max(1, ...distribution.map((d) => d.count));
  return (
    <ul className="flex flex-col gap-1.5">
      {[...distribution].reverse().map((d) => (
        <li key={d.rating} className="grid grid-cols-[3.5rem_1fr_2.5rem] items-center gap-3 text-sm">
          <span className="text-muted">{d.rating} star{d.rating > 1 ? "s" : ""}</span>
          <span className="h-3 rounded-r-[4px] bg-line-2">
            <span className="block h-3 rounded-r-[4px]" style={{ width: `${(d.count / max) * 100}%`, background: SERIES[0] }} />
          </span>
          <span className="text-right font-bold tabular">{d.count}</span>
        </li>
      ))}
    </ul>
  );
}
