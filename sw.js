"use strict";

const CACHE_NAME = "kamari-shop-v5";
const IMAGE_CACHE_NAME = "kamari-product-images-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./api.js",
  "./config.js",
  "./manifest.webmanifest",
  "./icon/image.jpg"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key !== CACHE_NAME && key !== IMAGE_CACHE_NAME).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    if (event.request.destination !== "image" || !["lh3.googleusercontent.com", "drive.google.com"].includes(url.hostname)) return;
    event.respondWith(caches.open(IMAGE_CACHE_NAME).then(cache => cache.match(event.request)).then(cached => cached || fetch(event.request).then(response => {
      if (response.ok || response.type === "opaque") {
        caches.open(IMAGE_CACHE_NAME).then(cache => cache.put(event.request, response.clone())).catch(error => {
          console.error("No se pudo guardar la imagen en caché.", error);
        });
      }
      return response;
    })));
    return;
  }
  const appFile = /\/(index\.html|app\.js|styles\.css|config\.js|api\.js)$/.test(url.pathname);
  if (event.request.mode === "navigate" || appFile) {
    event.respondWith(fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(error => caches.match(event.request).then(cached => {
      if (cached) return cached;
      throw error;
    })));
    return;
  }
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
    }
    return response;
  })));
});
