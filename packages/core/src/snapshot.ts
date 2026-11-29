/**
 * Read model of a branch's live queue. One snapshot feeds the staff dashboard,
 * the TV display and every customer status page, so they always agree.
 * Positions are computed here from the ordered WAITING list, never stored.
 */
import { Prisma, prisma, type ServingStrategy, type TokenStatus } from "@tokenflow/db";
import { estimateWait, maskName, maskPhone, movingAverage, remainingSec, type Estimate } from "@tokenflow/shared";
import { serviceDateFor } from "./dates";
import { core } from "./context";

export interface SnapshotToken {
  id: string;
  slug: string;
  displayCode: string;
  number: number;
  status: TokenStatus;
  serviceId: string;
  priority: number;
  partySize: number;
  name: string | null;
  phoneMasked: string | null;
  fields: Prisma.JsonValue;
  channel: string;
  joinedAt: Date;
  calledAt: Date | null;
  servedAt: Date | null;
  counterId: string | null;
  counterName: string | null;
  rejoinCount: number;
  lateCount: number;
  position: number | null;
  ahead: number | null;
  estimate: Estimate | null;
  version: number;
}

export interface SnapshotService {
  id: string;
  name: string;
  description: string | null;
  prefix: string;
  strategy: ServingStrategy;
  avgServiceSec: number;
  openCounters: number;
  waitingCount: number;
  /** Estimate for someone joining right now. */
  newJoinerEstimate: Estimate | null;
  fieldsSchema: Prisma.JsonValue;
  maxQueue: number | null;
  tokens: SnapshotToken[];
}

export interface SnapshotCounter {
  id: string;
  name: string;
  status: string;
  capacity: number;
  serviceIds: string[];
  current: SnapshotToken | null;
}

export interface BranchSnapshot {
  version: number;
  generatedAt: string;
  branch: {
    id: string;
    orgId: string;
    orgName: string;
    name: string;
    address: string | null;
    shortCode: string;
    isOpen: boolean;
    timezone: string;
    almostTurnThreshold: number;
    noShowGraceSec: number;
  };
  services: SnapshotService[];
  counters: SnapshotCounter[];
  /** SKIPPED / NO_SHOW tokens from today, so staff can restore them. */
  parked: SnapshotToken[];
  /** Last few finished tokens today (staff "recent" list). */
  recent: SnapshotToken[];
}

export function waitingOrder(strategy: ServingStrategy): Prisma.TokenOrderByWithRelationInput[] {
  return strategy === "PRIORITY"
    ? [{ priority: "desc" }, { joinedAt: "asc" }, { number: "asc" }]
    : [{ joinedAt: "asc" }, { number: "asc" }];
}

function sortWaiting(tokens: SnapshotToken[], strategy: ServingStrategy) {
  return [...tokens].sort((a, b) => {
    if (strategy === "PRIORITY" && a.priority !== b.priority) return b.priority - a.priority;
    return a.joinedAt.getTime() - b.joinedAt.getTime() || a.number - b.number;
  });
}

/** Moving average of the last 20 real service durations per service. */
export async function serviceAverages(services: { id: string; avgServiceSec: number }[]): Promise<Map<string, number>> {
  const result = new Map(services.map((s) => [s.id, s.avgServiceSec]));
  if (services.length === 0) return result;
  const rows = await prisma.$queryRaw<{ serviceId: string; d: number }[]>`
    SELECT "serviceId", EXTRACT(EPOCH FROM ("completedAt" - "servedAt"))::float8 AS d
    FROM (
      SELECT "serviceId", "completedAt", "servedAt",
             ROW_NUMBER() OVER (PARTITION BY "serviceId" ORDER BY "completedAt" DESC) AS rn
      FROM tokens
      WHERE "serviceId" IN (${Prisma.join(services.map((s) => s.id))})
        AND status = 'COMPLETED' AND "servedAt" IS NOT NULL AND "completedAt" IS NOT NULL
    ) x
    WHERE rn <= 20`;
  const byService = new Map<string, number[]>();
  for (const r of rows) byService.set(r.serviceId, [...(byService.get(r.serviceId) ?? []), Number(r.d)]);
  for (const s of services) result.set(s.id, movingAverage(byService.get(s.id) ?? [], s.avgServiceSec));
  return result;
}

