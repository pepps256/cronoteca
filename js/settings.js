// js/settings.js — Scheda della curiosità, tema chiaro/scuro, testo, promemoria, preferiti, impostazioni, barra in basso.
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

// ---------- la scheda di una curiosità ----------
// Toccando una curiosità (il testo, la scena o «Apri la scheda») si apre la sua scheda: la scena in
// alto e sotto il testo intero, il luogo, la fonte e le curiosità vicine nel tempo o sullo stesso
// filo, da aprire a loro volta. Aprire la scheda segna la curiosità come visitata nel passaporto.
// linea del tempo: scala logaritmica sugli anni trascorsi, così il Novecento non è schiacciato
const TL_START = -3500;
const TL_SEGMENTS = [[-3500, 476, 'antichita'], [476, 1400, 'medioevo'], [1400, 1600, 'rinascimento'], [1600, 1850, 'moderna'], [1850, NOW_YEAR, 'contemporanea']];
const TL_TICKS = [[-3000, EN ? '3000 BC' : '3000 a.C.'], [1000, '1000'], [1500, '1500'], [1900, '1900'], [NOW_YEAR, EN ? 'today' : 'oggi']];
function timelinePos(year){
  const span = Math.log10(1 + (NOW_YEAR - TL_START) / 10);
  const ago = Math.max(0, NOW_YEAR - Math.max(TL_START, Math.min(NOW_YEAR, year)));
  return (1 - Math.log10(1 + ago / 10) / span) * 100;
}
const journeyEl = document.getElementById('journey');
const jScene = document.getElementById('jScene');
const jStage = document.getElementById('jStage');
const jWhere = document.getElementById('jWhere');
const jClose = document.getElementById('jClose');
let journey = null;
// ---------- tema chiaro / scuro ----------
const THEME_KEY = 'cronoteca-theme';
const LIGHT_QUERY = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
function themeChoice(){
  let c = '';
  try { c = localStorage.getItem(THEME_KEY) || ''; } catch (e) {}
  return c === 'light' || c === 'dark' ? c : 'auto';
}
function applyTheme(){
  const choice = themeChoice();
  const light = choice === 'light' || (choice === 'auto' && !!(LIGHT_QUERY && LIGHT_QUERY.matches));
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = light ? '#F5EFE3' : '#0D0B12';
  document.querySelectorAll('.theme-pick input').forEach(r => { r.checked = r.value === choice; });
  // le scene già disegnate si ridisegnano con il cielo giusto
  if (document.documentElement.dataset.scenesTheme !== document.documentElement.dataset.theme){
    document.documentElement.dataset.scenesTheme = document.documentElement.dataset.theme;
    document.querySelectorAll('.slide .scene').forEach(box => {
      const fact = box.firstElementChild && findFact(box.dataset.id);
      if (fact) box.innerHTML = sceneSvg(fact);
    });
  }
}
function setTheme(choice){
  try {
    if (choice === 'auto') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch (e) {}
  applyTheme();
}
if (LIGHT_QUERY){
  const onSystemTheme = () => { if (themeChoice() === 'auto') applyTheme(); };
  if (LIGHT_QUERY.addEventListener) LIGHT_QUERY.addEventListener('change', onSystemTheme);
  else if (LIGHT_QUERY.addListener) LIGHT_QUERY.addListener(onSystemTheme);
}
document.querySelector('.theme-pick').addEventListener('change', (e) => {
  if (e.target.name === 'theme') setTheme(e.target.value);
});
applyTheme();

// ---------- dimensione del testo, carattere e voce ----------
// Le prime due si applicano già nello script in testa a index.html, prima di disegnare la pagina;
// qui si sincronizzano i controlli delle Impostazioni e si salvano le scelte.
const TEXT_SIZE_KEY = 'cronoteca-text-size';
const FONT_KEY = 'cronoteca-font';
const readableFont = document.getElementById('readableFont');
function applyReading(){
  const root = document.documentElement;
  let size = '', font = '';
  try { size = localStorage.getItem(TEXT_SIZE_KEY) || ''; font = localStorage.getItem(FONT_KEY) || ''; } catch (e) {}
  if (size === 'grande' || size === 'enorme') root.dataset.textSize = size; else { delete root.dataset.textSize; size = 'normale'; }
  if (font === 'leggibile') root.dataset.font = 'leggibile'; else delete root.dataset.font;
  document.querySelectorAll('.text-size-pick input').forEach(r => { r.checked = r.value === size; });
  readableFont.checked = font === 'leggibile';
  // i testi tagliati a tre righe cambiano lunghezza: «Leggi tutto» va ricontrollato
  document.querySelectorAll('#feed .slide').forEach(checkClamp);
}
document.querySelector('.text-size-pick').addEventListener('change', (e) => {
  try {
    if (e.target.value === 'normale') localStorage.removeItem(TEXT_SIZE_KEY);
    else localStorage.setItem(TEXT_SIZE_KEY, e.target.value);
  } catch (err) {}
  applyReading();
});
readableFont.addEventListener('change', () => {
  try {
    if (readableFont.checked) localStorage.setItem(FONT_KEY, 'leggibile');
    else localStorage.removeItem(FONT_KEY);
  } catch (err) {}
  applyReading();
});
applyReading();

// Lingua: si ricarica la pagina, così interfaccia e curiosità cambiano insieme
document.querySelectorAll('.lang-pick input').forEach(r => { r.checked = r.value === LANG; });
document.querySelector('.lang-pick').addEventListener('change', (e) => {
  if (e.target.value === LANG) return;
  try { localStorage.setItem(LANG_KEY, e.target.value); } catch (err) {}
  const url = new URL(location.href);
  url.searchParams.delete('lang');
  location.replace(url.toString());
});

// ---------- promemoria quotidiano ----------
// Niente server, quindi niente notifiche push: dove c'è (app installata, Chrome su Android) si
// chiede al browser una sincronizzazione periodica, e il service worker mostra la curiosità
// del giorno. Altrove si può mettere un evento che si ripete ogni giorno nel calendario.
const REMINDER_KEY = 'cronoteca-reminder';
const REMINDER_TAG = 'cronoteca-oggi';
const reminderToggle = document.getElementById('reminderToggle');
const reminderNote = document.getElementById('reminderNote');
function reminderSupported(){
  return 'serviceWorker' in navigator && 'Notification' in window &&
    typeof ServiceWorkerRegistration !== 'undefined' && 'periodicSync' in ServiceWorkerRegistration.prototype;
}
function reminderOn(){
  try { return localStorage.getItem(REMINDER_KEY) === '1'; } catch (e) { return false; }
}
function setReminderNote(text){ reminderNote.textContent = text; }
function renderReminder(){
  const ok = reminderSupported();
  reminderToggle.disabled = !ok;
  reminderToggle.checked = ok && reminderOn() && Notification.permission === 'granted';
  setReminderNote(!ok
    ? 'Su questo telefono o browser l\'app non può mandare notifiche da sola: funziona solo con l\'app installata, con Chrome su Android. Puoi però mettere il promemoria nel calendario.'
    : reminderToggle.checked
      ? 'Acceso. È il telefono a decidere l\'ora, di solito una volta al giorno quando è in carica o connesso; se usi poco l\'app può saltare qualche giorno.'
      : 'Funziona con l\'app installata sulla schermata Home. L\'ora la sceglie il telefono, non è precisa.');
}
async function enableReminder(){
  if (await Notification.requestPermission() !== 'granted'){
    showToast('Senza il permesso per le notifiche il promemoria non può arrivare');
    return false;
  }
  const reg = await navigator.serviceWorker.ready;
  let allowed = true;
  try {
    const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
    allowed = st.state === 'granted';
  } catch (e) {}
  if (!allowed){
    showToast('Prima installa l\'app sulla schermata Home, poi riaccendi il promemoria');
    return false;
  }
  try { await reg.periodicSync.register(REMINDER_TAG, { minInterval: 24 * 60 * 60 * 1000 }); }
  catch (e) { showToast('Il telefono non ha accettato il promemoria'); return false; }
  try { localStorage.setItem(REMINDER_KEY, '1'); } catch (e) {}
  // un assaggio subito, così si vede com'è
  if (reg.active) reg.active.postMessage('promemoria-prova');
  return true;
}
async function disableReminder(){
  try { localStorage.removeItem(REMINDER_KEY); } catch (e) {}
  try { const reg = await navigator.serviceWorker.ready; await reg.periodicSync.unregister(REMINDER_TAG); } catch (e) {}
}
reminderToggle.addEventListener('change', async () => {
  reminderToggle.disabled = true;
  if (reminderToggle.checked){ if (!(await enableReminder())) disableReminder(); }
  else await disableReminder();
  renderReminder();
});
// un evento del calendario che si ripete ogni giorno alle 9, con il link all'app
function reminderIcs(){
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const url = (typeof SITE_URL === 'string' && SITE_URL) || location.origin + location.pathname;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cronoteca//Promemoria//IT', 'BEGIN:VEVENT',
    `UID:cronoteca-promemoria-${day}@cronoteca`, `DTSTAMP:${day}T080000Z`,
    `DTSTART:${day}T090000`, `DTEND:${day}T091000`, 'RRULE:FREQ=DAILY',
    EN ? 'SUMMARY:Cronoteca: today\'s curiosity' : 'SUMMARY:Cronoteca: la curiosità di oggi',
    EN ? `DESCRIPTION:What happened on a day like today? ${url}` : `DESCRIPTION:Che cosa è successo in un giorno come oggi? ${url}`, `URL:${url}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Cronoteca', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
document.getElementById('reminderCal').addEventListener('click', () => {
  const blob = new Blob([reminderIcs()], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'cronoteca-promemoria.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  showToast('Apri il file scaricato per aggiungere il promemoria al calendario');
});
renderReminder();

const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function journeyPool(){
  return ALL_SEEDS.length ? ALL_SEEDS : FACTS.concat(SEEN_FACTS);
}

function yearsBetween(from, to){
  // nessun anno zero: dal 1 a.C. al 1 d.C. passa un anno
  let d = to - from;
  if (from < 0 && to > 0) d -= 1; else if (from > 0 && to < 0) d += 1;
  return d;
}
// una data è precisa se è un anno solo ("1912", "44 a.C."), non un secolo o un intervallo
function isPreciseYear(fact){ return /^\d{1,4}( a\.C\.| BC)?$/.test(String(fact.year).trim()); }
function deltaLabel(fromFact, toFact){
  const d = yearsBetween(factYear(fromFact), factYear(toFact));
  const n = Math.abs(d);
  const precise = isPreciseYear(fromFact) && isPreciseYear(toFact);
  if (EN){
    if (precise && d === 0) return 'same year';
    if (!precise && n <= 30) return 'same period';
    const years = n === 1 ? 'one year' : (precise ? '' : 'about ') + n.toLocaleString(LOCALE) + ' years';
    return `${years} ${d < 0 ? 'earlier' : 'later'}`;
  }
  if (precise && d === 0) return 'stesso anno';
  if (!precise && n <= 30) return 'stesso periodo';
  const amount = n === 1 ? 'un anno' : (precise ? '' : 'circa ') + n.toLocaleString(LOCALE) + ' anni';
  return `${amount} ${d < 0 ? 'prima' : 'dopo'}`;
}

// le curiosità già aperte da questa scheda non si ripropongono
function nearbyFacts(fact, skip){
  const y = factYear(fact);
  const visited = new Set(journey ? journey.trail : []);
  return journeyPool()
    .filter(f => f.id !== fact.id && f.title !== fact.title && !visited.has(f.id) && !(skip && skip.has(f.id)))
    .map(f => ({ f, d: Math.abs(factYear(f) - y) + (hashString(f.id + fact.id) % 7) / 10 }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 3)
    .map(x => x.f);
}

function nextStops(fact){
  const theme = fact.themes && fact.themes[0];
  const visited = new Set(journey ? journey.trail : []);
  const sameKind = f => theme ? (f.themes && f.themes.includes(theme)) : f.era === fact.era;
  const list = journeyPool().filter(f => sameKind(f) && f.id !== fact.id && !visited.has(f.id));
  const y = factYear(fact);
  let before = null, after = null;
  for (const f of list){
    const fy = factYear(f);
    if (fy <= y && (!before || fy > factYear(before))) before = f;
    if (fy > y && (!after || fy < factYear(after))) after = f;
  }
  // e una curiosità a sorpresa, lontana nel tempo
  const others = journeyPool().filter(f => f.era !== fact.era && !visited.has(f.id));
  const distant = others.filter(f => Math.abs(factYear(f) - y) >= 400);
  const far = distant.length ? distant : others;
  const surprise = far.length ? far[hashString(fact.id + (journey ? journey.trail.length : 0)) % far.length] : null;
  return { theme, before, after, surprise };
}

function hopHtml(f, from, label){
  const color = ERA_COLORS[f.era] || '#E9B95B';
  label = label || String(f.year);
  let delta = deltaLabel(from, f);
  if (/circa|^c\. /.test(label)) delta = delta.replace(/^(circa|about) /, '');
  return `<li><button type="button" class="j-hop" data-hop="${f.id}" style="--hop-c:${color}">
    <span class="j-hop-thumb">${sceneSvg(f, { labels: false })}</span>
    <span class="j-hop-body"><span class="j-hop-meta">${escapeHtml(label)} · ${escapeHtml(delta)}</span>
    <span class="j-hop-title">${escapeHtml(f.title)}</span></span>
    ${nextIcon.replace('<svg ', '<svg class="j-hop-go" ')}
  </button></li>`;
}

function renderSheet(){
  const { fact } = journey;
  journeyEl.style.setProperty('--era-c', ERA_COLORS[fact.era] || '#E9B95B');
  jWhere.innerHTML = `<span class="era-dot"></span><span></span>`;
  jWhere.lastElementChild.textContent = `${ERA_LABELS[fact.era] || ''} · ${fact.year}`;

  const path = journey.path && findPath(journey.path.id);
  let pathHead = '', pathBlock = '';
  const next = nextStops(fact);
  if (path){
    const n = journey.path.index + 1;
    pathHead = `<p class="j-kicker">Percorso «${escapeHtml(path.title)}» · tappa ${n} di ${path.ids.length}</p>`;
    const nextFact = findFact(path.ids[n]);
    // la prossima tappa sta già in evidenza: non la si ripete più sotto
    ['before', 'after', 'surprise'].forEach(k => { if (nextFact && next[k] && next[k].id === nextFact.id) next[k] = null; });
    pathBlock = nextFact
      ? `<section class="j-sec"><h3 class="j-kicker">Percorso «${escapeHtml(path.title)}» · prossima tappa</h3>
         <ul class="j-hops j-path-next">${hopHtml(nextFact, fact, `Tappa ${n + 1} di ${path.ids.length} · ${nextFact.year}`)}</ul></section>`
      : `<section class="j-sec"><h3 class="j-kicker">Percorso «${escapeHtml(path.title)}» completato!</h3>
         <p class="j-sub">Hai attraversato tutte le ${path.ids.length} tappe, da ${escapeHtml(String(findFact(path.ids[0]).year))} a ${escapeHtml(String(fact.year))}.</p></section>`;
  }
  // ciò che compare già sul filo del tema non si ripete tra le curiosità dello stesso periodo
  const shown = new Set(['before', 'after', 'surprise'].map(k => next[k] && next[k].id).filter(Boolean));
  const near = nearbyFacts(fact, shown);
  const close = near.every(f => Math.abs(factYear(f) - factYear(fact)) <= 60);
  let hops = '';
  if (next.before) hops += hopHtml(next.before, fact, 'Prima · ' + next.before.year);
  if (next.after) hops += hopHtml(next.after, fact, 'Dopo · ' + next.after.year);
  if (next.surprise) hops += hopHtml(next.surprise, fact, 'A sorpresa · ' + next.surprise.year);
  const themeName = next.theme ? THEME_LABELS[next.theme] : ERA_LABELS[fact.era];
  const isSaved = saved.has(fact.id);

  const el = document.createElement('article');
  el.className = 'j-sheet';
  el.innerHTML = `${pathHead}
    ${yearBigHtml(fact)}
    <h2 class="j-title" tabindex="-1"></h2>
    <p class="j-story"></p>
    ${fact.wiki ? `<div class="src-row">${wikiLinkHtml(fact)}</div>` : ''}
    <div class="j-actions">
      <button type="button" class="actionbtn save${isSaved ? ' active' : ''}" aria-pressed="${isSaved}" data-id="${fact.id}">${heartIcon(isSaved)}<span>${isSaved ? 'salvata' : 'salva'}</span></button>
      <button type="button" class="actionbtn share" data-id="${fact.id}" aria-label="Condividi">${shareIcon}<span>condividi</span></button>
    </div>
    ${fact.place ? `<button type="button" class="j-place" data-place="${escapeHtml(fact.place.name)}" aria-label="Dove ${escapeHtml(fact.place.name)}: vedi sulla mappa">${miniMapSvg(fact.place)}<span class="j-place-t"><span class="src-k">Dove</span> ${escapeHtml(fact.place.name)}</span></button>` : ''}
    ${pathBlock}
    ${near.length ? `<section class="j-sec"><h3 class="j-kicker">${close ? 'Intanto, nello stesso periodo' : 'Più o meno in quei tempi'}</h3>
      <ul class="j-hops">${near.map(f => hopHtml(f, fact)).join('')}</ul></section>` : ''}
    ${hops ? `<section class="j-sec"><h3 class="j-kicker">Sul filo «${escapeHtml(themeName)}»</h3>
      <ul class="j-hops">${hops}</ul></section>` : ''}`;
  el.querySelector('.year-big').textContent = fact.year;
  el.querySelector('.j-title').textContent = fact.title;
  el.querySelector('.j-story').innerHTML = glossHtml(fact.text);
  jStage.replaceChildren(el);
  journeyEl.scrollTop = 0;
}

// la scena si allinea in alto: il luogo sta nel primo terzo e la striscia è più bassa dello schermo
function sheetScene(fact){ return sceneSvg(fact, { align: 'xMidYMin slice' }); }
function setJourneyScene(fact, markup){
  jScene.innerHTML = markup || sheetScene(fact);
}

const journeyInert = [];
function openJourney(id, opener, opts){
  const fact = findFact(id);
  if (!fact) return;
  // la posizione del pulsante si legge prima di cambiare la pagina: così non costa un ricalcolo
  const from = opener && opener.getBoundingClientRect ? opener.getBoundingClientRect() : null;
  if (journey) closeJourney(true);
  journey = { fact, trail: [fact.id], opener: opener || document.activeElement,
    path: opts && opts.path ? { id: opts.path.id, index: opts.path.index } : null };
  // la scena preparata già al tocco del pulsante, se è la stessa curiosità
  const prep = journeyPrep && journeyPrep.id === fact.id ? journeyPrep : null;
  journeyPrep = null;
  setJourneyScene(fact, prep && prep.scene);
  // la scheda si apre a cerchio dal punto toccato
  if (from){
    journeyEl.style.setProperty('--ox', (from.left + from.width / 2) + 'px');
    journeyEl.style.setProperty('--oy', (from.top + from.height / 2) + 'px');
  }
  journeyEl.hidden = false;
  journeyEl.classList.add('opening');
  // tutto il resto della pagina resta fermo sotto la scheda
  journeyInert.length = 0;
  document.querySelectorAll('.topbar, #feed, #progressTrack, #favs, #search, #passport, #quiz, #explore').forEach(el => {
    journeyInert.push([el, el.inert]);
    el.inert = true;
  });
  history.pushState({ journey: true }, '');
  rememberOpened(fact.id);
  renderSheet();
  const current = journey;
  // il fuoco nel fotogramma successivo (spostarlo subito obbligherebbe a ricalcolare la pagina
  // una volta in più), il resto (letture, passaporto, avvisi) dopo il primo fotogramma
  requestAnimationFrame(() => { if (journey === current && !journeyEl.contains(document.activeElement)) jClose.focus({ preventScroll: true }); });
  current.afterOpen = () => { markRead(fact.id); recordTrip(fact, NOW_YEAR, 0); };
  requestAnimationFrame(() => setTimeout(() => flushJourneyOpen(current)));
}
// l'apertura va registrata prima di qualunque altra scheda o della chiusura, anche se arrivano subito
function flushJourneyOpen(j){
  if (j && j.afterOpen){ const f = j.afterOpen; j.afterOpen = null; f(); }
}

// Al tocco di una curiosità si prepara la scena: tra il tocco e il clic passa quasi un decimo
// di secondo, e così all'apertura resta meno lavoro da fare tutto insieme.
let journeyPrep = null;
function prepareJourney(id){
  if (journey || (journeyPrep && journeyPrep.id === id)) return;
  const fact = findFact(id);
  if (!fact) return;
  journeyPrep = { id, scene: sheetScene(fact) };
}
document.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('#feed .travel[data-id], #feed .more-text[data-id], #feed .scene[data-id], #feed .year-big[data-id], .pp-go[data-id]');
  if (btn) prepareJourney(btn.dataset.id);
}, { passive: true });
journeyEl.addEventListener('animationend', (e) => { if (e.target === journeyEl) journeyEl.classList.remove('opening'); });

// da una scheda a un'altra collegata: anche questa è visitata, e si resta nel percorso
// solo andando alla sua tappa successiva
function travelTo(id){
  const fact = findFact(id);
  if (!journey || !fact) return;
  flushJourneyOpen(journey);
  const from = factYear(journey.fact);
  if (journey.path){
    const p = findPath(journey.path.id);
    if (p && p.ids[journey.path.index + 1] === fact.id) journey.path.index++;
    else journey.path = null;
  }
  journey.fact = fact;
  journey.trail.push(fact.id);
  rememberOpened(fact.id);
  setJourneyScene(fact);
  markRead(fact.id);
  recordTrip(fact, from, journey.trail.length - 1);
  renderSheet();
  jStage.querySelector('.j-title').focus({ preventScroll: true });
}

function closeJourney(fromPopState){
  if (!journey) return false;
  flushJourneyOpen(journey);
  const opener = journey.opener;
  journey = null;
  journeyEl.hidden = true;
  journeyEl.classList.remove('opening');
  jStage.replaceChildren();
  journeyInert.forEach(([el, was]) => { el.inert = was; });
  journeyInert.length = 0;
  if (!fromPopState && history.state && history.state.journey) popOwnState();
  if (passportOpen) renderPassport();
  refreshExplore();
  if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  return true;
}

jClose.addEventListener('click', () => closeJourney(false));
jStage.addEventListener('click', (e) => {
  const hop = e.target.closest('[data-hop]');
  if (hop){ travelTo(hop.dataset.hop); return; }
  const place = e.target.closest('.place-chip, .j-place');
  if (place){ closeJourney(false); openMapAt(place.dataset.place); return; }
  const saveBtn = e.target.closest('.save');
  if (saveBtn){ toggleSave(saveBtn.dataset.id); return; }
  const shareBtn = e.target.closest('.share');
  if (shareBtn){ openShareSheet(shareBtn.dataset.id, shareBtn); return; }
});
journeyEl.addEventListener('keydown', (e) => {
  if (!journey || e.key !== 'Tab') return;
  // il fuoco resta dentro la scheda
  const items = Array.from(journeyEl.querySelectorAll('button:not(:disabled), a[href]'));
  const i = items.indexOf(document.activeElement);
  if (e.shiftKey && i <= 0){ e.preventDefault(); items[items.length - 1].focus(); }
  else if (!e.shiftKey && i === items.length - 1){ e.preventDefault(); items[0].focus(); }
});

// ---------- schermata preferiti ----------
const favsEl = document.getElementById('favs');
const favsList = document.getElementById('favsList');
const favsEmpty = document.getElementById('favsEmpty');
const favsSub = document.getElementById('favsSub');
const openFavsBtn = document.getElementById('openFavs');
const closeFavsBtn = document.getElementById('closeFavs');
let favsOpen = false;

function updateFavsSub(){
  const n = saved.size;
  favsSub.textContent = n === 1 ? '1 scheda salvata' : `${n} schede salvate`;
}

function buildFavItem(fact, isSaved = true){
  const li = document.createElement('li');
  li.className = 'fav';
  li.dataset.id = fact.id;
  li.style.setProperty('--era', ERA_COLORS[fact.era] || '#E9B95B');
  li.innerHTML = `
    <button type="button" class="fav-thumb" data-id="" aria-label="Apri la scheda">${sceneSvg(fact, { labels: false })}</button>
    <div class="fav-meta"><span class="fav-era"></span><span class="fav-year"></span></div>
    <h3 class="fav-title"></h3>
    <p class="fav-text" tabindex="0" role="button" aria-expanded="false"></p>
    ${wikiLinkHtml(fact)}
    <div class="fav-foot">
      <button type="button" class="travel" data-id="">${openIcon}<span>Apri la scheda</span></button>
      <button type="button" class="actionbtn save" data-id=""></button>
      <button type="button" class="actionbtn share" data-id="" aria-label="Condividi">${shareIcon}<span>condividi</span></button>
    </div>`;
  li.querySelector('.fav-era').textContent = (ERA_LABELS[fact.era] || fact.era) +
    (fact.source === 'wikipedia' ? ' · Wikipedia' : '');
  li.querySelector('.fav-year').textContent = fact.year;
  li.querySelector('.fav-title').textContent = fact.title;
  li.querySelector('.fav-text').innerHTML = glossHtml(fact.text);
  li.querySelectorAll('[data-id]').forEach(el => { el.dataset.id = fact.id; });
  setSaveButtonState(li.querySelector('.save'), isSaved);
  return li;
}

// La lista si costruisce all'apertura, le più recenti in cima. Togliendo il cuore
// la scheda resta visibile (sbiadita) finché il pannello è aperto: un tocco
// sbagliato si annulla semplicemente salvandola di nuovo.
function renderFavs(){
  favsList.innerHTML = '';
  favsShown.clear();
  const facts = Array.from(saved.values()).reverse();
  facts.forEach(f => favsShown.set(f.id, f));
  facts.forEach(f => favsList.appendChild(buildFavItem(f)));
  favsEmpty.hidden = facts.length > 0;
  favsList.hidden = facts.length === 0;
  updateFavsSub();
}
function openFavs(){
  if (favsOpen) return;
  favsOpen = true;
  renderFavs();
  favsList.scrollTop = 0;
  favsEl.classList.add('open');
  favsEl.setAttribute('aria-hidden', 'false');
  feed.inert = true;
  progressTrackEl.inert = true;
  // il tasto "indietro" di Android/del browser chiude il pannello invece di uscire dall'app
  pushPanelState({ favs: true });
  closeFavsBtn.focus({ preventScroll: true });
}

function closeFavs(fromPopState){
  if (!favsOpen) return;
  favsOpen = false;
  favsEl.classList.remove('open');
  favsEl.setAttribute('aria-hidden', 'true');
  feed.inert = false;
  progressTrackEl.inert = false;
  if (!fromPopState && history.state && history.state.favs) popOwnState();
  openFavsBtn.focus({ preventScroll: true });
}

openFavsBtn.addEventListener('click', openFavs);
closeFavsBtn.addEventListener('click', () => closeFavs(false));

// ---------- impostazioni: aspetto, promemoria, backup ----------
const settingsEl = document.getElementById('settings');
const openSettingsBtn = document.getElementById('openSettings');
const closeSettingsBtn = document.getElementById('closeSettings');
let settingsOpen = false;
function openSettings(){
  if (settingsOpen) return;
  settingsOpen = true;
  renderAccount();
  renderReminder();
  document.getElementById('settingsBody').scrollTop = 0;
  settingsEl.classList.add('open');
  settingsEl.setAttribute('aria-hidden', 'false');
  feed.inert = true;
  progressTrackEl.inert = true;
  pushPanelState({ settings: true });
  closeSettingsBtn.focus({ preventScroll: true });
}
function closeSettings(fromPopState){
  if (!settingsOpen) return;
  settingsOpen = false;
  settingsEl.classList.remove('open');
  settingsEl.setAttribute('aria-hidden', 'true');
  feed.inert = false;
  progressTrackEl.inert = false;
  if (!fromPopState && history.state && history.state.settings) popOwnState();
  openSettingsBtn.focus({ preventScroll: true });
}
openSettingsBtn.addEventListener('click', openSettings);
closeSettingsBtn.addEventListener('click', () => closeSettings(false));
// ---------- barra in basso ----------
// Scopri (il feed), Esplora, Giochi, Passaporto, Raccolta. Resta visibile sopra i pannelli:
// toccandone un'altra voce si passa direttamente da un pannello all'altro, senza
// accumulare passi nella cronologia (il tasto indietro chiude e torna al feed).
const tabbar = document.getElementById('tabbar');
let panelSwitch = false;
function pushPanelState(state){
  if (panelSwitch) history.replaceState(state, '');
  else history.pushState(state, '');
}
function openPanels(){
  return [
    ['openFavs', favsOpen, closeFavs], ['openPassport', passportOpen, closePassport],
    ['openExplore', exploreOpen, closeExplore], ['openSettings', settingsOpen, closeSettings], ['openSearch', searchOpen, closeSearch],
  ].filter(p => p[1]);
}
tabbar.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab-btn');
  if (!btn || btn.id === 'openQuiz') return; // il gioco si apre sopra il pannello, e chiudendolo ci si torna
  const open = openPanels();
  if (btn.id === 'navHome'){
    if (open.length) open.forEach(p => p[2](false));
    else feed.scrollTo({ top: 0, behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
    return;
  }
  if (open.some(p => p[0] === btn.id)){ e.stopImmediatePropagation(); return; } // già aperto
  if (!open.length) return;
  open.forEach(p => p[2](true));
  panelSwitch = true;
  setTimeout(() => { panelSwitch = false; });
}, true);
// la voce accesa segue il pannello aperto
function updateTabbar(){
  const current = (openPanels()[0] || ['navHome'])[0];
  tabbar.querySelectorAll('.tab-btn').forEach(b => {
    if (b.id === current) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}
new MutationObserver(updateTabbar).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-hidden'] });

// Ogni pannello aggiunge un passo alla cronologia, così il tasto indietro lo chiude.
// Quando lo si chiude in altro modo quel passo si toglie con history.back(): il popstate
// che ne segue va ignorato, altrimenti chiuderebbe anche il pannello sottostante.
let ownPops = 0;
function popOwnState(){ ownPops++; history.back(); }
window.addEventListener('popstate', () => {
  if (ownPops > 0){ ownPops--; return; }
  if (closeShareSheet(true)) return; // il tasto indietro chiude prima il menu di condivisione
  if (closeJourney(true)) return;    // poi la scheda, tornando dove si era
  if (closeQuiz(true)) return;       // poi il gioco
  closeFavs(true); closeSearch(true); closePassport(true); closeExplore(true); closeSettings(true);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (backupDialog.open) return; // la finestra del backup si chiude da sola, il resto resta
  if (!shareSheet.hidden){ closeShareSheet(false); return; }
  if (journey){ closeJourney(false); return; }
  if (quiz){ closeQuiz(false); return; }
  if (favsOpen) closeFavs(false);
  if (searchOpen) closeSearch(false);
  if (passportOpen) closePassport(false);
  if (exploreOpen) closeExplore(false);
  if (settingsOpen) closeSettings(false);
});

// elenchi di schede (raccolta e ricerca): un tocco sul testo lo apre per intero
function setupCardList(list){
  list.addEventListener('click', (e) => {
    const text = e.target.closest('.fav-text');
    if (text){
      const item = text.closest('.fav');
      const expanded = item.classList.toggle('expanded');
      text.setAttribute('aria-expanded', String(expanded));
      return;
    }
    handleCardActions(e);
  });
  list.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('fav-text')){
      e.preventDefault();
      e.target.click();
    }
  });
}
setupCardList(favsList);
