/* =========================================================
   MOLDETRACK - service-worker.js
   Estrategia:
   - Navegación (HTML): red primero, caché como respaldo (offline).
   - Estáticos (CSS/JS/iconos): caché primero, actualización en segundo plano.
   ========================================================= */

const CACHE_NAME = 'moldetrack-v3';

const FILES_TO_CACHE = [
  './',
  './index.html',
  './estilos.css',
  './app.js',
  './qr.js',
  './pdf.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(FILES_TO_CACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // HTML / navegación: red primero para servir siempre la versión más reciente.
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(
      fetch(request)
        .then(networkResponse => {
          const copia = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copia));
          return networkResponse;
        })
        .catch(() => caches.match(request).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  // Estáticos: caché primero, con actualización silenciosa del caché.
  event.respondWith(
    caches.match(request).then(cachedResponse => {
      const actualizar = fetch(request)
        .then(networkResponse => {
          if (networkResponse && networkResponse.status === 200) {
            const copia = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copia));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || actualizar;
    })
  );
});
