// Il nome della cache è un'impronta dei file dell'app: lo riscrive scripts/sw_version.py (e su main
// la GitHub Action «Versione della cache»), così a ogni rilascio il nuovo service worker si installa,
// cancella la cache vecchia e i file aggiornati arrivano agli utenti. Non va cambiato a mano.
const CACHE_NAME = 'cronoteca-5b3a0b47e8';
// piccole informazioni che devono restare tra un rilascio e l'altro (il giorno dell'ultimo promemoria)
const STATE_CACHE = 'cronoteca-stato';
const REMINDER_TAG = 'cronoteca-oggi';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './js/core.js',
  './js/feed.js',
  './js/share.js',
  './js/settings.js',
  './js/passport.js',
  './js/games.js',
  './js/explore.js',
  './js/account.js',
  './js/main.js',
  './firebase-config.js',
  './manifest.json',
  './facts.json',
  './glossary.json',
  './map/world.svg',
  './widgets/oggi-template.json',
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
  const isCode = /\/(js\/[^/]+\.js|style\.css|firebase-config\.js|cloud\.js|i18n\/en\.js)$/.test(url.pathname);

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
// la lingua scelta nell'app (l'app la scrive in STATE_CACHE a ogni avvio): promemoria e widget la seguono
async function appLang(){
  try {
    const saved = await (await caches.open(STATE_CACHE)).match('./lingua');
    if (saved && (await saved.text()) === 'en') return 'en';
  } catch (e) {}
  return 'it';
}
const SW_TEXT = {
  it: { today: (y) => `Accadde oggi, nel ${y}`, daily: 'La curiosità di oggi', open: 'Apri in Cronoteca', more: "Un'altra" },
  en: { today: (y) => `On this day, in ${y}`, daily: "Today's curiosity", open: 'Open in Cronoteca', more: 'Another one' },
};
async function reminderFacts(lang){
  const file = lang === 'en' ? './facts.en.json' : './facts.json';
  try {
    const r = await fetch(file);
    if (r.ok) return await r.json();
  } catch (e) {}
  const cached = await caches.match(file, { ignoreSearch: true });
  return cached ? cached.json() : [];
}
// La curiosità del giorno: una di quelle accadute oggi (giorno e mese), se ce ne sono, altrimenti
// una qualsiasi; uguale per tutto il giorno. shift > 0 passa alle successive («Un'altra» nel widget).
function factOfDay(facts, now, shift){
  const md = `${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const today = facts.filter((f) => f.day === md);
  const dayNum = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  // con le curiosità di oggi esaurite, «Un'altra» passa a quelle degli altri giorni
  if (today.length && shift < today.length) return { fact: today[(dayNum + shift) % today.length], today: true };
  return { fact: facts[(dayNum + shift) % facts.length], today: false };
}
async function dailyReminder(force){
  const now = new Date();
  const key = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const state = await caches.open(STATE_CACHE);
  const last = await state.match('./promemoria');
  if (!force && last && (await last.text()) === key) return;
  const lang = await appLang();
  const t = SW_TEXT[lang];
  const facts = (await reminderFacts(lang)).filter((f) => f && f.id && f.title);
  if (!facts.length) return;
  const { fact, today } = factOfDay(facts, now, 0);
  await self.registration.showNotification(today ? t.today(fact.year) : t.daily, {
    body: fact.title,
    icon: './icons/icon-192.png',
    tag: REMINDER_TAG,
    lang,
    data: { url: './?scheda=' + encodeURIComponent(fact.id) },
  });
  await state.put('./promemoria', new Response(key));
}
self.addEventListener('periodicsync', (event) => {
  if (event.tag === REMINDER_TAG) event.waitUntil(dailyReminder(false));
  if (event.tag === WIDGET_TAG) event.waitUntil(renderWidget(0));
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

// ---------- widget di Windows 11 ----------
// Nel pannello dei widget di Windows 11 (Win + W) l'app installata da Edge può mostrare
// «La curiosità di oggi»: è descritto nel campo widgets di manifest.json, con il modello
// Adaptive Card in widgets/oggi-template.json. Qui si riempiono i dati e si aggiornano.
// Dove i widget non esistono (Android, iPhone, Chrome) self.widgets manca e non succede niente.
const WIDGET_TAG = 'cronoteca-widget-oggi';
function clip(text, max){
  const s = String(text || '');
  return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : s;
}
async function widgetShift(next){
  const state = await caches.open(STATE_CACHE);
  const now = new Date();
  const key = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const saved = await state.match('./widget');
  let shift = 0;
  if (saved){
    const [day, n] = (await saved.text()).split('|');
    if (day === key) shift = Number(n) || 0;
  }
  if (next) shift += 1;
  await state.put('./widget', new Response(`${key}|${shift}`));
  return shift;
}
async function renderWidget(next){
  if (!self.widgets) return;
  const widget = await self.widgets.getByTag(WIDGET_TAG);
  if (!widget) return;
  const lang = await appLang();
  const t = SW_TEXT[lang];
  const facts = (await reminderFacts(lang)).filter((f) => f && f.id && f.title);
  if (!facts.length) return;
  const { fact, today } = factOfDay(facts, new Date(), await widgetShift(next));
  const data = {
    label: today ? t.today(fact.year) : `${t.daily} · ${fact.year}`,
    openLabel: t.open,
    moreLabel: t.more,
    title: fact.title,
    text: clip(fact.text, 260),
    id: fact.id,
  };
  // senza rete il modello viene dalla cache (è tra i file dell'app)
  const res = await fetch(widget.definition.msAcTemplate).catch(() => null);
  const template = await ((res && res.ok) ? res : await caches.match('./widgets/oggi-template.json')).text();
  await self.widgets.updateByTag(WIDGET_TAG, { template, data: JSON.stringify(data) });
}
self.addEventListener('widgetinstall', (event) => {
  event.waitUntil((async () => {
    const sync = self.registration.periodicSync;
    if (sync){
      const tags = await sync.getTags();
      if (!tags.includes(WIDGET_TAG)) await sync.register(WIDGET_TAG, { minInterval: (event.widget.definition.update || 21600) * 1000 });
    }
    await renderWidget(false);
  })());
});
self.addEventListener('widgetresume', (event) => { event.waitUntil(renderWidget(false)); });
self.addEventListener('widgetuninstall', (event) => {
  const sync = self.registration.periodicSync;
  if (sync && event.widget.instances.length <= 1) event.waitUntil(sync.unregister(WIDGET_TAG));
});
self.addEventListener('widgetclick', (event) => {
  if (event.action === 'altra'){
    event.waitUntil(renderWidget(true));
    return;
  }
  if (event.action === 'apri'){
    event.waitUntil((async () => {
      const facts = (await reminderFacts(await appLang())).filter((f) => f && f.id && f.title);
      const shift = await widgetShift(false);
      const fact = facts.length ? factOfDay(facts, new Date(), shift).fact : null;
      const url = new URL(fact ? './?scheda=' + encodeURIComponent(fact.id) : './', self.registration.scope).href;
      return self.clients.openWindow(url);
    })());
  }
});
