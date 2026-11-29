/**
 * WhatsApp bot — a small state machine per phone number:
 *
 *   IDLE --JOIN code--> CHOOSE_SERVICE --tap--> ASK_FIELDS (one by one) --> CONFIRM --yes--> token issued
 *   Any time: STATUS · CANCEL · LATE · REJOIN · HELP.  After service: FEEDBACK (1–5).
 *
 * Interactive buttons / lists are used wherever possible so customers tap instead of type.
 */
import { prisma, type Token } from "@tokenflow/db";
import { buildAnswersValidator, fieldsSchemaSchema, normalizePhone, normalizeShortCode, type FieldDef } from "@tokenflow/shared";
import { getBotState, setBotState, type BotState } from "./bot-state";
import { core } from "./context";
import { DomainError } from "./errors";
import type { InboundMessage, OutgoingMessage } from "./messaging/types";
import { applyAction, joinQueue, leaveFeedback } from "./queue";
import { getBranchSnapshot, getPublicTokenStatus } from "./snapshot";

type Reply = Omit<OutgoingMessage, "to">;

const HELP: Reply = {
  text:
    "👋 Hi! I'm the virtual queue assistant.\n\n" +
    "• To join a queue, scan the QR code at the entrance (or send *JOIN* followed by the branch code, e.g. JOIN BR-7KQ2).\n" +
    "• *STATUS* — see your place in the queue\n" +
    "• *LATE* — running late? move back a few places\n" +
    "• *CANCEL* — leave the queue",
};

const CODE_RE = /^(?:JOIN\s*)?(BR[\s-]?[A-Z0-9]{4,6})$/;

export async function handleInbound(msg: InboundMessage): Promise<void> {
  const phone = normalizePhone(msg.from, core().defaultCountryCode);
  if (!phone) return;
  const send = (r: Reply) => core().messaging.send({ to: phone, ...r });

  try {
    const reply = await route(phone, msg);
    for (const r of reply) await send(r);
  } catch (err) {
    if (err instanceof DomainError) {
      await send({ text: `⚠️ ${err.message}` });
      return;
    }
    core().logger.error({ err, from: phone }, "bot failed");
    await send({ text: "Sorry, something went wrong on our side. Please try again in a moment." });
    throw err;
  }
}

async function route(phone: string, msg: InboundMessage): Promise<Reply[]> {
  const text = (msg.text ?? "").trim();
  const upper = text.toUpperCase().replace(/\s+/g, " ");
  const id = msg.replyId ?? "";
  const state = await getBotState(phone);

  // ---- Global commands (work in any state) ----
  const code = upper.match(CODE_RE);
  if (code) return startJoin(phone, code[1]!);
  if (id === "cmd:status" || upper === "STATUS") return status(phone);
  if (id === "cmd:cancel" || upper === "CANCEL" || upper === "STOP") return cancel(phone);
  if (id === "cmd:late" || upper === "LATE") return late(phone);
  if (id === "cmd:rejoin" || upper === "REJOIN") return rejoin(phone);
  if (["HI", "HELLO", "HELP", "MENU", "START"].includes(upper)) {
    await setBotState(phone, { step: "IDLE" });
    return [HELP];
  }
  if (id.startsWith("rate:") || (state.step === "FEEDBACK" && /^[1-5]$/.test(text))) {
    if (state.step !== "FEEDBACK") return [{ text: "Thanks! There's no visit waiting for a rating right now." }];
    const rating = Number(id ? id.slice(5) : text);
    await leaveFeedback(state.tokenId, rating);
    await setBotState(phone, { step: "IDLE" });
    return [{ text: rating >= 4 ? "Thank you for the rating! 🙏 We're glad you had a good visit." : "Thank you for the feedback 🙏 We'll use it to do better." }];
  }

  // ---- Stateful steps ----
  switch (state.step) {
    case "CHOOSE_SERVICE":
      return chooseService(phone, state, id, text, msg.profileName ?? null);
    case "ASK_FIELDS":
      return answerField(phone, state, id, text, msg.profileName ?? null);
    case "CONFIRM":
      return confirm(phone, state, id, upper, msg.profileName ?? null);
    case "CHOOSE_TOKEN":
      return chooseToken(phone, state, id);
    default:
      return [HELP];
  }
}

