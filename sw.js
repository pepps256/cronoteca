// Cambia questo numero a ogni rilascio: alla prossima apertura il nuovo service worker
// si installa, cancella la cache vecchia e i file aggiornati arrivano agli utenti.
const CACHE_NAME = 'cronoteca-v29';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './facts.json',
  './map/world.svg',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './fonts/fraunces-latin-ext.woff2',
  './fonts/fraunces-latin.woff2',
  './fonts/lora-italic-latin-ext.woff2',
  './fonts/lora-italic-latin.woff2',
  './fonts/lora-latin-ext.woff2',
  './fonts/lora-latin.woff2',
  './fonts/plexmono-400-latin-ext.woff2',
  './fonts/plexmono-400-latin.woff2',
  './fonts/plexmono-500-latin-ext.woff2',
  './fonts/plexmono-500-latin.woff2',
  './fonts/plexmono-600-latin-ext.woff2',
  './fonts/plexmono-600-latin.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function putInCache(request, response){
  if (response && response.ok){
    const copy = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Wikipedia e altre richieste esterne passano dritte, mai dalla cache

  const isPage = request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');
  const isData = url.pathname.endsWith('.json') && !url.pathname.endsWith('manifest.json');
  // stile e codice dell'app vanno sempre insieme alla pagina: mai una pagina nuova con il codice vecchio
  const isCode = /\/(app\.js|style\.css)$/.test(url.pathname);

  if (isPage || isData || isCode){
    // network-first per l'HTML, il suo CSS e JS e per facts.json: se c'è rete arrivano sempre l'ultima
    // versione dell'app e le curiosità aggiornate, la copia in cache serve solo offline
    event.respondWith(
      // la pagina si salva sempre con l'indirizzo senza parametri: i link alle singole schede
      // (?scheda=f-123) non devono riempire la cache di copie della stessa pagina
      fetch(request)
        .then((response) => putInCache(isPage ? new Request(url.origin + url.pathname) : request, response))
        .catch(() => caches.match(request, { ignoreSearch: true })
          .then((cached) => cached || (isPage ? caches.match('./index.html') : Response.error())))
    );
    return;
  }

  // cache-first per il resto (icone, manifest), aggiornando la cache quando passa dalla rete
  event.respondWith(
    caches.match(request).then((cached) =>
      cached || fetch(request).then((response) => putInCache(request, response))
    )
  );
});
