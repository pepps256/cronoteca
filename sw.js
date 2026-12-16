// Cambia questo numero a ogni rilascio: alla prossima apertura il nuovo service worker
// si installa, cancella la cache vecchia e i file aggiornati arrivano agli utenti.
const CACHE_NAME = 'cronoteca-v37';
// piccole informazioni che devono restare tra un rilascio e l'altro (il giorno dell'ultimo promemoria)
const STATE_CACHE = 'cronoteca-stato';
const REMINDER_TAG = 'cronoteca-oggi';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './firebase-config.js',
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
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== STATE_CACHE).map((k) => caches.delete(k)))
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
  const isCode = /\/(app\.js|style\.css|firebase-config\.js|cloud\.js)$/.test(url.pathname);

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

// ---------- promemoria quotidiano ----------
// Senza server niente notifiche push: si usa la sincronizzazione periodica, che c'è solo con
// l'app installata (Chrome su Android). È il browser a decidere quando svegliare l'app, di
// solito una volta al giorno al massimo; qui si evita comunque di avvisare due volte nello stesso giorno.
function pad2(n){ return String(n).padStart(2, '0'); }
async function reminderFacts(){
  try {
    const r = await fetch('./facts.json');
    if (r.ok) return await r.json();
  } catch (e) {}
  const cached = await caches.match('./facts.json', { ignoreSearch: true });
  return cached ? cached.json() : [];
}
async function dailyReminder(force){
  const now = new Date();
  const key = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const state = await caches.open(STATE_CACHE);
  const last = await state.match('./promemoria');
  if (!force && last && (await last.text()) === key) return;
  const facts = (await reminderFacts()).filter((f) => f && f.id && f.title);
  if (!facts.length) return;
  const md = `${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const today = facts.filter((f) => f.day === md);
  const dayNum = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  const fact = today.length ? today[dayNum % today.length] : facts[dayNum % facts.length];
  await self.registration.showNotification(today.length ? `Accadde oggi, nel ${fact.year}` : 'La curiosità di oggi', {
    body: fact.title,
    icon: './icons/icon-192.png',
    tag: REMINDER_TAG,
    lang: 'it',
    data: { url: './?scheda=' + encodeURIComponent(fact.id) },
  });
  await state.put('./promemoria', new Response(key));
}
self.addEventListener('periodicsync', (event) => {
  if (event.tag === REMINDER_TAG) event.waitUntil(dailyReminder(false));
});
self.addEventListener('message', (event) => {
  // prova del promemoria, chiesta dall'app quando lo si accende
  if (event.data === 'promemoria-prova') event.waitUntil(dailyReminder(true));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => 'navigate' in c);
    if (open) return open.navigate(url).then((c) => (c || open).focus());
    return self.clients.openWindow(url);
  }));
});
