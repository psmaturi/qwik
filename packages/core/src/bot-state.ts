import { core } from "./context";

/**
 * Per-phone conversation state, kept in Redis with an expiry so a
 * half-finished conversation doesn't linger forever.
 */
export type BotState =
  | { step: "IDLE" }
  | { step: "CHOOSE_SERVICE"; branchId: string }
  | { step: "ASK_FIELDS"; branchId: string; serviceId: string; index: number; answers: Record<string, unknown> }
  | { step: "CONFIRM"; branchId: string; serviceId: string; answers: Record<string, unknown> }
  | { step: "CHOOSE_TOKEN"; purpose: "cancel" | "late"; tokenIds: string[] }
  | { step: "FEEDBACK"; tokenId: string };

const TTL_SEC = 30 * 60;
const FEEDBACK_TTL_SEC = 24 * 3600;
const key = (phone: string) => `tf:bot:${phone.replace(/\D/g, "")}`;

export async function getBotState(phone: string): Promise<BotState> {
  const raw = await core().redis.get(key(phone));
  return raw ? (JSON.parse(raw) as BotState) : { step: "IDLE" };
}

export async function setBotState(phone: string, state: BotState) {
  if (state.step === "IDLE") {
    await core().redis.del(key(phone));
    return;
  }
  await core().redis.set(key(phone), JSON.stringify(state), "EX", state.step === "FEEDBACK" ? FEEDBACK_TTL_SEC : TTL_SEC);
}