// ---------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------

async function startJoin(phone: string, rawCode: string): Promise<Reply[]> {
  const branch = await prisma.branch.findUnique({
    where: { shortCode: normalizeShortCode(rawCode) },
    include: { org: { select: { name: true } } },
  });
  if (!branch) return [{ text: "Hmm, I couldn't find that code. Please scan the QR code at the entrance again." }];
  if (!branch.isOpen) return [{ text: `Sorry, *${branch.name}* isn't taking new tokens right now.` }];

  const snapshot = await getBranchSnapshot(branch.id);
  const services = snapshot?.services ?? [];
  if (services.length === 0) return [{ text: `Sorry, no queues are open at *${branch.name}* right now.` }];

  const welcome = `Welcome to *${branch.org.name}* — ${branch.name}! 👋`;
  if (services.length === 1) {
    const [only] = await beginService(phone, branch.id, services[0]!.id, null);
    return [{ text: `${welcome}\n\n${only!.text}`, buttons: only!.buttons, list: only!.list }];
  }

  await setBotState(phone, { step: "CHOOSE_SERVICE", branchId: branch.id });
  const describe = (s: (typeof services)[number]) =>
    s.waitingCount === 0 ? "no wait" : `${s.waitingCount} waiting, ${s.newJoinerEstimate?.label ?? "counters closed"}`;
  if (services.length <= 3) {
    return [
      {
        text: `${welcome}\n\nChoose a service:\n${services.map((s) => `• *${s.name}* — ${describe(s)}`).join("\n")}`,
        buttons: services.map((s) => ({ id: `svc:${s.id}`, title: s.name })),
      },
    ];
  }
  return [
    {
      text: `${welcome}\n\nWhich service do you need?`,
      list: { button: "Choose service", rows: services.slice(0, 10).map((s) => ({ id: `svc:${s.id}`, title: s.name, description: describe(s) })) },
    },
  ];
}

