// FitMundi — service worker das notificações (copiar p/ a raiz do site
// como /sw.js, ou juntar ao service worker que o site já tiver).
// Recebe o aviso de cadastro novo e abre o FitMundi ao tocar.
"use strict";

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* texto puro */ }
  const title = data.title || "FitMundi — novo cadastro";
  const options = {
    body: data.body || "Uma nova pessoa se cadastrou e aguarda aprovação.",
    tag: data.tag || "fitmundi-cadastro",
    data: { url: data.url || "https://usefitmundi.com.br" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) ||
    "https://usefitmundi.com.br";
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true })
    .then((list) => {
      for (const client of list)
        if ("focus" in client) { client.navigate(url); return client.focus(); }
      return clients.openWindow(url);
    }));
});