const tokenSelect = {
  id: true,
  publicSlug: true,
  displayCode: true,
  number: true,
  status: true,
  serviceId: true,
  priority: true,
  partySize: true,
  fields: true,
  channel: true,
  joinedAt: true,
  calledAt: true,
  servedAt: true,
  completedAt: true,
  cancelledAt: true,
  counterId: true,
  rejoinCount: true,
  lateCount: true,
  version: true,
  customer: { select: { name: true, phone: true } },
  counter: { select: { name: true } },
} satisfies Prisma.TokenSelect;

type TokenRow = Prisma.TokenGetPayload<{ select: typeof tokenSelect }>;

function toSnapshotToken(t: TokenRow): SnapshotToken {
  return {
    id: t.id,
    slug: t.publicSlug,
    displayCode: t.displayCode,
    number: t.number,
    status: t.status,
    serviceId: t.serviceId,
    priority: t.priority,
    partySize: t.partySize,
    name: t.customer?.name ?? null,
    phoneMasked: maskPhone(t.customer?.phone),
    fields: t.fields,
    channel: t.channel,
    joinedAt: t.joinedAt,
    calledAt: t.calledAt,
    servedAt: t.servedAt,
    counterId: t.counterId,
    counterName: t.counter?.name ?? null,
    rejoinCount: t.rejoinCount,
    lateCount: t.lateCount,
    position: null,
    ahead: null,
    estimate: null,
    version: t.version,
  };
}

export async function currentVersion(branchId: string): Promise<number> {
  const v = await core().redis.get(`tf:v:branch:${branchId}`);
  return v ? Number(v) : 0;
}

export async function bumpVersion(branchId: string): Promise<number> {
  return core().redis.incr(`tf:v:branch:${branchId}`);
}

export async function getBranchSnapshot(branchId: string, version?: number): Promise<BranchSnapshot | null> {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    include: {
      org: { select: { name: true } },
      services: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      counters: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { services: { select: { serviceId: true } } } },
    },
  });
  if (!branch) return null;

  const today = serviceDateFor(branch.timezone);
  const [rows, recentRows, averages, ver] = await Promise.all([
    prisma.token.findMany({
      where: {
        branchId,
        OR: [
          { status: { in: ["WAITING", "CALLED", "SERVING"] } },
          { status: { in: ["SKIPPED", "NO_SHOW"] }, serviceDate: today },
        ],
      },
      select: tokenSelect,
      orderBy: [{ joinedAt: "asc" }, { number: "asc" }],
    }),
    prisma.token.findMany({
      where: { branchId, serviceDate: today, status: { in: ["COMPLETED", "CANCELLED"] } },
      select: tokenSelect,
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
    serviceAverages(branch.services),
    version === undefined ? currentVersion(branchId) : Promise.resolve(version),
  ]);

  const tokens = rows.map(toSnapshotToken);
  const now = new Date();

  const counters: SnapshotCounter[] = branch.counters.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    capacity: c.capacity,
    serviceIds: c.services.map((s) => s.serviceId),
    current: tokens.find((t) => t.counterId === c.id && (t.status === "CALLED" || t.status === "SERVING")) ?? null,
  }));

  const services: SnapshotService[] = branch.services.map((s) => {
    const avg = averages.get(s.id) ?? s.avgServiceSec;
    const open = counters.filter((c) => c.status === "OPEN" && c.serviceIds.includes(s.id));
    const inProgress = tokens
      .filter((t) => t.serviceId === s.id && (t.status === "CALLED" || t.status === "SERVING"))
      .map((t) => remainingSec(avg, t.servedAt, now));
    const waiting = sortWaiting(
      tokens.filter((t) => t.serviceId === s.id && t.status === "WAITING"),
      s.strategy,
    );
    waiting.forEach((t, i) => {
      const servers = s.strategy === "CAPACITY_MATCH" ? open.filter((c) => c.capacity >= t.partySize).length : open.length;
      t.position = i + 1;
      t.ahead = i;
      t.estimate = estimateWait({ ahead: i, servers, avgServiceSec: avg, inProgressRemainingSec: inProgress });
    });
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      prefix: s.prefix,
      strategy: s.strategy,
      avgServiceSec: avg,
      openCounters: open.length,
      waitingCount: waiting.length,
      newJoinerEstimate: estimateWait({ ahead: waiting.length, servers: open.length, avgServiceSec: avg, inProgressRemainingSec: inProgress }),
      fieldsSchema: s.fieldsSchema,
      maxQueue: s.maxQueue,
      tokens: waiting,
    };
  });

  return {
    version: ver,
    generatedAt: now.toISOString(),
    branch: {
      id: branch.id,
      orgId: branch.orgId,
      orgName: branch.org.name,
      name: branch.name,
      address: branch.address,
      shortCode: branch.shortCode,
      isOpen: branch.isOpen,
      timezone: branch.timezone,
      almostTurnThreshold: branch.almostTurnThreshold,
      noShowGraceSec: branch.noShowGraceSec,
    },
    services,
    counters,
    parked: tokens.filter((t) => t.status === "SKIPPED" || t.status === "NO_SHOW"),
    recent: recentRows.map(toSnapshotToken),
  };
}