async function chooseService(phone: string, state: Extract<BotState, { step: "CHOOSE_SERVICE" }>, id: string, text: string, profileName: string | null) {
  const services = await prisma.service.findMany({
    where: { branchId: state.branchId, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const chosen = id.startsWith("svc:")
    ? services.find((s) => s.id === id.slice(4))
    : services[Number(text) - 1] ?? services.find((s) => s.name.toLowerCase() === text.toLowerCase());
  if (!chosen) {
    return [{ text: "Please tap one of the services above.", buttons: services.slice(0, 3).map((s) => ({ id: `svc:${s.id}`, title: s.name })) }];
  }
  return beginService(phone, state.branchId, chosen.id, profileName);
}

function fieldsOf(schema: unknown): FieldDef[] {
  const parsed = fieldsSchemaSchema.safeParse(schema);
  return parsed.success ? parsed.data : [];
}

async function beginService(phone: string, branchId: string, serviceId: string, profileName: string | null): Promise<Reply[]> {
  return askNext(phone, { step: "ASK_FIELDS", branchId, serviceId, index: 0, answers: {} }, profileName);
}

async function askNext(phone: string, state: Extract<BotState, { step: "ASK_FIELDS" }>, profileName: string | null): Promise<Reply[]> {
  const service = await prisma.service.findUniqueOrThrow({ where: { id: state.serviceId } });
  const fields = fieldsOf(service.fieldsSchema);
  let index = state.index;
  // Phone fields are answered automatically: we already know the WhatsApp number.
  while (index < fields.length && fields[index]!.type === "phone") {
    state.answers[fields[index]!.key] = phone;
    index++;
  }
  if (index >= fields.length) {
    const next: BotState = { step: "CONFIRM", branchId: state.branchId, serviceId: state.serviceId, answers: state.answers };
    await setBotState(phone, next);
    const summary = fields
      .filter((f) => f.type !== "phone" && state.answers[f.key] !== undefined)
      .map((f) => `• ${f.label}: ${String(state.answers[f.key])}`)
      .join("\n");
    return [
      {
        text: `Join the *${service.name}* queue?${summary ? `\n\n${summary}` : ""}`,
        buttons: [
          { id: "confirm:yes", title: "Join queue" },
          { id: "confirm:no", title: "Cancel" },
        ],
      },
    ];
  }

  const f = fields[index]!;
  await setBotState(phone, { ...state, index });
  const optional = f.required ? "" : " _(optional)_";
  const skip = f.required ? [] : [{ id: "skip", title: "Skip" }];

  if (f.type === "select" && f.options?.length) {
    if (f.options.length + skip.length <= 3) {
      return [{ text: `${f.label}?${optional}`, buttons: [...f.options.map((o, i) => ({ id: `opt:${i}`, title: o })), ...skip] }];
    }
    return [
      {
        text: `${f.label}?${optional}`,
        list: { button: "Choose", rows: [...f.options.map((o, i) => ({ id: `opt:${i}`, title: o })), ...skip.map((s) => ({ ...s }))] },
      },
    ];
  }
  if (f.key === "name" && profileName) {
    return [{ text: `${f.label}?${optional}`, buttons: [{ id: "opt:__profile", title: profileName.slice(0, 20) }, ...skip] }];
  }
  return [{ text: `${f.label}?${optional}${f.type === "number" ? " (send a number)" : ""}`, buttons: skip.length ? skip : undefined }];
}

async function answerField(phone: string, state: Extract<BotState, { step: "ASK_FIELDS" }>, id: string, text: string, profileName: string | null) {
  const service = await prisma.service.findUniqueOrThrow({ where: { id: state.serviceId } });
  const f = fieldsOf(service.fieldsSchema)[state.index];
  if (!f) return askNext(phone, state, profileName);

  if (id === "skip" && !f.required) {
    return askNext(phone, { ...state, index: state.index + 1 }, profileName);
  }
  let value: unknown = text;
  if (id === "opt:__profile" && profileName) value = profileName;
  else if (id.startsWith("opt:") && f.options) value = f.options[Number(id.slice(4))];
  else if (f.type === "select" && f.options) {
    value = f.options.find((o) => o.toLowerCase() === text.toLowerCase()) ?? f.options[Number(text) - 1] ?? text;
  }

  const check = buildAnswersValidator([{ ...f, required: true }]).safeParse({ [f.key]: value });
  if (!check.success) {
    const again = await askNext(phone, state, profileName);
    return [{ text: `That doesn't look right for “${f.label}”.${f.min !== undefined && f.max !== undefined ? ` Please send a number from ${f.min} to ${f.max}.` : ""}` }, ...again];
  }
  return askNext(phone, { ...state, index: state.index + 1, answers: { ...state.answers, ...check.data } }, profileName);
}

async function confirm(phone: string, state: Extract<BotState, { step: "CONFIRM" }>, id: string, upper: string, profileName: string | null): Promise<Reply[]> {
  if (id === "confirm:no" || upper === "NO") {
    await setBotState(phone, { step: "IDLE" });
    return [{ text: "Okay, not joined. Scan the QR code again whenever you're ready." }];
  }
  if (id !== "confirm:yes" && !["YES", "Y", "OK", "JOIN"].includes(upper)) {
    return [{ text: "Tap *Join queue* to get your token.", buttons: [{ id: "confirm:yes", title: "Join queue" }, { id: "confirm:no", title: "Cancel" }] }];
  }
  await setBotState(phone, { step: "IDLE" });
  const name = typeof state.answers.name === "string" ? state.answers.name : profileName;
  const { token, created } = await joinQueue({
    serviceId: state.serviceId,
    channel: "WHATSAPP",
    phone,
    name,
    fields: state.answers,
    actor: { type: "CUSTOMER" },
  });
  if (!created) {
    const s = await getPublicTokenStatus(token.publicSlug);
    return [{ text: `You're already in this queue with token *${token.displayCode}*${s?.position ? ` — number ${s.position}` : ""}.`, buttons: [{ id: "cmd:status", title: "Status" }] }];
  }
  // The "you're in the queue" message is sent by the JOINED notification.
  return [];
}

// ---------------------------------------------------------------------------
// Commands on existing tokens
// ---------------------------------------------------------------------------

async function tokensFor(phone: string, statuses: Token["status"][]) {
  return prisma.token.findMany({
    where: { customer: { phone }, status: { in: statuses } },
    include: { service: { select: { name: true } }, branch: { select: { name: true } } },
    orderBy: { joinedAt: "asc" },
  });
}

async function status(phone: string): Promise<Reply[]> {
  const tokens = await tokensFor(phone, ["WAITING", "CALLED", "SERVING", "SKIPPED"]);
  if (tokens.length === 0) return [{ text: "You're not in any queue right now. Scan the QR code at the entrance to join." }];
  const lines: string[] = [];
  for (const t of tokens) {
    const s = await getPublicTokenStatus(t.publicSlug);
    if (!s) continue;
    const where = `*${t.displayCode}* · ${t.service.name} @ ${t.branch.name}`;
    if (t.status === "WAITING") {
      lines.push(`${where}\nPosition ${s.position} · ${s.ahead} ahead${s.estimate ? ` · ${s.estimate.label}` : ""}\n${core().webPublicUrl}/t/${t.publicSlug}`);
    } else if (t.status === "CALLED") lines.push(`${where}\n🔔 Called — please go to *${s.counterName}* now.`);
    else if (t.status === "SERVING") lines.push(`${where}\nBeing served at ${s.counterName}.`);
    else lines.push(`${where}\nOn hold — please speak to the staff.`);
  }
  return [{ text: lines.join("\n\n") }];
}

async function cancel(phone: string): Promise<Reply[]> {
  const tokens = await tokensFor(phone, ["WAITING", "CALLED", "SKIPPED"]);
  if (tokens.length === 0) return [{ text: "You don't have a token to cancel." }];
  if (tokens.length === 1) {
    await applyAction(tokens[0]!.id, "cancel", { type: "CUSTOMER", id: tokens[0]!.customerId });
    return []; // CANCELLED notification confirms it
  }
  await setBotState(phone, { step: "CHOOSE_TOKEN", purpose: "cancel", tokenIds: tokens.map((t) => t.id) });
  return [{ text: "Which token do you want to cancel?", list: { button: "Choose token", rows: tokens.map((t) => ({ id: `tok:${t.id}`, title: t.displayCode, description: `${t.service.name} @ ${t.branch.name}` })) } }];
}

async function late(phone: string): Promise<Reply[]> {
  const tokens = (await tokensFor(phone, ["WAITING"])).filter((t) => t.lateCount < 1);
  if (tokens.length === 0) return [{ text: "There's no waiting token that can be moved back." }];
  if (tokens.length === 1) {
    await applyAction(tokens[0]!.id, "late", { type: "CUSTOMER", id: tokens[0]!.customerId });
    return [];
  }
  await setBotState(phone, { step: "CHOOSE_TOKEN", purpose: "late", tokenIds: tokens.map((t) => t.id) });
  return [{ text: "Which token are you running late for?", list: { button: "Choose token", rows: tokens.map((t) => ({ id: `tok:${t.id}`, title: t.displayCode, description: `${t.service.name} @ ${t.branch.name}` })) } }];
}

async function rejoin(phone: string): Promise<Reply[]> {
  const tokens = (await tokensFor(phone, ["NO_SHOW"])).filter((t) => t.rejoinCount < 1);
  if (tokens.length === 0) return [{ text: "There's nothing to rejoin. Scan the QR code at the entrance to join a queue." }];
  const latest = tokens[tokens.length - 1]!;
  await applyAction(latest.id, "rejoin", { type: "CUSTOMER", id: latest.customerId });
  return [];
}

async function chooseToken(phone: string, state: Extract<BotState, { step: "CHOOSE_TOKEN" }>, id: string): Promise<Reply[]> {
  const tokenId = id.startsWith("tok:") ? id.slice(4) : "";
  if (!state.tokenIds.includes(tokenId)) return [{ text: "Please choose one of the tokens from the list." }];
  await setBotState(phone, { step: "IDLE" });
  await applyAction(tokenId, state.purpose, { type: "CUSTOMER" });
  return [];
}
