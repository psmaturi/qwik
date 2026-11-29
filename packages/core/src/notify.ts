/**
 * Customer notifications: render the message for a token event and send it
 * through the configured MessagingProvider. Called by the worker (with BullMQ
 * retries + backoff); every attempt is tracked in the notifications table.
 */
import { prisma, type NotificationType } from "@tokenflow/db";
import { core } from "./context";
import type { OutgoingMessage } from "./messaging/types";
import { setBotState } from "./bot-state";
import { getPublicTokenStatus } from "./snapshot";

export const statusUrl = (slug: string) => `${core().webPublicUrl}/t/${slug}`;

export const RATING_ROWS = [
  { id: "rate:5", title: "⭐⭐⭐⭐⭐ Excellent" },
  { id: "rate:4", title: "⭐⭐⭐⭐ Good" },
  { id: "rate:3", title: "⭐⭐⭐ Okay" },
  { id: "rate:2", title: "⭐⭐ Poor" },
  { id: "rate:1", title: "⭐ Bad" },
];

export async function renderNotification(tokenId: string, type: NotificationType): Promise<OutgoingMessage | null> {
  const token = await prisma.token.findUnique({
    where: { id: tokenId },
    include: { customer: true, counter: { select: { name: true } }, service: { select: { name: true } }, branch: { select: { name: true } } },
  });
  const phone = token?.customer?.phone;
  if (!token || !phone) return null;

  const code = `*${token.displayCode}*`;
  const link = statusUrl(token.publicSlug);
  const counter = token.counter?.name ?? "the counter";

  switch (type) {
    case "JOINED": {
      const s = await getPublicTokenStatus(token.publicSlug);
      const pos = s?.position ? `Position: ${s.position} · ${s.ahead} ahead\n` : "";
      const wait = s?.estimate ? `Estimated wait: ${s.estimate.label}\n` : "";
      return {
        to: phone,
        text:
          `✅ You're in the queue at *${token.branch.name}*\n\n` +
          `Token: ${code} (${token.service.name})\n${pos}${wait}\n` +
          `Live status: ${link}\n\n` +
          `Reply *STATUS* anytime, *LATE* if you're running late, or *CANCEL* to leave the queue.`,
        buttons: [
          { id: "cmd:status", title: "Status" },
          { id: "cmd:late", title: "Running late" },
          { id: "cmd:cancel", title: "Cancel" },
        ],
      };
    }
    case "ALMOST_TURN": {
      const s = await getPublicTokenStatus(token.publicSlug);
      const ahead = s?.ahead ?? 0;
      return {
        to: phone,
        text: `⏳ Almost your turn! Token ${code} — ${ahead === 0 ? "you're next" : `${ahead} ahead of you`}.\nPlease come back to the waiting area.`,
      };
    }
    case "CALLED":
      return { to: phone, text: `🔔 Token ${code} — please go to *${counter}* now.` };
    case "RECALLED":
      return { to: phone, text: `🔔 Reminder: token ${code} — *${counter}* is waiting for you. Please come now.` };
    case "NO_SHOW":
      return {
        to: phone,
        text: `We called token ${code} but couldn't find you.\nYou can rejoin once, at the back of the queue.`,
        buttons: [{ id: "cmd:rejoin", title: "Rejoin queue" }],
      };
    case "CANCELLED":
      return { to: phone, text: `Your token ${code} has been cancelled. Scan the QR code again anytime to rejoin.` };
    case "LATE": {
      const s = await getPublicTokenStatus(token.publicSlug);
      return {
        to: phone,
        text: `No problem — we've moved token ${code} back a little.${s?.position ? ` You're now number ${s.position}.` : ""}`,
      };
    }
    case "COMPLETED":
    case "FEEDBACK_REQUEST":
      return {
        to: phone,
        text: `Thanks for visiting *${token.branch.name}*! How was your experience?`,
        list: { button: "Rate visit", rows: RATING_ROWS },
      };
    default:
      return null;
  }
}

/** Sends one notification. Throws on (retryable) failure so BullMQ retries it. */
export async function deliverNotification(tokenId: string, type: NotificationType, notificationId?: string): Promise<string | null> {
  const msg = await renderNotification(tokenId, type);
  if (!msg) return null;

  const row = notificationId
    ? await prisma.notification.update({ where: { id: notificationId }, data: { attempts: { increment: 1 } } })
    : await prisma.notification.create({ data: { tokenId, channel: "WHATSAPP", type, attempts: 1 } });

  try {
    const { providerMessageId } = await core().messaging.send(msg);
    await prisma.notification.update({
      where: { id: row.id },
      data: { status: "SENT", providerMessageId, sentAt: new Date(), error: null },
    });
    if (type === "COMPLETED" || type === "FEEDBACK_REQUEST") {
      await setBotState(msg.to, { step: "FEEDBACK", tokenId });
    }
    return row.id;
  } catch (err) {
    await prisma.notification.update({ where: { id: row.id }, data: { error: String((err as Error).message).slice(0, 500) } });
    (err as Error & { notificationId?: string }).notificationId = row.id;
    throw err;
  }
}

export async function markNotificationFailed(notificationId: string, error: string) {
  await prisma.notification.update({ where: { id: notificationId }, data: { status: "FAILED", error: error.slice(0, 500) } });
}

/** Delivery receipts from the provider (sent → delivered → read / failed). */
export async function applyDeliveryStatus(providerMessageId: string, status: "sent" | "delivered" | "read" | "failed", error?: string | null) {
  const map = { sent: "SENT", delivered: "DELIVERED", read: "READ", failed: "FAILED" } as const;
  await prisma.notification.updateMany({
    where: { providerMessageId },
    data: { status: map[status], ...(error ? { error: error.slice(0, 500) } : {}) },
  });
}
