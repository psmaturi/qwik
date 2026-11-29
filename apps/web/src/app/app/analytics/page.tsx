"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart, Heatmap, Legend, LineChart, RatingBars, SERIES, SplitBar } from "@/components/charts";
import { Download } from "lucide-react";
import { Button, Empty, Select, Spinner, cx, formatDuration } from "@/components/ui";
import { api, apiBlobUrl } from "@/lib/api";
import type { Branch } from "@/lib/types";

interface Analytics {
  range: { from: string; to: string; timezone: string };
  summary: {
    joined: number;
    completed: number;
    noShows: number;
    cancelled: number;
    active: number;
    noShowRate: number | null;
    avgWaitSec: number | null;
    p90WaitSec: number | null;
    avgServiceSec: number | null;
    estimateErrorSec: number | null;
    estimateSamples: number;
    channels: { whatsapp: number; web: number; staff: number };
  };
  heatmap: { dow: number; hour: number; count: number }[];
  daily: { date: string; joined: number; completed: number; noShows: number; avgWaitSec: number | null; avgServiceSec: number | null }[];
  services: { id: string; name: string; prefix: string; branchName: string; joined: number; completed: number; noShows: number; avgWaitSec: number | null; avgServiceSec: number | null }[];
  ratings: { count: number; average: number | null; distribution: { rating: number; count: number }[] };
}

const RANGES = [
  { key: "1", label: "Today", days: 1 },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
];

const isoDay = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Fill days with no tokens so the trend line doesn't skip them. */
function fillDays(daily: Analytics["daily"], from: string, days: number) {
  const byDate = new Map(daily.map((d) => [d.date, d]));
  const start = new Date(`${from}T00:00:00`);
  return Array.from({ length: days }, (_, i) => {
    const date = isoDay(new Date(start.getTime() + i * 86_400_000));
    return byDate.get(date) ?? { date, joined: 0, completed: 0, noShows: 0, avgWaitSec: null, avgServiceSec: null };
  });
}

