"use client";

import { api } from "./api";

export type PushState = "unsupported" | "ios-needs-install" | "disabled-on-server" | "denied" | "off" | "on";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

let keyCache: Promise<string | null> | null = null;
const serverKey = () => (keyCache ??= api<{ publicKey: string }>("/public/push/key", { auth: false }).then((r) => r.publicKey).catch(() => null));

async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

/** Current state for this token on this browser. */
export async function getPushState(slug: string): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !isStandalone() ? "ios-needs-install" : "unsupported";
  if (!(await serverKey())) return "disabled-on-server";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub && localStorage.getItem(`tf:push:${slug}`) === sub.endpoint ? "on" : "off";
}

/** Ask permission, subscribe this browser, and register it for the token. */
export async function enablePush(slug: string): Promise<PushState> {
  const key = await serverKey();
  if (!key) return "disabled-on-server";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await api(`/public/t/${slug}/push`, { method: "POST", auth: false, body: { endpoint: json.endpoint, keys: json.keys } });
  localStorage.setItem(`tf:push:${slug}`, json.endpoint);
  return "on";
}

/** Stop notifications for this token (the browser subscription stays for other tokens). */
export async function disablePush(slug: string): Promise<PushState> {
  const endpoint = localStorage.getItem(`tf:push:${slug}`);
  if (endpoint) await api(`/public/t/${slug}/push`, { method: "DELETE", auth: false, body: { endpoint } }).catch(() => {});
  localStorage.removeItem(`tf:push:${slug}`);
  return "off";
}
