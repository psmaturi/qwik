/**
 * Browser push notifications (Web Push + VAPID). No third-party account:
 * the browser's own push service (Google, Mozilla, Apple, Microsoft) delivers
 * the message, even when the status page is in the background.
 */
import { sendNotification } from "web-push";
import { prisma, type NotificationType } from "@qwik/db";
import { core } from "./context";

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  requireInteraction?: boolean;
}

/** Sends one push. Throws an error with `statusCode` (404/410 = subscription is gone). */
export interface PushSender {
  send(sub: PushSubscriptionInput, payload: PushPayload, urgency: "normal" | "high"): Promise<void>;
}

export class WebPushSender implements PushSender {
  constructor(private readonly vapid: { publicKey: string; privateKey: string; subject: string }) {}

  async send(sub: PushSubscriptionInput, payload: PushPayload, urgency: "normal" | "high") {
    await sendNotification(sub, JSON.stringify(payload), {
      TTL: 15 * 60, // a "your turn" message older than 15 minutes is useless
      urgency,
      timeout: 10_000,
      vapidDetails: this.vapid,
    });
  }
}

export function createPushSender(env: NodeJS.ProcessEnv): PushSender | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  const subject = env.VAPID_SUBJECT || env.WEB_PUBLIC_URL || "https://localhost";
  return new WebPushSender({
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    // Push services require an https: or mailto: contact.
    subject: /^(https:|mailto:)/.test(subject) ? subject : `https://${subject.replace(/^https?:\/\//, "")}`,
  });
}

/**
 * Only real browser push services may be used as endpoints. The endpoint comes
 * from the client, and the server POSTs to it — without this list a crafted
 * "subscription" could make our server call internal addresses (SSRF).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((re) => re.test(url.hostname));
}

export function renderPush(type: NotificationType, t: { displayCode: string; publicSlug: string; id: string; counterName: string | null; ahead: number | null }): PushPayload | null {
  const url = `/t/${t.publicSlug}`;
  const tag = `token-${t.id}`;
  switch (type) {
    case "ALMOST_TURN":
      return {
        title: `Almost your turn: ${t.displayCode}`,
        body: t.ahead === 0 ? "You're next. Please come back to the waiting area." : `${t.ahead ?? "A few"} ahead of you. Please come back to the waiting area.`,
        url,
        tag,
      };
    case "CALLED":
      return { title: `It's your turn: ${t.displayCode}`, body: `Please go to ${t.counterName ?? "the counter"} now.`, url, tag, requireInteraction: true };
    case "RECALLED":
      return { title: `Reminder: ${t.displayCode}`, body: `${t.counterName ?? "The counter"} is waiting for you. Please come now.`, url, tag, requireInteraction: true };
    case "NO_SHOW":
      return { title: `We missed you: ${t.displayCode}`, body: "Tap to rejoin the queue (once, at the back).", url, tag };
    case "CANCELLED":
      return { title: `Token ${t.displayCode} cancelled`, body: "Scan the QR code again any time to rejoin.", url, tag };
    case "COMPLETED":
    case "FEEDBACK_REQUEST":
      return { title: "Thanks for visiting", body: "How was your visit? Tap to rate it.", url, tag };
    default:
      // JOINED / LATE: the customer is looking at the page when these happen.
      return null;
  }
}

/** Push to every browser subscribed to this token. Returns how many were delivered. */
export async function deliverPush(tokenId: string, type: NotificationType): Promise<number> {
  const sender = core().push;
  if (!sender) return 0;
  const token = await prisma.token.findUnique({
    where: { id: tokenId },
    include: { counter: { select: { name: true } }, pushSubscriptions: true },
  });
  if (!token || token.pushSubscriptions.length === 0) return 0;

  let ahead: number | null = null;
  if (type === "ALMOST_TURN") {
    const { getPublicTokenStatus } = await import("./snapshot");
    ahead = (await getPublicTokenStatus(token.publicSlug))?.ahead ?? null;
  }
  const payload = renderPush(type, { id: token.id, displayCode: token.displayCode, publicSlug: token.publicSlug, counterName: token.counter?.name ?? null, ahead });
  if (!payload) return 0;

  const urgency = type === "CALLED" || type === "RECALLED" ? "high" : "normal";
  let sent = 0;
  let lastError: unknown = null;
  for (const s of token.pushSubscriptions) {
    try {
      await sender.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, urgency);
      sent++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        // The browser unsubscribed or the subscription expired: forget it.
        await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
      } else {
        lastError = err;
      }
    }
  }
  await prisma.notification.create({
    data: {
      tokenId,
      channel: "PUSH",
      type,
      attempts: 1,
      status: sent > 0 ? "SENT" : "FAILED",
      sentAt: sent > 0 ? new Date() : null,
      error: sent > 0 ? null : lastError ? String((lastError as Error).message).slice(0, 500) : "no active subscriptions",
    },
  });
  // Transient failure with nothing delivered: let BullMQ retry.
  if (sent === 0 && lastError) throw lastError;
  return sent;
}

export async function savePushSubscription(tokenId: string, sub: PushSubscriptionInput, userAgent?: string | null) {
  return prisma.pushSubscription.upsert({
    where: { tokenId_endpoint: { tokenId, endpoint: sub.endpoint } },
    update: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    create: { tokenId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null },
  });
}