// ---------- Views derived from a snapshot ----------

/** Staff view: everything except the secret public slugs. */
export function staffView(s: BranchSnapshot) {
  const strip = ({ slug: _slug, ...t }: SnapshotToken) => t;
  return {
    ...s,
    services: s.services.map((svc) => ({ ...svc, tokens: svc.tokens.map(strip) })),
    counters: s.counters.map((c) => ({ ...c, current: c.current ? strip(c.current) : null })),
    parked: s.parked.map(strip),
    recent: s.recent.map(strip),
  };
}

/** TV display: token codes and counter names only — never names or phone numbers. */
export function displayView(s: BranchSnapshot) {
  return {
    version: s.version,
    generatedAt: s.generatedAt,
    branch: { name: s.branch.name, orgName: s.branch.orgName, shortCode: s.branch.shortCode, isOpen: s.branch.isOpen },
    nowServing: s.counters
      .filter((c) => c.current)
      .map((c) => ({
        counterId: c.id,
        counterName: c.name,
        displayCode: c.current!.displayCode,
        status: c.current!.status,
        calledAt: c.current!.calledAt,
      }))
      .sort((a, b) => (b.calledAt?.getTime() ?? 0) - (a.calledAt?.getTime() ?? 0)),
    upNext: s.services.map((svc) => ({
      serviceId: svc.id,
      serviceName: svc.name,
      prefix: svc.prefix,
      waitingCount: svc.waitingCount,
      estimate: svc.newJoinerEstimate,
      codes: svc.tokens.slice(0, 6).map((t) => t.displayCode),
    })),
    counters: s.counters.map((c) => ({ id: c.id, name: c.name, status: c.status })),
  };
}

export type PublicTokenStatus = ReturnType<typeof publicStatusFromSnapshot>;

/** What a customer sees on their status page (and in WhatsApp STATUS replies). */
export function publicStatusFromSnapshot(s: BranchSnapshot, t: SnapshotToken) {
  const service = s.services.find((x) => x.id === t.serviceId);
  const nowServing = s.counters
    .filter((c) => c.current && c.current.serviceId === t.serviceId)
    .map((c) => ({ displayCode: c.current!.displayCode, counterName: c.name }));
  return {
    version: s.version,
    displayCode: t.displayCode,
    status: t.status,
    serviceName: service?.name ?? null,
    branch: { name: s.branch.name, orgName: s.branch.orgName, address: s.branch.address, shortCode: s.branch.shortCode },
    position: t.position,
    ahead: t.ahead,
    estimate: t.estimate,
    counterName: t.counterName,
    joinedAt: t.joinedAt,
    calledAt: t.calledAt,
    nowServing,
    partySize: t.partySize,
    name: maskName(t.name),
    canCancel: ["WAITING", "CALLED", "SKIPPED"].includes(t.status),
    canLate: t.status === "WAITING" && t.lateCount < 1 && (t.ahead ?? 0) >= 0,
    canRejoin: t.status === "NO_SHOW" && t.rejoinCount < 1,
    feedbackGiven: false,
    finished: false,
  };
}

/** Status for any token by its public slug (active ones come from the live snapshot). */
export async function getPublicTokenStatus(slug: string) {
  const token = await prisma.token.findUnique({
    where: { publicSlug: slug },
    select: { ...tokenSelect, branchId: true, feedback: { select: { rating: true } }, service: { select: { name: true } } },
  });
  if (!token) return null;
  const snapshot = await getBranchSnapshot(token.branchId);
  if (!snapshot) return null;
  const live = [...snapshot.services.flatMap((s) => s.tokens), ...snapshot.counters.flatMap((c) => (c.current ? [c.current] : [])), ...snapshot.parked].find(
    (t) => t.id === token.id,
  );
  const base = publicStatusFromSnapshot(snapshot, live ?? toSnapshotToken(token));
  return {
    ...base,
    serviceName: base.serviceName ?? token.service.name,
    feedbackGiven: Boolean(token.feedback),
    finished: token.status === "COMPLETED" || token.status === "CANCELLED",
    canRate: token.status === "COMPLETED" && !token.feedback,
  };
}
