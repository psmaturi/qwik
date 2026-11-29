/**
 * Queue engine (write side). Every state change:
 *   1. runs in a DB transaction with row locks,
 *   2. is validated against the token state machine,
 *   3. is recorded in token_events (audit trail + analytics),
 *   4. then (after commit) broadcasts, notifies and schedules timers.
 */
import {
  Prisma,
  prisma,
  type ActorType,
  type Channel,
  type NotificationType,
  type Service,
  type Token,
} from "@qwik/db";
import {
  ACTIONS,
  LATE_MOVE_BACK_PLACES,
  MAX_LATE,
  MAX_REJOINS,
  buildAnswersValidator,
  canApply,
  fieldsSchemaSchema,
  formatDisplayCode,
  generatePublicSlug,
  normalizePhone,
  type TokenAction,
} from "@qwik/shared";
import { z } from "zod";
import { afterChange, suppressAlmostTurn } from "./broadcast";
import { core } from "./context";
import { localDateString } from "./dates";
import { DomainError, domainNotFound } from "./errors";
import { enqueueNotification, scheduleNoShow } from "./jobs";
import { getPublicTokenStatus, waitingOrder } from "./snapshot";
import { expireStaleTokens } from "./timers";

export interface Actor {
  type: ActorType;
  id?: string | null;
}

type Tx = Prisma.TransactionClient;

const ACTIVE = ["WAITING", "CALLED", "SERVING"] as const;

