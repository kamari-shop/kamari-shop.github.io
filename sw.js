"use strict";

// Cache desactivada a petición del proyecto para evitar contenido viejo/bug en dispositivos.
// Este SW se autoelimina y limpia caches existentes.

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.map(key => caches.delete(key))))
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll({ type: "window", includeUncontrolled: true }))
      .then(clients => { clients.forEach(client => client.navigate(client.url)); })
  );
});

self.addEventListener("fetch", () => {
  // Sin interceptación: dejar que el navegador maneje la red normalmente.
});
