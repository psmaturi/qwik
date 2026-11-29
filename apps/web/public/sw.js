/* Qwik service worker: shows queue notifications sent by the server (Web Push). */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Qwik", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Qwik";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag || "qwik",
      renotify: true,
      requireInteraction: Boolean(data.requireInteraction),
      icon: "/icon.svg",
      badge: "/icon.svg",
      vibrate: data.requireInteraction ? [300, 150, 300, 150, 600] : [200],
      data: { url: data.url || "/" },
    }),
  );
});

// Tap → focus the open status page if there is one, otherwise open it.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url === target && "focus" in w) return w.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
