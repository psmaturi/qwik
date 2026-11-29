/**
 * Wait-time estimation.
 *
 * MVP formula:  wait = (people_ahead / open_counters) * avg_service_time
 * Improved:     wait = (people_ahead * avg + remaining time of people being served now) / open_counters
 *   - avg comes from a moving average of recent real service times (see movingAverage)
 *   - only counters that are OPEN and serve this service count
 *   - shown as a friendly range ("15–25 min") instead of a false-precision number
 */
export interface EstimateInput {
  /** People ahead of this customer in the same service. */
  ahead: number;
  /** OPEN counters that serve this service (and fit the party, for restaurants). */
  servers: number;
  /** Average service time in seconds. */
  avgServiceSec: number;
  /** Remaining seconds for each customer currently CALLED / SERVING at those counters. */
  inProgressRemainingSec?: number[];
}

export interface Estimate {
  sec: number;
  lowSec: number;
  highSec: number;
  label: string;
}

const LOW_FACTOR = 0.75;
const HIGH_FACTOR = 1.3;

export function estimateWait(input: EstimateInput): Estimate | null {
  const servers = Math.floor(input.servers);
  if (servers <= 0) return null; // nobody is serving: no honest estimate
  const ahead = Math.max(0, input.ahead);
  const avg = Math.max(1, input.avgServiceSec);
  const busy = (input.inProgressRemainingSec ?? []).reduce((s, r) => s + Math.max(0, r), 0);
  const sec = Math.round((ahead * avg + busy) / servers);
  const lowSec = Math.round(sec * LOW_FACTOR);
  const highSec = Math.round(sec * HIGH_FACTOR);
  return { sec, lowSec, highSec, label: formatWait(sec, lowSec, highSec) };
}

/** "Less than 5 min", "about 10 min", "15–25 min", "about 1 h 10 min". */
export function formatWait(sec: number, lowSec = sec, highSec = sec): string {
  const min = sec / 60;
  if (min < 5) return "less than 5 min";
  const r5 = (m: number) => Math.max(5, Math.round(m / 5) * 5);
  if (min >= 60) {
    const total = r5(min);
    const h = Math.floor(total / 60);
    const m = total % 60;
    return `about ${h} h${m ? ` ${m} min` : ""}`;
  }
  const lo = r5(lowSec / 60);
  const hi = r5(highSec / 60);
  return lo === hi ? `about ${lo} min` : `${lo}–${hi} min`;
}

/**
 * Moving average of recent service durations (seconds), ignoring outliers
 * (accidental clicks < 15 s, forgotten "done" > 4 h). Falls back when there's
 * too little data.
 */
export function movingAverage(durationsSec: number[], fallbackSec: number, minSamples = 3): number {
  const clean = durationsSec.filter((d) => d >= 15 && d <= 4 * 3600);
  if (clean.length < minSamples) return fallbackSec;
  return Math.round(clean.reduce((s, d) => s + d, 0) / clean.length);
}

/** Remaining time for someone already at a counter. CALLED (not started) counts as a full service. */
export function remainingSec(avgServiceSec: number, servedAt: Date | null, now = new Date()): number {
  if (!servedAt) return avgServiceSec;
  const elapsed = (now.getTime() - servedAt.getTime()) / 1000;
  // Never claim 0: if they're over time, assume a little more is left.
  return Math.max(avgServiceSec * 0.1, avgServiceSec - elapsed);
}