export default function AnalyticsPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");
  const [range, setRange] = useState("7");
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [asTable, setAsTable] = useState(false);

  useEffect(() => {
    api<{ branches: Branch[] }>("/branches").then((r) => setBranches(r.branches));
  }, []);

  const days = RANGES.find((r) => r.key === range)!.days;
  const from = isoDay(new Date(Date.now() - (days - 1) * 86_400_000));
  const to = isoDay(new Date());

  useEffect(() => {
    setLoading(true);
    const q = new URLSearchParams({ from, to, ...(branchId ? { branchId } : {}) });
    api<Analytics>(`/analytics?${q}`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [from, to, branchId]);

  async function exportCsv() {
    const q = new URLSearchParams({ from, to, ...(branchId ? { branchId } : {}) });
    const url = await apiBlobUrl(`/analytics/export.csv?${q}`);
    const a = document.createElement("a");
    a.href = url;
    a.download = `qwik-visits-${from}-to-${to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const daily = useMemo(() => (data ? fillDays(data.daily, from, days) : []), [data, from, days]);
  const s = data?.summary;

  return (
    <div className="flex max-w-6xl flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-board text-3xl font-extrabold">Analytics</h1>
          <p className="mt-1 text-muted">How long people wait, how long service takes, and when you're busiest.</p>
        </div>
        {/* Filters: one row above the charts */}
        <div className="flex flex-wrap items-center gap-3">
          {branches.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted">Branch</span>
              <Select className="h-10 w-auto" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <div className="flex rounded-[var(--radius-ctl)] border border-line bg-surface p-1" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                aria-pressed={range === r.key}
                onClick={() => setRange(r.key)}
                className={cx("h-8 cursor-pointer rounded-md px-3 text-sm font-bold", range === r.key ? "bg-ink text-white" : "text-muted hover:text-ink")}
              >
                {r.label}
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => void exportCsv()}>
            <Download className="size-4" aria-hidden />
            Download visits (CSV)
          </Button>
        </div>
      </div>

      {!data || !s ? (
        <Spinner />
      ) : (
        <div className={cx("flex flex-col gap-8 transition-opacity", loading && "opacity-60")}>
          {/* Headline numbers: stat tiles, not charts */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line md:grid-cols-3 xl:grid-cols-6">
            <Stat label="People joined" value={String(s.joined)} note={`${s.active} still in the queue`} />
            <Stat label="Served" value={String(s.completed)} note={`${s.cancelled} cancelled`} />
            <Stat label="No-show rate" value={s.noShowRate === null ? "—" : `${Math.round(s.noShowRate * 100)}%`} note={`${s.noShows} didn't turn up`} />
            <Stat label="Average wait" value={formatDuration(s.avgWaitSec)} note={s.p90WaitSec ? `9 in 10 waited under ${formatDuration(s.p90WaitSec)}` : "From joining to being called"} />
            <Stat label="Average service" value={formatDuration(s.avgServiceSec)} note="From start to done" />
            <Stat
              label="Wait estimate accuracy"
              value={s.estimateErrorSec === null ? "—" : `± ${formatDuration(s.estimateErrorSec)}`}
              note={s.estimateSamples ? `Average miss, over ${s.estimateSamples} visits` : "Needs a few completed visits"}
            />
          </dl>

          {s.joined === 0 ? (
            <Empty title="No visits in this period">Pick a longer date range, or share your QR code to get the first customers in.</Empty>
          ) : (
            <>
              <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-bold">People per day</h2>
                  <div className="flex items-center gap-4">
                    <Legend items={[{ label: "Joined", color: SERIES[0] }, { label: "Served", color: SERIES[1] }]} />
                    <button type="button" onClick={() => setAsTable((v) => !v)} className="cursor-pointer text-sm font-bold text-info hover:underline" aria-pressed={asTable}>
                      {asTable ? "Show chart" : "Show as table"}
                    </button>
                  </div>
                </div>
                <div className="mt-4">
                  {asTable ? (
                    <div className="relative max-h-80 overflow-auto">
                      <table className="w-full text-left text-[15px]">
                        <thead className="sticky top-0 bg-surface text-sm text-muted">
                          <tr>
                            <th scope="col" className="py-2 font-normal">Day</th>
                            <th scope="col" className="py-2 text-right font-normal">Joined</th>
                            <th scope="col" className="py-2 text-right font-normal">Served</th>
                            <th scope="col" className="py-2 text-right font-normal">No-shows</th>
                            <th scope="col" className="py-2 text-right font-normal">Average wait</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-2 tabular">
                          {daily.map((d) => (
                            <tr key={d.date}>
                              <td className="py-2">{new Date(`${d.date}T00:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</td>
                              <td className="py-2 text-right">{d.joined}</td>
                              <td className="py-2 text-right">{d.completed}</td>
                              <td className="py-2 text-right">{d.noShows}</td>
                              <td className="py-2 text-right">{formatDuration(d.avgWaitSec)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <LineChart data={daily} series={[{ key: "joined", label: "Joined" }, { key: "completed", label: "Served" }]} />
                  )}
                </div>
              </section>

              <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
                <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
                  <h2 className="text-lg font-bold">Average wait per day</h2>
                  <p className="text-sm text-muted">Minutes from joining to being called</p>
                  <div className="mt-4">
                    <BarChart data={daily.map((d) => ({ label: d.date, value: d.avgWaitSec === null ? null : d.avgWaitSec / 60 }))} format={(v) => `${Math.round(v)} min average wait`} />
                  </div>
                </section>
                <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
                  <h2 className="text-lg font-bold">Busiest hours</h2>
                  <p className="text-sm text-muted">When people join, in {data.range.timezone.replace("_", " ")} time</p>
                  <div className="mt-4">
                    <Heatmap cells={data.heatmap} />
                  </div>
                </section>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
                <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
                  <h2 className="text-lg font-bold">How people joined</h2>
                  <div className="mt-4">
                    <SplitBar
                      parts={[
                        { label: "WhatsApp", value: s.channels.whatsapp },
                        { label: "Web page", value: s.channels.web },
                        { label: "Added by staff", value: s.channels.staff },
                      ]}
                    />
                  </div>
                </section>
                <section className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-lg font-bold">Ratings</h2>
                    <p className="text-sm text-muted">{data.ratings.count} ratings</p>
                  </div>
                  {data.ratings.count === 0 ? (
                    <p className="mt-4 text-[15px] text-muted">No ratings yet. Customers are asked after each visit.</p>
                  ) : (
                    <div className="mt-4 grid items-center gap-6 sm:grid-cols-[auto_1fr]">
                      <p>
                        <span className="font-board text-5xl font-black">{data.ratings.average?.toFixed(1)}</span>
                        <span className="text-muted"> / 5</span>
                      </p>
                      <RatingBars distribution={data.ratings.distribution} />
                    </div>
                  )}
                </section>
              </div>

              <section className="rounded-[var(--radius-card)] border border-line bg-surface">
                <h2 className="px-5 pt-5 text-lg font-bold">By queue</h2>
                <div className="relative overflow-x-auto">
                  <table className="mt-3 w-full min-w-[640px] text-left text-[15px]">
                    <thead className="border-b border-line text-sm text-muted">
                      <tr>
                        <th scope="col" className="px-5 py-2 font-normal">Queue</th>
                        <th scope="col" className="px-5 py-2 text-right font-normal">Joined</th>
                        <th scope="col" className="px-5 py-2 text-right font-normal">Served</th>
                        <th scope="col" className="px-5 py-2 text-right font-normal">No-shows</th>
                        <th scope="col" className="px-5 py-2 text-right font-normal">Average wait</th>
                        <th scope="col" className="px-5 py-2 text-right font-normal">Average service</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-2 tabular">
                      {data.services.map((x) => (
                        <tr key={x.id}>
                          <th scope="row" className="px-5 py-3 font-bold">
                            {x.name}
                            {!branchId && branches.length > 1 && <span className="block text-sm font-normal text-muted">{x.branchName}</span>}
                          </th>
                          <td className="px-5 py-3 text-right">{x.joined}</td>
                          <td className="px-5 py-3 text-right">{x.completed}</td>
                          <td className="px-5 py-3 text-right">{x.noShows}</td>
                          <td className="px-5 py-3 text-right">{formatDuration(x.avgWaitSec)}</td>
                          <td className="px-5 py-3 text-right">{formatDuration(x.avgServiceSec)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bg-surface px-5 py-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 font-board text-3xl font-extrabold tabular">{value}</dd>
      <dd className="mt-1 text-sm text-muted">{note}</dd>
    </div>
  );
}
