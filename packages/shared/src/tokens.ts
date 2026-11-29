/**
 * Token lifecycle (state machine). The server validates every transition
 * against this table; the UI uses it to decide which buttons to show.
 *
 *   WAITING --call--> CALLED --start--> SERVING --complete--> COMPLETED
 *      |  ^             |  \--recall (stays CALLED)
 *      |  |             +--no-show--> NO_SHOW --rejoin (once)--> WAITING
 *      |  +--restore-- SKIPPED <--skip-- (WAITING | CALLED)
 *      +--cancel--> CANCELLED  (also from CALLED / SKIPPED)
 *      +--late (stays WAITING, moves back a few places, once)
 */
export const TOKEN_STATUSES = ["WAITING", "CALLED", "SERVING", "COMPLETED", "CANCELLED", "NO_SHOW", "SKIPPED"] as const;
export type TokenStatusKey = (typeof TOKEN_STATUSES)[number];

/** Statuses that occupy a place in the queue (mirrors the partial unique index). */
export const ACTIVE_STATUSES: readonly TokenStatusKey[] = ["WAITING", "CALLED", "SERVING"];
export const FINAL_STATUSES: readonly TokenStatusKey[] = ["COMPLETED", "CANCELLED"];

export type TokenAction = "call" | "recall" | "start" | "complete" | "noShow" | "skip" | "restore" | "cancel" | "rejoin" | "late";

export const ACTIONS: Record<TokenAction, { from: readonly TokenStatusKey[]; to: TokenStatusKey }> = {
  call: { from: ["WAITING"], to: "CALLED" },
  recall: { from: ["CALLED"], to: "CALLED" },
  start: { from: ["CALLED"], to: "SERVING" },
  complete: { from: ["SERVING"], to: "COMPLETED" },
  noShow: { from: ["CALLED"], to: "NO_SHOW" },
  skip: { from: ["WAITING", "CALLED"], to: "SKIPPED" },
  restore: { from: ["SKIPPED"], to: "WAITING" },
  cancel: { from: ["WAITING", "CALLED", "SKIPPED"], to: "CANCELLED" },
  rejoin: { from: ["NO_SHOW"], to: "WAITING" },
  late: { from: ["WAITING"], to: "WAITING" },
};

export const MAX_REJOINS = 1;
export const MAX_LATE = 1;
export const LATE_MOVE_BACK_PLACES = 3;

export function canApply(action: TokenAction, status: TokenStatusKey): boolean {
  return ACTIONS[action].from.includes(status);
}

/** Actions available from a status (for rendering buttons). */
export function actionsFor(status: TokenStatusKey): TokenAction[] {
  return (Object.keys(ACTIONS) as TokenAction[]).filter((a) => canApply(a, status));
}
