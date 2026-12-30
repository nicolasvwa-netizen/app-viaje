// Guarda la app en el teléfono para que abra sin internet. Cambia VERSION al modificar archivos.
const VERSION = 'luna-v5';
const ARCHIVOS = ['./', 'index.html', 'styles.css', 'fuente-titulos.woff2', 'fuente-texto.woff2', 'app.js', 'parser.js', 'mapa-datos.js', 'mapa.js', 'jszip.min.js', 'pdf.min.mjs', 'pdf.worker.min.mjs', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('luna-') && n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