function isUniqueViolation(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

// ---------------------------------------------------------------------------
// Join
// ---------------------------------------------------------------------------

export interface JoinInput {
  serviceId: string;
  channel: Channel;
  phone?: string | null;
  name?: string | null;
  language?: string;
  fields?: Record<string, unknown>;
  /** Staff only: 0 normal, >0 priority (senior / emergency / VIP). */
  priority?: number;
  actor: Actor;
  /** Staff may add walk-ins even when the branch is marked closed. */
  allowClosed?: boolean;
}

export interface JoinResult {
  token: Token;
  created: boolean;
}

export async function joinQueue(input: JoinInput): Promise<JoinResult> {
  const service = await prisma.service.findUnique({ where: { id: input.serviceId }, include: { branch: true } });
  if (!service) throw domainNotFound("Service");
  const { branch } = service;
  if (!service.isActive) throw new DomainError(409, "SERVICE_INACTIVE", `"${service.name}" is not accepting people right now`);
  if (!branch.isOpen && !input.allowClosed) throw new DomainError(409, "BRANCH_CLOSED", `${branch.name} is not taking new tokens right now`);

  // Validate the answers against the service's own custom fields.
  const defs = fieldsSchemaSchema.safeParse(service.fieldsSchema);
  const parsed = buildAnswersValidator(defs.success ? defs.data : []).safeParse(input.fields ?? {});
  if (!parsed.success) {
    throw new DomainError(400, "VALIDATION_ERROR", "Please check your details", z.flattenError(parsed.error));
  }
  const answers = parsed.data as Record<string, unknown>;
  const partySize = typeof answers.partySize === "number" ? answers.partySize : 1;
  const name = (input.name ?? (typeof answers.name === "string" ? answers.name : null))?.trim() || null;

  let phone: string | null = null;
  if (input.phone) {
    phone = normalizePhone(input.phone, core().defaultCountryCode);
    if (!phone) throw new DomainError(400, "INVALID_PHONE", "That phone number doesn't look right");
  }

  const customer = phone
    ? await prisma.customer.upsert({
        where: { phone },
        update: { ...(name ? { name } : {}), ...(input.language ? { language: input.language } : {}) },
        create: { phone, name, language: input.language ?? "en" },
      })
    : await prisma.customer.create({ data: { name, language: input.language ?? "en" } });

  const existing = await prisma.token.findFirst({
    where: { customerId: customer.id, serviceId: service.id, status: { in: [...ACTIVE] } },
  });
  if (existing) return { token: existing, created: false };

  if (service.maxQueue) {
    const waiting = await prisma.token.count({ where: { serviceId: service.id, status: "WAITING" } });
    if (waiting >= service.maxQueue) throw new DomainError(409, "QUEUE_FULL", `"${service.name}" is full right now. Please try again later.`);
  }

  const day = localDateString(branch.timezone);
  // First join of a new local day: close tokens left over from earlier days first.
  const counterToday = await prisma.dailyCounter.findUnique({
    where: { serviceId_date: { serviceId: service.id, date: new Date(`${day}T00:00:00.000Z`) } },
    select: { lastNumber: true },
  });
  if (!counterToday) await expireStaleTokens(branch.id);

  let token: Token;
  try {
    token = await prisma.$transaction(async (tx) => {
      // Atomic per-service, per-day number: concurrent joins can never get the same number.
      const [row] = await tx.$queryRaw<{ lastNumber: number }[]>`
        INSERT INTO daily_counters ("serviceId", "date", "lastNumber")
        VALUES (${service.id}, ${day}::date, 1)
        ON CONFLICT ("serviceId", "date") DO UPDATE SET "lastNumber" = daily_counters."lastNumber" + 1
        RETURNING "lastNumber"`;
      const number = row!.lastNumber;
      const created = await tx.token.create({
        data: {
          orgId: service.orgId,
          branchId: service.branchId,
          serviceId: service.id,
          customerId: customer.id,
          serviceDate: new Date(`${day}T00:00:00.000Z`),
          number,
          displayCode: formatDisplayCode(service.prefix, number),
          priority: Math.max(0, input.priority ?? 0),
          partySize,
          fields: answers as Prisma.InputJsonValue,
          channel: input.channel,
          publicSlug: generatePublicSlug(),
        },
      });
      await tx.tokenEvent.create({
        data: {
          tokenId: created.id,
          toStatus: "WAITING",
          actorType: input.actor.type,
          actorId: input.actor.id ?? null,
          meta: { action: "join", channel: input.channel },
        },
      });
      return created;
    });
  } catch (err) {
    // Lost a race with a duplicate join (e.g. a re-delivered webhook): return the winner's token.
    if (isUniqueViolation(err)) {
      const winner = await prisma.token.findFirst({
        where: { customerId: customer.id, serviceId: service.id, status: { in: [...ACTIVE] } },
      });
      if (winner) return { token: winner, created: false };
    }
    throw err;
  }

  // Store the estimate given at join time (to measure estimate accuracy later).
  const status = await getPublicTokenStatus(token.publicSlug);
  if (status?.estimate) {
    token = await prisma.token.update({ where: { id: token.id }, data: { estWaitSec: status.estimate.sec } });
  }
  if (status && status.ahead !== null && status.ahead <= branch.almostTurnThreshold) await suppressAlmostTurn(token.id);

  await afterChange(branch.id);
  if (token.channel === "WHATSAPP") await enqueueNotification(token.id, "JOINED", token.version, { whatsapp: true });
  return { token, created: true };
}

// ---------------------------------------------------------------------------
// Call next (atomic)
// ---------------------------------------------------------------------------

interface Candidate {
  id: string;
  priority: number;
  joinedAt: Date;
}

/**
 * Choose the next token for one service, locking exactly that row.
 * FOR UPDATE SKIP LOCKED: two counters calling at the same moment lock
 * different rows, so nobody is ever called twice.
 */
async function pickForService(tx: Tx, service: Service, capacity: number): Promise<Candidate | null> {
  if (service.strategy === "CAPACITY_MATCH") {
    // Earliest group that fits the free table; groups passed over too often go first.
    const rows = await tx.$queryRaw<Candidate[]>`
      SELECT id, priority, "joinedAt" FROM tokens
      WHERE "serviceId" = ${service.id} AND status = 'WAITING' AND "partySize" <= ${capacity}
      ORDER BY ("passOverCount" >= ${service.maxPassOver}) DESC, "joinedAt" ASC, number ASC
      LIMIT 1 FOR UPDATE SKIP LOCKED`;
    return rows[0] ?? null;
  }

  if (service.strategy === "PRIORITY") {
    // Fairness: after `priorityBurst` priority tokens in a row, serve one normal token.
    const recent = await tx.$queryRaw<{ priority: number }[]>`
      SELECT priority FROM tokens
      WHERE "serviceId" = ${service.id} AND "calledAt" IS NOT NULL
      ORDER BY "calledAt" DESC LIMIT ${service.priorityBurst}`;
    const forceNormal = recent.length === service.priorityBurst && recent.every((r) => r.priority > 0);
    if (forceNormal) {
      const normal = await tx.$queryRaw<Candidate[]>`
        SELECT id, priority, "joinedAt" FROM tokens
        WHERE "serviceId" = ${service.id} AND status = 'WAITING' AND priority = 0
        ORDER BY "joinedAt" ASC, number ASC
        LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (normal[0]) return normal[0];
    }
    const rows = await tx.$queryRaw<Candidate[]>`
      SELECT id, priority, "joinedAt" FROM tokens
      WHERE "serviceId" = ${service.id} AND status = 'WAITING'
      ORDER BY priority DESC, "joinedAt" ASC, number ASC
      LIMIT 1 FOR UPDATE SKIP LOCKED`;
    return rows[0] ?? null;
  }

  const rows = await tx.$queryRaw<Candidate[]>`
    SELECT id, priority, "joinedAt" FROM tokens
    WHERE "serviceId" = ${service.id} AND status = 'WAITING'
    ORDER BY "joinedAt" ASC, number ASC
    LIMIT 1 FOR UPDATE SKIP LOCKED`;
  return rows[0] ?? null;
}

/** Lock the counter row so two "call next" clicks on the SAME counter serialize. */
async function lockOpenIdleCounter(tx: Tx, counterId: string) {
  const [counter] = await tx.$queryRaw<{ id: string; status: string; capacity: number; branchId: string; name: string }[]>`
    SELECT id, status::text AS status, capacity, "branchId", name FROM counters WHERE id = ${counterId} FOR UPDATE`;
  if (!counter) throw domainNotFound("Counter");
  if (counter.status !== "OPEN") throw new DomainError(409, "COUNTER_NOT_OPEN", `${counter.name} is ${counter.status.toLowerCase()}. Open it first.`);
  const busy = await tx.token.findFirst({
    where: { counterId, status: { in: ["CALLED", "SERVING"] } },
    select: { displayCode: true, status: true },
  });
  if (busy) {
    throw new DomainError(409, "COUNTER_BUSY", `${busy.displayCode} is still ${busy.status.toLowerCase()} at ${counter.name}. Finish it first.`);
  }
  return counter;
}

async function markCalled(tx: Tx, tokenId: string, counterId: string, actor: Actor, extra: Prisma.InputJsonValue = {}) {
  const updated = await tx.token.update({
    where: { id: tokenId },
    data: { status: "CALLED", counterId, calledAt: new Date(), version: { increment: 1 } },
    include: { counter: { select: { name: true } } },
  });
  await tx.tokenEvent.create({
    data: {
      tokenId,
      fromStatus: "WAITING",
      toStatus: "CALLED",
      actorType: actor.type,
      actorId: actor.id ?? null,
      counterId,
      meta: { action: "call", ...(extra as object) },
    },
  });
  return updated;
}

async function afterCalled(token: Token & { counter: { name: string } | null }, recall = false) {
  const branch = await prisma.branch.findUnique({ where: { id: token.branchId }, select: { noShowGraceSec: true } });
  await afterChange(token.branchId, {
    called: { displayCode: token.displayCode, counterName: token.counter?.name ?? "", recall },
  });
  await enqueueNotification(token.id, recall ? "RECALLED" : "CALLED", token.version, { whatsapp: token.channel === "WHATSAPP" });
  await scheduleNoShow(token.id, token.version, branch?.noShowGraceSec ?? 300);
}

/** Returns the called token, or null when nobody is waiting for this counter's services. */
export async function callNext(counterId: string, actor: Actor) {
  const called = await prisma.$transaction(async (tx) => {
    const counter = await lockOpenIdleCounter(tx, counterId);
    const links = await tx.counterService.findMany({
      where: { counterId, service: { isActive: true } },
      include: { service: true },
    });

    const picks: (Candidate & { service: Service })[] = [];
    for (const { service } of links) {
      const p = await pickForService(tx, service, counter.capacity);
      if (p) picks.push({ ...p, service });
    }
    if (picks.length === 0) return null;

    // Across services: priority tokens first, then whoever has waited longest.
    picks.sort((a, b) => Number(b.priority > 0) - Number(a.priority > 0) || new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime());
    const chosen = picks[0]!;

    if (chosen.service.strategy === "CAPACITY_MATCH") {
      // Groups that were ahead but too big for this table were "passed over".
      await tx.$executeRaw`
        UPDATE tokens SET "passOverCount" = "passOverCount" + 1
        WHERE "serviceId" = ${chosen.service.id} AND status = 'WAITING'
          AND "joinedAt" < ${chosen.joinedAt} AND "partySize" > ${counter.capacity}`;
    }
    return markCalled(tx, chosen.id, counterId, actor, { strategy: chosen.service.strategy });
  });

  if (called) await afterCalled(called);
  return called;
}

/** Staff picks a specific waiting token for their counter. */
export async function callToken(tokenId: string, counterId: string, actor: Actor) {
  const called = await prisma.$transaction(async (tx) => {
    await lockOpenIdleCounter(tx, counterId);
    const [row] = await tx.$queryRaw<{ id: string; status: string; serviceId: string }[]>`
      SELECT id, status::text AS status, "serviceId" FROM tokens WHERE id = ${tokenId} FOR UPDATE`;
    if (!row) throw domainNotFound("Token");
    if (row.status !== "WAITING") throw new DomainError(409, "INVALID_TRANSITION", `This token is ${row.status.toLowerCase()}, not waiting`);
    const serves = await tx.counterService.findUnique({ where: { counterId_serviceId: { counterId, serviceId: row.serviceId } } });
    if (!serves) throw new DomainError(409, "WRONG_COUNTER", "This counter doesn't serve that queue");
    return markCalled(tx, tokenId, counterId, actor, { picked: true });
  });
  await afterCalled(called);
  return called;
}

// ---------------------------------------------------------------------------
// Other transitions
// ---------------------------------------------------------------------------

const ACTION_LABEL: Record<TokenAction, string> = {
  call: "call",
  recall: "recall",
  start: "start serving",
  complete: "complete",
  noShow: "mark as no-show",
  skip: "skip",
  restore: "restore",
  cancel: "cancel",
  rejoin: "rejoin",
  late: "move back",
};

const NOTIFY_ON: Partial<Record<TokenAction, NotificationType>> = {
  noShow: "NO_SHOW",
  cancel: "CANCELLED",
  complete: "COMPLETED",
  rejoin: "JOINED",
  late: "LATE",
};

export type TransitionAction = Exclude<TokenAction, "call">;

export async function applyAction(tokenId: string, action: TransitionAction, actor: Actor, opts: { reason?: string } = {}) {
  const spec = ACTIONS[action];
  let result: { token: Token & { counter: { name: string } | null }; moved?: number };
  try {
    result = await prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM tokens WHERE id = ${tokenId} FOR UPDATE`;
      if (!locked) throw domainNotFound("Token");
      const t = await tx.token.findUniqueOrThrow({ where: { id: tokenId }, include: { service: true } });
      if (!canApply(action, t.status)) {
        throw new DomainError(409, "INVALID_TRANSITION", `Can't ${ACTION_LABEL[action]} a token that is ${t.status.toLowerCase().replace("_", "-")}`);
      }

      const now = new Date();
      const data: Prisma.TokenUpdateInput = { status: spec.to, version: { increment: 1 } };
      let moved: number | undefined;

      switch (action) {
        case "recall":
          break;
        case "start":
          data.servedAt = now;
          break;
        case "complete":
          data.completedAt = now;
          break;
        case "noShow":
          break;
        case "skip":
          // Keeps joinedAt, so "restore" puts them back in their original place.
          data.counter = { disconnect: true };
          data.calledAt = null;
          break;
        case "restore":
          data.counter = { disconnect: true };
          data.calledAt = null;
          break;
        case "cancel":
          data.cancelledAt = now;
          break;
        case "rejoin":
          if (t.rejoinCount >= MAX_REJOINS) throw new DomainError(409, "REJOIN_LIMIT", "You can rejoin only once");
          data.rejoinCount = { increment: 1 };
          data.joinedAt = now; // back of the queue
          data.calledAt = null;
          data.counter = { disconnect: true };
          break;
        case "late": {
          if (t.lateCount >= MAX_LATE) throw new DomainError(409, "LATE_LIMIT", "You've already used “running late” for this token");
          const waiting = await tx.token.findMany({
            where: { serviceId: t.serviceId, status: "WAITING" },
            orderBy: waitingOrder(t.service.strategy),
            select: { id: true, joinedAt: true, priority: true },
          });
          const idx = waiting.findIndex((w) => w.id === t.id);
          const target = Math.min(idx + LATE_MOVE_BACK_PLACES, waiting.length - 1);
          moved = Math.max(0, target - idx);
          if (moved > 0) {
            data.joinedAt = new Date(waiting[target]!.joinedAt.getTime() + 1);
            // Moving behind a lower-priority token would be pointless; drop to their class.
            data.priority = Math.min(t.priority, waiting[target]!.priority);
          }
          data.lateCount = { increment: 1 };
          break;
        }
      }

      const updated = await tx.token.update({ where: { id: tokenId }, data, include: { counter: { select: { name: true } } } });
      await tx.tokenEvent.create({
        data: {
          tokenId,
          fromStatus: t.status,
          toStatus: spec.to,
          actorType: actor.type,
          actorId: actor.id ?? null,
          counterId: t.counterId,
          meta: { action, ...(opts.reason ? { reason: opts.reason } : {}), ...(moved !== undefined ? { moved } : {}) },
        },
      });
      return { token: updated, moved };
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new DomainError(409, "ALREADY_IN_QUEUE", "This customer already has another active token in this queue");
    }
    throw err;
  }

  const { token } = result;
  if (action === "recall") {
    await afterCalled(token, true);
  } else {
    await afterChange(token.branchId, { changedTokens: [{ id: token.id, slug: token.publicSlug }] });
    const notify = NOTIFY_ON[action];
    // Customers who act themselves on WhatsApp get the confirmation through this same message.
    if (notify) {
      // Customers acting on their own page don't need a push about it; WhatsApp still confirms (the bot's reply).
      const selfService = actor.type === "CUSTOMER";
      if (!selfService || token.channel === "WHATSAPP") {
        await enqueueNotification(token.id, notify, token.version, { whatsapp: token.channel === "WHATSAPP", push: !selfService });
      }
    }
  }
  return result;
}

export async function setPriority(tokenId: string, priority: number, actor: Actor) {
  const token = await prisma.$transaction(async (tx) => {
    const t = await tx.token.findUnique({ where: { id: tokenId } });
    if (!t) throw domainNotFound("Token");
    if (t.status !== "WAITING") throw new DomainError(409, "INVALID_TRANSITION", "Priority can only be changed while waiting");
    const updated = await tx.token.update({ where: { id: tokenId }, data: { priority, version: { increment: 1 } } });
    await tx.tokenEvent.create({
      data: { tokenId, fromStatus: "WAITING", toStatus: "WAITING", actorType: actor.type, actorId: actor.id ?? null, meta: { action: "priority", priority } },
    });
    return updated;
  });
  await afterChange(token.branchId);
  return token;
}

/** Feedback after service (1–5). One per token. */
export async function leaveFeedback(tokenId: string, rating: number, comment?: string | null) {
  const token = await prisma.token.findUnique({ where: { id: tokenId }, select: { status: true } });
  if (!token) throw domainNotFound("Token");
  if (token.status !== "COMPLETED") throw new DomainError(409, "NOT_COMPLETED", "You can rate a visit after it's completed");
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new DomainError(400, "VALIDATION_ERROR", "Rating must be 1–5");
  try {
    return await prisma.feedback.create({ data: { tokenId, rating, comment: comment?.slice(0, 1000) ?? null } });
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError(409, "ALREADY_RATED", "Thanks — you've already rated this visit");
    throw err;
  }
}
