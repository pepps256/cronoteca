// ---------- lingua ----------
// La lingua la sceglie la testa di index.html (Impostazioni > Lingua, oppure quella del browser).
// In inglese i18n/en.js arriva prima di questo file: traduce le scritte della pagina man mano che
// compaiono, e tr() traduce quelle che non finiscono nella pagina (condivisioni, voce, avvisi).
// Le curiosità tradotte stanno in facts.en.json (vedi scripts/make_facts_en.py).
const LANG = document.documentElement.lang === 'en' && window.I18N ? 'en' : 'it';
const EN = LANG === 'en';
const LOCALE = EN ? 'en-GB' : 'it-IT';
const LANG_KEY = 'cronoteca-lang';
function tr(s){ return EN ? window.I18N.tr(s) : s; }
// traduce sul posto i valori di una tabella di scritte (epoche, temi, percorsi…)
function localizeTable(obj, fields){
  if (!EN) return obj;
  for (const k of Object.keys(obj)){
    const v = obj[k];
    if (typeof v === 'string') obj[k] = tr(v);
    else if (v && typeof v === 'object' && fields) fields.forEach(f => { if (typeof v[f] === 'string') v[f] = tr(v[f]); });
  }
  return obj;
}

// stato dell'account (vedi «account» più avanti): in cima perché i salvataggi lo usano subito
const CLOUD_CONFIG = (window.CRONOTECA_FIREBASE && typeof window.CRONOTECA_FIREBASE === 'object' && window.CRONOTECA_FIREBASE.apiKey) ? window.CRONOTECA_FIREBASE : null;
// l'accesso con Google si accende con window.CRONOTECA_GOOGLE = true in firebase-config.js
const GOOGLE_LOGIN = !!(CLOUD_CONFIG && window.CRONOTECA_GOOGLE === true);
const ACCOUNT_KEY = 'cronoteca-account-v1'; // { choice: 'guest'|'account', uid, dirty, syncedAt }
let cloud = null, cloudUser = null, cloudProfile = null, cloudReady = null;
let cloudApplying = false, cloudTimer = 0, cloudBusy = false, cloudError = '';
let pendingFriend = null;
const authDialog = document.getElementById('authDialog');
const authBody = document.getElementById('authBody');
const accountSec = document.getElementById('accountSec');
const accountBody = document.getElementById('accountBody');

const ERA_COLORS = {
  antichita: '#E08A4E',
  medioevo: '#8FB37A',
  rinascimento: '#E3B64C',
  moderna: '#7FA3D9',
  contemporanea: '#E2716A'
};
const ERA_LABELS = {
  antichita: 'Antichità',
  medioevo: 'Medioevo',
  rinascimento: 'Rinascimento',
  moderna: 'Età moderna',
  contemporanea: 'Età contemporanea'
};
localizeTable(ERA_LABELS);
// Temi: una curiosità può averne più di uno (campo "themes" in facts.json).
// Tenere allineato con THEMES in scripts/check_facts.py.
const THEME_LABELS = {
  scienza: 'Scienza e medicina',
  tecnologia: 'Invenzioni e tecnica',
  arte: 'Arte e cultura',
  cibo: 'Cibo e bevande',
  guerre: 'Guerre e battaglie',
  politica: 'Politica e potere',
  religione: 'Religione',
  esplorazioni: 'Viaggi ed esplorazioni',
  economia: 'Economia e commercio',
  vita: 'Vita quotidiana',
  miti: 'Miti e leggende'
};
localizeTable(THEME_LABELS);
// nome breve per le etichette sulle schede
const THEME_SHORT = {
  scienza: 'scienza', tecnologia: 'invenzioni', arte: 'arte', cibo: 'cibo', guerre: 'guerre',
  politica: 'politica', religione: 'religione', esplorazioni: 'viaggi', economia: 'economia',
  vita: 'vita quotidiana', miti: 'miti'
};
localizeTable(THEME_SHORT);
// staggered tab offsets per era, to mimic a real hanging-folder drawer
const ERA_TABTOP = {
  antichita: 40,
  medioevo: 110,
  rinascimento: 180,
  moderna: 250,
  contemporanea: 320
};

// Le curiosità locali stanno in facts.json, un oggetto per riga:
//   {"id":"f-1","era":"antichita","year":"I sec. d.C.","title":"…","text":"…"}
// era è una tra: antichita, medioevo, rinascimento, moderna, contemporanea.
// Ogni curiosità ha un id fisso: i preferiti salvati si riferiscono a questi id, quindi
// l'ordine nel file si può cambiare liberamente.
// Per una curiosità nuova usa il primo numero libero: lo trovi scrivendo NEXT_FACT_ID
// nella console del browser. Non riusare mai l'id di una voce cancellata, altrimenti
// chi l'aveva salvata si ritroverebbe un'altra curiosità tra i preferiti.
const FACTS_URL = EN ? 'facts.en.json' : 'facts.json';

// Il campo facoltativo "wiki" è il titolo della voce di Wikipedia in italiano da cui
// approfondire. Il link passa dalla ricerca di Wikipedia con "go": se esiste una voce
// con esattamente quel titolo si apre direttamente, altrimenti compaiono i risultati
// della ricerca invece di una pagina inesistente.
function wikiUrl(title){
  if (EN) return 'https://en.wikipedia.org/w/index.php?search=' + encodeURIComponent(title) + '&title=Special%3ASearch&go=Go';
  return 'https://it.wikipedia.org/w/index.php?search=' + encodeURIComponent(title) +
    '&title=Speciale%3ARicerca&go=Vai';
}
const externalIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
function wikiLinkHtml(fact){
  if (!fact.wiki) return '';
  const what = fact.source === 'wikipedia' ? 'Wikipedia, CC BY-SA' : 'Wikipedia · ' + escapeHtml(fact.wiki);
  return `<a class="wiki-source" href="${wikiUrl(fact.wiki)}" target="_blank" rel="noopener"><span class="src-k">Fonte</span> <span class="src-v">${what}</span>${externalIcon}</a>`;
}
// la fonte in parole, per il testo e l'immagine da condividere
function sourceLine(fact){
  if (fact.source === 'wikipedia') return (EN ? 'Source' : 'Fonte') + ': Wikipedia, CC BY-SA';
  if (EN) return fact.wiki ? `Source: Wikipedia, “${fact.wiki}”` : '';
  return fact.wiki ? `Fonte: Wikipedia, «${fact.wiki}»` : '';
}

async function loadSeedFacts(){
  // la prima volta la richiesta è già partita dalla testa di index.html; per «riprova» se ne fa una nuova
  const early = window.__factsLang === LANG ? window.__factsRequest : null;
  window.__factsRequest = null;
  let res = early ? await early.catch(() => null) : null;
  if (!res || !res.ok) res = await fetch(FACTS_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error('facts.json non contiene un elenco');

  const seen = new Set();
  let max = 0;
  const facts = data.filter(f => {
    const ok = f && typeof f.id === 'string' && ERA_LABELS[f.era] && f.title && f.text;
    if (!ok){ console.warn('Curiosità incompleta, ignorata:', f); return false; }
    if (seen.has(f.id)){ console.warn('Id duplicato, ignorato:', f.id, f.title); return false; }
    seen.add(f.id);
    if (f.themes !== undefined){
      const ok = Array.isArray(f.themes) ? f.themes.filter(t => THEME_LABELS[t]) : [];
      if (!Array.isArray(f.themes) || ok.length !== f.themes.length) console.warn('Temi non validi ignorati:', f.id, f.themes);
      if (ok.length) f.themes = ok; else delete f.themes;
    }
    if (f.day !== undefined && !(typeof f.day === 'string' && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(f.day))){
      console.warn('Giorno non valido, ignorato:', f.id, f.day);
      delete f.day;
    }
    if (f.wiki !== undefined && (typeof f.wiki !== 'string' || !f.wiki.trim())){
      console.warn('Campo wiki non valido, ignorato:', f.id);
      delete f.wiki;
    }
    const num = parseInt(f.id.replace('f-', ''), 10);
    if (num > max) max = num;
    return true;
  });
  window.NEXT_FACT_ID = 'f-' + (max + 1);
  return facts;
}

// I preferiti si salvano con il contenuto completo della scheda, non solo con l'id:
// le schede di Wikipedia arrivano da giorni scelti a caso e alla visita successiva
// non sarebbero più ricostruibili a partire dal solo id.
const SAVED_KEY = 'cronoteca-saved-v1';
const HAS_STORAGE = (() => {
  try {
    const k = '__cronoteca_test__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch (e) {
    return false; // es. navigazione privata con storage bloccato
  }
})();
const BATCH_SIZE = 15;

function shuffleArray(arr){
  for (let i = arr.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Alterna le epoche a rotazione invece di affidarsi solo al caso: un mescolamento
// puramente casuale può comunque produrre per caso lunghe sequenze della stessa epoca.
function interleaveByEra(facts){
  const buckets = {};
  facts.forEach(f => {
    if (!buckets[f.era]) buckets[f.era] = [];
    buckets[f.era].push(f);
  });
  Object.values(buckets).forEach(shuffleArray);
  const eraKeys = shuffleArray(Object.keys(buckets));
  const result = [];
  let remaining = true;
  while (remaining){
    remaining = false;
    for (const era of eraKeys){
      if (buckets[era] && buckets[era].length){
        result.push(buckets[era].shift());
        remaining = true;
      }
    }
  }
  return result;
}

// riempito all'avvio da facts.json, mescolato con vera alternanza tra epoche:
// contiene prima le curiosità mai lette, poi in coda quelle che arrivano da Wikipedia
let FACTS = [];
// curiosità locali già lette in una visita precedente: si mostrano solo dopo quelle nuove,
// quando Wikipedia non può più aggiungerne (vedi viewFacts)
let SEEN_FACTS = [];
let renderedCount = 0;
let currentEra = null;   // null = tutte le epoche
let currentTheme = null; // null = tutti i temi
let ALL_SEEDS = [];      // tutte le curiosità di facts.json, per la ricerca
let hintShown = false;   // il suggerimento "scorri" compare solo sulla prima scheda della sessione
const saved = new Map(); // id -> scheda completa

// ---------- curiosità già lette ----------
// Una scheda conta come letta se resta al centro dello schermo per almeno READ_AFTER_MS:
// così non contano quelle saltate scorrendo veloce o trascinando la barra laterale.
const READ_KEY = 'cronoteca-read-v1';
const READ_AFTER_MS = 1500;
const READ_MAX = 5000; // limite di sicurezza per lo spazio occupato: si tengono le più recenti
const readIds = new Set();
const readTimers = new Map(); // slide -> timer

function loadRead(){
  if (!HAS_STORAGE) return;
  try {
    const list = JSON.parse(localStorage.getItem(READ_KEY) || '[]');
    if (Array.isArray(list)) list.forEach(id => { if (typeof id === 'string') readIds.add(id); });
  } catch (e) {
    console.error('Elenco delle curiosità lette illeggibile, lo ignoro', e);
  }
}
function persistRead(){
  cloudDirty();
  if (!HAS_STORAGE) return;
  try {
    let list = Array.from(readIds);
    if (list.length > READ_MAX) list = list.slice(-READ_MAX);
    localStorage.setItem(READ_KEY, JSON.stringify(list));
  } catch (e) {
    console.error('Errore nel salvataggio delle curiosità lette', e);
  }
}
function markRead(id){
  if (!id || readIds.has(id)) return;
  readIds.add(id);
  persistRead();
}
function resetRead(){
  readIds.clear();
  persistRead();
  showToast('Elenco delle curiosità lette azzerato');
}

// ---------- Wikipedia "accadde oggi" extension ----------
// Estende l'archivio con eventi storici reali presi dall'API pubblica di Wikipedia
// (licenza CC BY-SA). Se non è raggiungibile (offline, file aperto localmente, ecc.)
// l'app continua a funzionare solo con le curiosità locali qui sopra.
const WIKI_BASE = 'https://' + LANG + '.wikipedia.org/api/rest_v1/feed/onthisday/all/';
const TODAY = (() => { const d = new Date(); return { month: d.getMonth() + 1, day: d.getDate(), date: d }; })();
let wikiEnabled = true;
let wikiFetchInFlight = false;
let wikiQueue = [];
let wikiQueuePos = 0;

function buildWikiQueue(){
  const daysInMonth = [31,29,31,30,31,30,31,31,30,31,30,31]; // 29 per includere il 29 febbraio
  const pairs = [];
  for (let m = 1; m <= 12; m++){
    for (let d = 1; d <= daysInMonth[m-1]; d++){
      // il giorno di oggi lo usa già la scheda "Oggi nella storia": niente doppioni nel feed
      if (m === TODAY.month && d === TODAY.day) continue;
      pairs.push([m, d]);
    }
  }
  return shuffleArray(pairs);
}

function mapYearToEra(year){
  if (year < 500) return 'antichita';
  if (year < 1450) return 'medioevo';
  if (year < 1650) return 'rinascimento';
  if (year < 1900) return 'moderna';
  return 'contemporanea';
}
function formatWikiYear(year){
  return formatYearNum(year);
}

async function fetchWikiDay(month, day){
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  // niente header personalizzati qui: da browser farebbero scattare un preflight CORS
  // che l'API pubblica di Wikipedia potrebbe non consentire, bloccando l'intera richiesta.
  const res = await fetch(WIKI_BASE + mm + '/' + dd);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  const raw = [].concat(data.selected || [], data.events || []);
  const seen = new Set();
  const out = [];
  raw.forEach((item, idx) => {
    if (!item || !item.text || typeof item.year !== 'number') return;
    const key = item.year + '|' + item.text.slice(0, 40);
    if (seen.has(key)) return;
    seen.add(key);
    const page = (item.pages || []).find(p => p && p.title);
    const title = page ? page.title.replace(/_/g, ' ') : (item.text.slice(0, 50).trim() + '…');
    out.push({
      id: 'wiki-' + mm + dd + '-' + item.year + '-' + idx,
      era: mapYearToEra(item.year),
      year: formatWikiYear(item.year),
      title,
      text: item.text,
      source: 'wikipedia',
      ...(page ? { wiki: page.title.replace(/_/g, ' ') } : {})
    });
  });
  return out;
}

// Recupera altri giorni finché non aggiunge almeno "minNeeded" nuove voci,
// oppure si ferma e si autodisabilita se l'API non è raggiungibile.
async function topUpFromWikipedia(minNeeded, era){
  let added = 0;
  let attempts = 0;
  const maxAttempts = 40; // limite di sicurezza: mai più di 40 giorni per singolo rifornimento
  const newBatch = [];
  try {
    while (added < minNeeded && attempts < maxAttempts){
      attempts++;
      if (wikiQueuePos >= wikiQueue.length){
        // giro dell'anno completato: ricominciare duplicherebbe le stesse schede
        wikiEnabled = false;
        break;
      }
      const [m, d] = wikiQueue[wikiQueuePos++];
      const dayFacts = await fetchWikiDay(m, d);
      if (dayFacts.length){
        newBatch.push(...dayFacts);
        // con un filtro attivo contano solo le schede di quell'epoca
        added += era ? dayFacts.filter(f => f.era === era).length : dayFacts.length;
      }
    }
  } catch (e) {
    console.error('Wikipedia non raggiungibile, disattivo l\'estensione', e);
    wikiEnabled = false;
    showToast('Contenuti extra da Wikipedia non disponibili ora: continuo con l\'archivio locale');
  }
  // le schede di Wikipedia già lette in passato non si ripropongono: ce ne sono migliaia di altre
  const fresh = newBatch.filter(f => !readIds.has(f.id));
  if (fresh.length){
    FACTS = FACTS.concat(interleaveByEra(fresh)); // alternanza vera anche qui, non solo casuale
  }
}

const feed = document.getElementById('feed');
const counterText = document.getElementById('counterText');
const toast = document.getElementById('toast');
const progressThumb = document.getElementById('progressThumb');

function escapeHtml(str){
  return str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function heartIcon(filled){
  return filled
    ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-10-9.3C.4 8.5 2 5 5.6 5 8 5 10 6.4 12 9c2-2.6 4-4 6.4-4C22 5 23.6 8.5 22 11.7 19.5 16.4 12 21 12 21z"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21s-7.5-4.6-10-9.3C.4 8.5 2 5 5.6 5 8 5 10 6.4 12 9c2-2.6 4-4 6.4-4C22 5 23.6 8.5 22 11.7 19.5 16.4 12 21 12 21z"/></svg>';
}
const listenIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const stopIcon = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>';
// il pulsante «ascolta»: chip piccolo sulla scheda, tondo nel viaggio e nella raccolta
function listenButton(id, round){
  if (!TTS) return '';
  if (id && id === speakingId) return round
    ? `<button type="button" class="actionbtn listen active" data-id="${id}" aria-pressed="true" aria-label="Ferma la lettura">${stopIcon}<span>ferma</span></button>`
    : `<button type="button" class="listen listen-chip active" data-id="${id}" aria-pressed="true">${stopIcon}<span>Ferma</span></button>`;
  return round
    ? `<button type="button" class="actionbtn listen" data-id="${id}" aria-pressed="false" aria-label="Ascolta">${listenIcon}<span>ascolta</span></button>`
    : `<button type="button" class="listen listen-chip" data-id="${id}" aria-pressed="false">${listenIcon}<span>Ascolta</span></button>`;
}
const pinIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>';
// il luogo sulla scheda: porta alla mappa di Esplora
function placeChip(fact){
  if (!fact.place) return '';
  const name = escapeHtml(fact.place.name);
  return `<button type="button" class="place-chip" data-place="${name}" aria-label="${name}: vedi sulla mappa">${pinIcon}<span>${name}</span></button>`;
}
const shareIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>';

function showToast(msg, ms){
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('show'), ms || 2200);
}

function updateCounter(){
  const label = saved.size === 1 ? '1 salvata' : `${saved.size} salvate`;
  counterText.querySelector('.cnt-n').textContent = saved.size;
  counterText.querySelector('.cnt-w').textContent = saved.size === 1 ? ' salvata' : ' salvate';
  counterText.classList.toggle('empty', saved.size === 0);
  document.getElementById('openFavs').setAttribute('aria-label', `Raccolta: ${label}`);
}

// ---------- anni come numeri ----------
// Il campo year è scritto per le persone ("XVI sec.", "44 a.C.", "1914-1918"): per la linea
// del tempo e il viaggio serve un numero (negativo prima di Cristo). Stessa logica di
// year_span in scripts/check_facts.py; degli intervalli si prende il punto medio.
const NOW_YEAR = new Date().getFullYear();
const ERA_MID_YEAR = { antichita: -500, medioevo: 1000, rinascimento: 1500, moderna: 1700, contemporanea: 1950 };
const NAMED_YEARS = {
  'antico egitto': -2000, 'età repubblicana': -250, 'medioevo': 1000,
  'seconda guerra mondiale': 1942, 'prima guerra mondiale': 1916, 'guerra fredda': 1965,
  'ancient egypt': -2000, 'roman republic': -250, 'middle ages': 1000,
  'world war ii': 1942, 'world war i': 1916, 'cold war': 1965
};
const ROMAN_VAL = { I: 1, V: 5, X: 10, L: 50, C: 100, M: 1000 };
function romanToInt(s){
  let total = 0;
  for (let i = 0; i < s.length; i++){
    const v = ROMAN_VAL[s[i]];
    total += (i + 1 < s.length && ROMAN_VAL[s[i + 1]] > v) ? -v : v;
  }
  return total;
}
function yearSpan(year){
  const str = String(year || '');
  const sign = /a\.\s?C|\bBC\b/.test(str) ? -1 : 1;
  const clean = str.replace(/\b[ad]\.\s?C\.?|\b(?:BC|AD)\b/g, ' ');
  const vals = [];
  const centuries = clean.match(/\b[IVXLC]+\b/g);
  // in inglese i secoli sono ordinali: «16th century», «3rd millennium BC»
  const ordinals = clean.match(/\b\d{1,2}(?=st|nd|rd|th)/g);
  if (centuries && /sec|millennio/.test(str)){
    const mult = /millennio/.test(str) ? 1000 : 100;
    for (const r of centuries){
      const c = romanToInt(r);
      vals.push(sign * ((c - 1) * mult + 1), sign * c * mult);
    }
  } else if (ordinals && /century|millennium/.test(str)){
    const mult = /millennium/.test(str) ? 1000 : 100;
    for (const r of ordinals){
      const c = Number(r);
      vals.push(sign * ((c - 1) * mult + 1), sign * c * mult);
    }
  } else {
    (clean.match(/\b\d{1,5}\b/g) || []).forEach(n => vals.push(sign * Number(n)));
  }
  return vals.length ? [Math.min(...vals), Math.max(...vals)] : null;
}
function factYear(fact){
  if (typeof fact.yearNum === 'number') return fact.yearNum;
  const span = yearSpan(fact.year);
  let y = span ? Math.round((span[0] + span[1]) / 2) : NAMED_YEARS[String(fact.year || '').toLowerCase().trim()];
  if (typeof y !== 'number') y = ERA_MID_YEAR[fact.era] ?? 1500;
  if (y === 0) y = 1; // l'anno zero non esiste
  return y;
}
function formatYearNum(y){ return y < 0 ? `${-y} ${EN ? 'BC' : 'a.C.'}` : String(y); }
// 1st, 2nd, 3rd, 4th… per i secoli in inglese
function ordinalEn(n){
  const t = n % 100;
  return n + (t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
}

// ---------- scene d'epoca ----------
// Ogni curiosità ha la sua illustrazione, disegnata qui in SVG: l'ambientazione dipende
// dall'epoca, l'oggetto in primo piano dal tema, e ora del giorno, colline, nuvole e
// dettagli da un numero casuale ricavato dall'id (la stessa scheda ha sempre la stessa scena).
function hashString(s){
  let h = 2166136261;
  for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function seededRandom(seed){
  let a = seed || 1;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// colori: cielo (alto, basso), astro, colline lontane, piano di mezzo, luce sul piano di mezzo, primo piano, luci
const SCENE_PALETTES = {
  antichita: {
    giorno:   ['#7FB4D6', '#F6D9A8', '#FFF3D0', '#D9A574', '#B4703F', '#E6B27A', '#5C3420', '#FFD27A'],
    tramonto: ['#3B2C5C', '#F08A4B', '#FFD08A', '#9C5B4E', '#6E3A2E', '#C8754A', '#2E1A16', '#FFC56B'],
    notte:    ['#0D1028', '#3A2F5B', '#F4EBC8', '#3C3155', '#2A2140', '#4A3D66', '#120E1E', '#FFCF7A']
  },
  medioevo: {
    giorno:   ['#93B4C9', '#E3E6D3', '#FFF8E0', '#9DB08A', '#5E7350', '#8FA57A', '#2C3A24', '#FFD27A'],
    tramonto: ['#2F2E52', '#D9825E', '#FFCB8A', '#6A6A5C', '#43473A', '#7E7058', '#1C2018', '#FFC56B'],
    notte:    ['#0A1220', '#26344A', '#E8ECF2', '#2A3646', '#1C2633', '#34465A', '#0C1117', '#FFC86B']
  },
  rinascimento: {
    giorno:   ['#8DBBDC', '#F7E7C1', '#FFF6D8', '#C9B27A', '#A27A44', '#D8B57A', '#4E3A1E', '#FFD27A'],
    tramonto: ['#45305A', '#F2A65A', '#FFE0A0', '#A0705A', '#74503A', '#D49A62', '#2E2014', '#FFC56B'],
    notte:    ['#101530', '#3D3560', '#F6EFD2', '#3A3558', '#282440', '#4C4470', '#14111F', '#FFD07A']
  },
  moderna: {
    giorno:   ['#7DA7CF', '#DCE6EC', '#FFF8E6', '#8FA2B5', '#4F6378', '#8AA0B6', '#1F2A36', '#FFD27A'],
    tramonto: ['#2A2C55', '#E58C6A', '#FFD09A', '#6A6680', '#43435C', '#8A7690', '#181A2A', '#FFC56B'],
    notte:    ['#070C1C', '#1F2E50', '#E9EEF8', '#24304A', '#182136', '#2E3E5E', '#0A0E18', '#FFD27A']
  },
  contemporanea: {
    giorno:   ['#6FA3D6', '#E6EEF2', '#FFFBEA', '#A3AEB8', '#5F6C78', '#9AA8B5', '#22282E', '#FFE08A'],
    tramonto: ['#2B2350', '#EE7D63', '#FFC88E', '#6E5A72', '#47394E', '#94657A', '#1A1420', '#FFD27A'],
    notte:    ['#05060F', '#1A1840', '#F2F2FF', '#1E1F3A', '#14152A', '#2B2C52', '#08080F', '#FFD86B']
  }
};
const SCENE_TIMES = ['giorno', 'tramonto', 'notte'];

let sceneCounter = 0;

function pathHills(rnd, baseY, amp, segments, w = 400, h = 600){
  const pts = [];
  for (let i = 0; i <= segments; i++){
    pts.push([i * w / segments, baseY - amp * (0.35 + 0.65 * rnd())]);
  }
  let d = `M0 ${h} L0 ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++){
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    d += ` C${mx.toFixed(1)} ${y0.toFixed(1)} ${mx.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d + ` L${w} ${h} Z`;
}

// --- monumenti di ogni epoca (base sull'orizzonte, y = base) ---
function landmarkAntichita(rnd, P, base){
  const kind = Math.floor(rnd() * 3);
  let s = '';
  if (kind === 0){ // piramidi
    const n = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++){
      const cx = 90 + i * 115 + rnd() * 30, hgt = 150 - i * 32 + rnd() * 20, half = hgt * 0.95;
      s += `<path d="M${cx - half} ${base} L${cx} ${base - hgt} L${cx + half} ${base} Z" fill="${P[4]}"/>`;
      s += `<path d="M${cx} ${base - hgt} L${cx + half} ${base} L${cx + half * 0.25} ${base} Z" fill="${P[5]}" opacity="0.8"/>`;
    }
  } else if (kind === 1){ // tempio greco
    const x = 70 + rnd() * 40, w = 230, top = base - 140;
    s += `<rect x="${x - 10}" y="${base - 14}" width="${w + 20}" height="14" fill="${P[4]}"/>`;
    s += `<rect x="${x - 4}" y="${base - 24}" width="${w + 8}" height="10" fill="${P[5]}"/>`;
    const cols = 7;
    for (let i = 0; i < cols; i++){
      const cx = x + 10 + i * (w - 20) / (cols - 1);
      s += `<rect x="${cx - 8}" y="${top + 28}" width="16" height="${base - 24 - top - 28}" fill="${P[4]}"/>`;
      s += `<rect x="${cx - 8}" y="${top + 28}" width="5" height="${base - 24 - top - 28}" fill="${P[5]}" opacity="0.7"/>`;
    }
    s += `<rect x="${x - 6}" y="${top + 16}" width="${w + 12}" height="14" fill="${P[4]}"/>`;
    s += `<path d="M${x - 10} ${top + 16} L${x + w / 2} ${top - 24} L${x + w + 10} ${top + 16} Z" fill="${P[5]}"/>`;
    s += `<path d="M${x + 18} ${top + 10} L${x + w / 2} ${top - 12} L${x + w - 18} ${top + 10} Z" fill="${P[4]}" opacity="0.6"/>`;
  } else { // anfiteatro ad archi
    const x = 50 + rnd() * 30, w = 300, hgt = 130;
    s += `<path d="M${x} ${base} L${x} ${base - hgt + 20} Q${x + w / 2} ${base - hgt - 25} ${x + w} ${base - hgt + 20} L${x + w} ${base} Z" fill="${P[4]}"/>`;
    for (let row = 0; row < 3; row++){
      const y = base - 12 - row * 38;
      for (let i = 0; i < 9; i++){
        const ax = x + 14 + i * 32;
        s += `<path d="M${ax} ${y} L${ax} ${y - 18} A9 9 0 0 1 ${ax + 18} ${y - 18} L${ax + 18} ${y} Z" fill="${P[6]}" opacity="${0.55 - row * 0.1}"/>`;
      }
    }
  }
  // palme o cipressi bassi
  for (let i = 0; i < 2; i++){
    const px = rnd() < 0.5 ? 20 + rnd() * 50 : 330 + rnd() * 50, ph = 70 + rnd() * 40;
    s += `<path d="M${px} ${base} q4 -${ph / 2} 2 -${ph}" stroke="${P[6]}" stroke-width="5" fill="none"/>`;
    for (let k = 0; k < 5; k++){
      const ang = -2.6 + k * 0.55;
      s += `<path d="M${px + 2} ${base - ph} q${Math.cos(ang) * 22} ${Math.sin(ang) * 22 - 6} ${Math.cos(ang) * 40} ${Math.sin(ang) * 40 + 10}" stroke="${P[6]}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    }
  }
  return s;
}

function landmarkMedioevo(rnd, P, base){
  let s = '';
  const x = 90 + rnd() * 60, w = 170;
  const hill = `M${x - 80} ${base} Q${x + w / 2} ${base - 70} ${x + w + 80} ${base} Z`;
  s += `<path d="${hill}" fill="${P[4]}"/>`;
  const wallTop = base - 110;
  s += `<rect x="${x}" y="${wallTop}" width="${w}" height="70" fill="${P[4]}"/>`;
  for (let i = 0; i < 9; i++) s += `<rect x="${x + i * (w / 9) + 2}" y="${wallTop - 10}" width="${w / 9 - 8}" height="10" fill="${P[4]}"/>`;
  const towers = [[x - 18, 130], [x + w - 18, 130], [x + w / 2 - 24, 175]];
  towers.forEach(([tx, th], i) => {
    const tw = i === 2 ? 48 : 36;
    s += `<rect x="${tx}" y="${base - 40 - th}" width="${tw}" height="${th}" fill="${P[4]}"/>`;
    s += `<rect x="${tx}" y="${base - 40 - th}" width="${tw * 0.3}" height="${th}" fill="${P[5]}" opacity="0.55"/>`;
    s += `<path d="M${tx - 6} ${base - 40 - th} L${tx + tw / 2} ${base - 40 - th - (i === 2 ? 46 : 34)} L${tx + tw + 6} ${base - 40 - th} Z" fill="${P[6]}"/>`;
    s += `<rect x="${tx + tw / 2 - 4}" y="${base - 40 - th + 26}" width="8" height="14" rx="4" fill="${P[7]}" class="glow-win"/>`;
    if (i === 2){
      const fy = base - 40 - th - 46;
      s += `<path d="M${tx + tw / 2} ${fy} v-26" stroke="${P[6]}" stroke-width="2"/>`;
      s += `<path class="flag" d="M${tx + tw / 2} ${fy - 26} l22 6 l-22 6 Z" fill="#B23A3A"/>`;
    }
  });
  s += `<path d="M${x + w / 2 - 14} ${base - 40} v-26 a14 14 0 0 1 28 0 v26 Z" fill="${P[6]}"/>`;
  // casette del borgo
  for (let i = 0; i < 4; i++){
    const hx = rnd() < 0.5 ? 10 + i * 22 : 300 + i * 22, hw = 20 + rnd() * 6, hh = 18 + rnd() * 8;
    s += `<rect x="${hx}" y="${base - hh}" width="${hw}" height="${hh}" fill="${P[6]}"/><path d="M${hx - 3} ${base - hh} L${hx + hw / 2} ${base - hh - 12} L${hx + hw + 3} ${base - hh} Z" fill="${P[6]}"/>`;
  }
  return s;
}

function landmarkRinascimento(rnd, P, base){
  let s = '';
  // tetti della città
  for (let i = 0; i < 12; i++){
    const hx = i * 34 - 6 + rnd() * 8, hw = 34 + rnd() * 10, hh = 30 + rnd() * 40;
    s += `<rect x="${hx}" y="${base - hh}" width="${hw}" height="${hh}" fill="${P[4]}"/>`;
    s += `<path d="M${hx - 2} ${base - hh} L${hx + hw / 2} ${base - hh - 10} L${hx + hw + 2} ${base - hh} Z" fill="${P[5]}"/>`;
    for (let k = 0; k < 2; k++) if (rnd() < 0.5) s += `<rect x="${hx + 7 + k * 14}" y="${base - hh + 10}" width="5" height="8" fill="${P[7]}" class="glow-win" opacity="0.8"/>`;
  }
  // cupola con lanterna
  const cx = 150 + rnd() * 100, r = 62;
  s += `<rect x="${cx - 78}" y="${base - 96}" width="156" height="60" fill="${P[4]}"/>`;
  s += `<rect x="${cx - r}" y="${base - 126}" width="${r * 2}" height="32" fill="${P[5]}"/>`;
  s += `<path d="M${cx - r} ${base - 126} Q${cx - r} ${base - 126 - r * 1.35} ${cx} ${base - 126 - r * 1.45} Q${cx + r} ${base - 126 - r * 1.35} ${cx + r} ${base - 126} Z" fill="#B5533A"/>`;
  for (let k = -2; k <= 2; k++) s += `<path d="M${cx + k * 22} ${base - 126} Q${cx + k * 12} ${base - 126 - r * 1.1} ${cx} ${base - 126 - r * 1.42}" stroke="${P[0] === '#101530' ? '#5a3a40' : '#F3E3C8'}" stroke-width="2" fill="none" opacity="0.7"/>`;
  s += `<rect x="${cx - 9}" y="${base - 126 - r * 1.45 - 24}" width="18" height="24" fill="${P[5]}"/><path d="M${cx - 11} ${base - 126 - r * 1.45 - 24} L${cx} ${base - 126 - r * 1.45 - 44} L${cx + 11} ${base - 126 - r * 1.45 - 24} Z" fill="${P[4]}"/>`;
  // campanile
  const bx = cx + (rnd() < 0.5 ? -120 : 100);
  s += `<rect x="${bx}" y="${base - 210}" width="30" height="210" fill="${P[4]}"/><rect x="${bx}" y="${base - 210}" width="9" height="210" fill="${P[5]}" opacity="0.6"/>`;
  s += `<rect x="${bx + 8}" y="${base - 196}" width="14" height="22" rx="7" fill="${P[6]}"/><path d="M${bx - 3} ${base - 210} h36 l-18 -26 Z" fill="${P[6]}"/>`;
  // cipressi
  for (let i = 0; i < 3; i++){
    const tx = rnd() < 0.5 ? 14 + rnd() * 60 : 330 + rnd() * 60, th = 80 + rnd() * 50;
    s += `<path d="M${tx} ${base} C${tx - 14} ${base - th * 0.5} ${tx - 6} ${base - th * 0.9} ${tx} ${base - th} C${tx + 6} ${base - th * 0.9} ${tx + 14} ${base - th * 0.5} ${tx} ${base} Z" fill="${P[6]}"/>`;
  }
  return s;
}

function landmarkModerna(rnd, P, base, time, port){
  let s = '';
  const kind = rnd() < 0.6 || port ? 'porto' : 'mulini';
  if (kind === 'porto'){
    // mare
    s += `<rect x="0" y="${base - 6}" width="400" height="80" fill="${P[3]}" opacity="0.8"/>`;
    for (let i = 0; i < 6; i++) s += `<path class="wave" d="M${rnd() * 360} ${base + 6 + i * 10} q10 -4 20 0 t20 0" stroke="${P[2]}" stroke-width="1.5" fill="none" opacity="0.5"/>`;
    // veliero
    const sx = 90 + rnd() * 120, sy = base + 4;
    s += `<g class="bob"><path d="M${sx - 70} ${sy - 22} L${sx + 80} ${sy - 22} L${sx + 60} ${sy} L${sx - 55} ${sy} Z" fill="${P[6]}"/>`;
    s += `<path d="M${sx + 80} ${sy - 22} L${sx + 100} ${sy - 36}" stroke="${P[6]}" stroke-width="3"/>`;
    [[-35, 120], [10, 150], [52, 110]].forEach(([dx, mh]) => {
      s += `<path d="M${sx + dx} ${sy - 22} v-${mh}" stroke="${P[6]}" stroke-width="3"/>`;
      for (let k = 0; k < 3; k++){
        const yy = sy - 30 - mh + 12 + k * (mh / 3.3), sw = 34 - k * 3;
        s += `<path d="M${sx + dx - sw / 2} ${yy} Q${sx + dx} ${yy + 6} ${sx + dx + sw / 2} ${yy} L${sx + dx + sw / 2 + 2} ${yy + mh / 4} Q${sx + dx} ${yy + mh / 4 + 8} ${sx + dx - sw / 2 - 2} ${yy + mh / 4} Z" fill="${P[5]}"/>`;
      }
    });
    s += `<path class="flag" d="M${sx + 10} ${sy - 172} l20 5 l-20 5 Z" fill="#B23A3A"/></g>`;
    // faro
    const lx = rnd() < 0.5 ? 330 : 30;
    s += `<path d="M${lx - 16} ${base} L${lx - 9} ${base - 150} L${lx + 9} ${base - 150} L${lx + 16} ${base} Z" fill="${P[4]}"/>`;
    for (let k = 0; k < 3; k++) s += `<path d="M${lx - 14 + k * 2.3} ${base - 30 - k * 40} h${28 - k * 4.6}" stroke="#B23A3A" stroke-width="10" opacity="0.8"/>`;
    s += `<rect x="${lx - 11}" y="${base - 172}" width="22" height="22" fill="${P[7]}" class="glow-win"/><path d="M${lx - 14} ${base - 172} L${lx} ${base - 188} L${lx + 14} ${base - 172} Z" fill="${P[6]}"/>`;
    if (time !== 'giorno') s += `<path class="beam" d="M${lx} ${base - 161} L${lx + (lx > 200 ? -220 : 220)} ${base - 200} L${lx + (lx > 200 ? -220 : 220)} ${base - 130} Z" fill="${P[7]}" opacity="0.18"/>`;
  } else {
    for (let i = 0; i < 3; i++){
      const mx = 70 + i * 120 + rnd() * 30, mh = 110 + rnd() * 30;
      s += `<path d="M${mx - 18} ${base} L${mx - 10} ${base - mh} L${mx + 10} ${base - mh} L${mx + 18} ${base} Z" fill="${P[4]}"/>`;
      s += `<path d="M${mx - 12} ${base - mh} L${mx} ${base - mh - 18} L${mx + 12} ${base - mh} Z" fill="${P[6]}"/>`;
      s += `<g class="spin" style="transform-origin:${mx}px ${base - mh}px">`;
      for (let k = 0; k < 4; k++) s += `<rect x="${mx - 4}" y="${base - mh - 62}" width="8" height="62" fill="${P[6]}" transform="rotate(${k * 90 + i * 20} ${mx} ${base - mh})"/><rect x="${mx + 4}" y="${base - mh - 58}" width="12" height="44" fill="${P[5]}" opacity="0.9" transform="rotate(${k * 90 + i * 20} ${mx} ${base - mh})"/>`;
      s += `</g><circle cx="${mx}" cy="${base - mh}" r="5" fill="${P[6]}"/>`;
    }
  }
  return s;
}

function landmarkContemporanea(rnd, P, base, time){
  let s = '';
  let x = -10;
  while (x < 410){
    const w = 26 + rnd() * 34, h = 60 + rnd() * 190;
    const tall = h > 190;
    s += `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${rnd() < 0.5 ? P[4] : P[5]}"/>`;
    if (tall && rnd() < 0.6) s += `<path d="M${x + w / 2} ${base - h} v-30" stroke="${P[4]}" stroke-width="2"/><circle class="blink" cx="${x + w / 2}" cy="${base - h - 30}" r="2.5" fill="#FF5A5A"/>`;
    // finestre
    const lit = time === 'notte' ? 0.45 : time === 'tramonto' ? 0.25 : 0.06;
    for (let wy = base - h + 8; wy < base - 10; wy += 12){
      for (let wx = x + 5; wx < x + w - 6; wx += 9){
        if (rnd() < lit) s += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="4" height="6" fill="${P[7]}" opacity="${(0.6 + rnd() * 0.4).toFixed(2)}"/>`;
      }
    }
    x += w + 2 + rnd() * 6;
  }
  // ciminiere con fumo
  for (let i = 0; i < 2; i++){
    const cx = 40 + rnd() * 320;
    s += `<path d="M${cx - 9} ${base} L${cx - 6} ${base - 150} L${cx + 6} ${base - 150} L${cx + 9} ${base} Z" fill="${P[6]}"/>`;
    s += `<path d="M${cx - 6} ${base - 140} h12" stroke="#B23A3A" stroke-width="5"/>`;
    for (let k = 0; k < 3; k++) s += `<circle class="smoke" style="animation-delay:${k * 1.3}s" cx="${cx + k * 8}" cy="${base - 162 - k * 14}" r="${9 + k * 5}" fill="${P[2]}" opacity="0.35"/>`;
  }
  return s;
}

// --- oggetto in primo piano, secondo il tema (base y = ground) ---
function themeProp(theme, rnd, P, g){
  const c = P[6], x = 300 + rnd() * 40;
  switch (theme){
    case 'scienza': // cannocchiale su treppiede
      return `<g><path d="M${x} ${g - 62} l-30 62 M${x} ${g - 62} l30 62 M${x} ${g - 62} l4 62" stroke="${c}" stroke-width="4"/><g transform="rotate(-32 ${x} ${g - 66})"><rect x="${x - 56}" y="${g - 75}" width="96" height="16" rx="3" fill="${c}"/><rect x="${x + 36}" y="${g - 80}" width="18" height="26" rx="3" fill="${c}"/><rect x="${x - 66}" y="${g - 71}" width="12" height="8" fill="${c}"/></g><circle cx="${x}" cy="${g - 64}" r="6" fill="${P[5]}"/></g>`;
    case 'tecnologia': { // ingranaggi
      const gear = (cx, cy, r, n, cls) => {
        let d = '';
        for (let i = 0; i < n; i++){
          const a = i / n * Math.PI * 2;
          d += `<rect x="${cx - 5}" y="${cy - r - 9}" width="10" height="14" fill="${c}" transform="rotate(${a * 180 / Math.PI} ${cx} ${cy})"/>`;
        }
        return `<g class="${cls}" style="transform-origin:${cx}px ${cy}px">${d}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.35}" fill="${P[5]}"/></g>`;
      };
      return gear(x, g - 34, 30, 10, 'spin') + gear(x - 50, g - 18, 18, 7, 'spin-rev');
    }
    case 'arte': // cavalletto con quadro
      return `<g><path d="M${x} ${g - 110} l-26 110 M${x} ${g - 110} l26 110 M${x} ${g - 110} l6 110" stroke="${c}" stroke-width="4"/><rect x="${x - 38}" y="${g - 96}" width="76" height="58" fill="${c}"/><rect x="${x - 32}" y="${g - 90}" width="64" height="46" fill="${P[5]}"/><path d="M${x - 32} ${g - 50} l18 -18 l14 12 l12 -16 l20 22 Z" fill="${P[4]}"/><circle cx="${x + 14}" cy="${g - 78}" r="6" fill="${P[7]}"/></g>`;
    case 'cibo': // anfora e ciotola
      return `<g><path d="M${x - 14} ${g - 92} h28 l-4 10 c22 10 26 46 8 70 l-6 12 h-24 l-6 -12 c-18 -24 -14 -60 8 -70 Z" fill="${c}"/><path d="M${x - 10} ${g - 80} c-16 0 -18 22 -6 26 M${x + 10} ${g - 80} c16 0 18 22 6 26" stroke="${c}" stroke-width="4" fill="none"/><path d="M${x - 70} ${g - 18} h48 a24 18 0 0 1 -48 0 Z" fill="${c}"/></g>`;
    case 'guerre': // stendardi e lance
      return `<g><path d="M${x - 20} ${g} L${x + 20} ${g - 120} M${x + 20} ${g} L${x - 20} ${g - 120}" stroke="${c}" stroke-width="4"/><path d="M${x + 20} ${g - 120} l-4 -14 l10 6 Z M${x - 20} ${g - 120} l-6 -12 l10 2 Z" fill="${c}"/><path d="M${x - 26} ${g - 52} h52 v26 a26 30 0 0 1 -52 0 Z" fill="${c}"/><path d="M${x} ${g - 50} v40 M${x - 18} ${g - 36} h36" stroke="${P[5]}" stroke-width="4"/><path class="flag" d="M${x - 50} ${g - 140} v140 M${x - 50} ${g - 140} h40 l-10 14 l10 14 h-40" stroke="${c}" stroke-width="3" fill="#8B3A3A"/></g>`;
    case 'politica': // corona su colonna
      return `<g><rect x="${x - 16}" y="${g - 70}" width="32" height="70" fill="${c}"/><rect x="${x - 24}" y="${g - 80}" width="48" height="12" fill="${c}"/><path d="M${x - 24} ${g - 84} l0 -30 l12 16 l12 -24 l12 24 l12 -16 l0 30 Z" fill="#C9A23A"/><circle cx="${x}" cy="${g - 112}" r="4" fill="#C9A23A"/></g>`;
    case 'religione': // campanella e candele
      return `<g><path d="M${x - 30} ${g} v-110 h60 v110 M${x - 36} ${g - 110} l36 -30 l36 30" stroke="${c}" stroke-width="5" fill="none"/><path class="swing" style="transform-origin:${x}px ${g - 104}px" d="M${x - 18} ${g - 62} c0 -40 36 -40 36 0 l6 8 h-48 Z" fill="${c}"/><circle cx="${x}" cy="${g - 48}" r="5" fill="${c}"/></g>`;
    case 'esplorazioni': // mappamondo
      return `<g><path d="M${x - 30} ${g} h60 M${x} ${g} v-22" stroke="${c}" stroke-width="5"/><circle cx="${x}" cy="${g - 62}" r="38" fill="${c}"/><path d="M${x - 38} ${g - 62} h76 M${x} ${g - 100} c-24 20 -24 56 0 76 M${x} ${g - 100} c24 20 24 56 0 76" stroke="${P[5]}" stroke-width="2.5" fill="none"/><path d="M${x - 44} ${g - 62} a44 44 0 0 1 88 0" stroke="${c}" stroke-width="4" fill="none" transform="rotate(-20 ${x} ${g - 62})"/></g>`;
    case 'economia': // bilancia e monete
      return `<g><path d="M${x} ${g} v-110 M${x - 22} ${g} h44 M${x - 50} ${g - 100} h100" stroke="${c}" stroke-width="5"/><path d="M${x - 50} ${g - 100} l-16 40 h32 Z M${x + 50} ${g - 100} l-16 40 h32 Z" stroke="${c}" stroke-width="2" fill="none"/><path d="M${x - 70} ${g - 60} a20 10 0 0 0 40 0 Z M${x + 30} ${g - 60} a20 10 0 0 0 40 0 Z" fill="${c}"/>${[0, 1, 2, 3].map(k => `<ellipse cx="${x - 80}" cy="${g - 6 - k * 7}" rx="16" ry="5" fill="#C9A23A" stroke="${c}"/>`).join('')}</g>`;
    case 'vita': // lanterna su palo
      return `<g><path d="M${x} ${g} v-120 h24" stroke="${c}" stroke-width="5" fill="none"/><path d="M${x + 24} ${g - 120} v8" stroke="${c}" stroke-width="2"/><path d="M${x + 14} ${g - 112} h20 l-4 30 h-12 Z" fill="${c}"/><rect x="${x + 18}" y="${g - 106}" width="12" height="18" fill="${P[7]}" class="glow-win"/><circle cx="${x + 24}" cy="${g - 97}" r="26" fill="${P[7]}" opacity="0.14" class="glow-win"/></g>`;
    case 'miti': { // serpente marino tra le onde
      return `<g>${[0, 1, 2].map(k => `<path d="M${x - 90 + k * 40} ${g} a18 26 0 0 1 36 0" stroke="${c}" stroke-width="12" fill="none" stroke-linecap="round"/>`).join('')}<path d="M${x + 30} ${g} c0 -40 10 -70 34 -74 c12 -2 16 8 8 12 c-10 4 -18 20 -18 62" fill="${c}"/><circle cx="${x + 62}" cy="${g - 70}" r="2.5" fill="${P[7]}"/></g>`;
    }
    default: // clessidra
      return `<g><path d="M${x - 30} ${g - 104} h60 M${x - 30} ${g} h60" stroke="${c}" stroke-width="7"/><path d="M${x - 24} ${g - 100} v96 M${x + 24} ${g - 100} v96" stroke="${c}" stroke-width="4"/><path d="M${x - 17} ${g - 98} h34 L${x + 3} ${g - 52} L${x + 17} ${g - 6} h-34 L${x - 3} ${g - 52} Z" fill="${P[5]}" stroke="${c}" stroke-width="3"/><path d="M${x - 9} ${g - 80} h18 L${x} ${g - 58} Z M${x - 13} ${g - 7} h26 L${x} ${g - 26} Z" fill="${P[7]}"/><path d="M${x} ${g - 52} v24" stroke="${P[7]}" stroke-width="1.5"/></g>`;
  }
}

// costellazione per i miti: linee tra stelle nel cielo
function constellation(rnd){
  const pts = Array.from({ length: 6 }, (_, i) => [70 + i * 48 + rnd() * 20, 70 + rnd() * 80]);
  return `<g class="twinkle" opacity="0.8"><path d="M${pts.map(p => p.map(n => n.toFixed(0)).join(' ')).join(' L')}" stroke="#F6EFD2" stroke-width="0.8" fill="none" opacity="0.5"/>${pts.map(p => `<circle cx="${p[0].toFixed(0)}" cy="${p[1].toFixed(0)}" r="2.2" fill="#FFF8DC"/>`).join('')}</g>`;
}

// --- ambientazioni: mare, montagna, neve, deserto ---
// Oltre all'epoca, il paesaggio segue l'argomento: una curiosità di navi va in mare, una
// sull'Himalaya tra le vette, una al Polo nella neve, una sulle piramidi tra le dune.
// Si decide dalle parole del titolo, del testo e del luogo; SCENE_SETTING_FIX corregge
// i casi in cui le parole ingannano («navigare» in internet, lo sbarco sulla Luna…).
const SCENE_SETTINGS = [
  ['neve', /\b(neve|nevi|nevicat\w*|ghiaccio|ghiacci|ghiacciai\w*|iceberg|polo (sud|nord)|polare|antartid\w*|antartic\w*|artic\w*|siberia\w*|bufera|tormenta)\b/],
  ['deserto', /\b(desert\w*|sahara|dun[ae]|cammell\w*|oasi|carovan\w*|piramid\w*|egizi\w*|egizian\w*|faraon\w*|mummi\w*|egitto|nilo|mesopotami\w*|babilon\w*|sumer\w*|mecca|giza)\b/],
  ['mare', /\b(nave|navi|navigator\w*|naviganti|mare|mari|oceano|oceani|porto|flotta|flotte|vascell\w*|velier\w*|caravell\w*|naufrag\w*|pirat\w*|traversata|marinai|transatlantic\w*|zattera|scialupp\w*|sbarc\w*)\b/],
  ['montagna', /\b(alpi|monte|monti|montagn\w*|vetta|vette|valico|himalaya|ande|everest|vulcano|vesuvio|etna|pirenei)\b/]
];
const SCENE_SETTING_FIX = {
  'f-2': 'mare', 'f-226': 'mare', // i porti di Alessandria
  'f-5': null, 'f-254': null, 'f-346': null, 'f-413': null, 'f-446': null,
  'f-503': null, 'f-559': null, 'f-588': null, 'f-624': null
};
function sceneSetting(fact){
  if (fact.id in SCENE_SETTING_FIX) return SCENE_SETTING_FIX[fact.id];
  const words = `${fact.title || ''} ${fact.text || ''} ${(fact.place && fact.place.name) || ''}`.toLowerCase();
  for (const [name, re] of SCENE_SETTINGS) if (re.test(words)) return name;
  return null;
}

// mescola due colori #rrggbb (t = 0 il primo, 1 il secondo)
function mixColor(a, b, t){
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = s => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

// vette frastagliate con la neve in cima
function mountainRange(rnd, P, base, time){
  let s = '';
  const snow = time === 'notte' ? mixColor(P[3], '#DDE4F0', 0.45) : time === 'tramonto' ? mixColor(P[2], '#FFFFFF', 0.4) : '#F7F9FC';
  const peaks = 4 + Math.floor(rnd() * 2);
  for (let i = 0; i < peaks; i++){
    const cx = -30 + i * (460 / peaks) + rnd() * 40, h = 170 + rnd() * 120, half = 80 + rnd() * 50;
    const top = base - h, sh = 0.28 + rnd() * 0.1; // quota della neve
    s += `<path d="M${cx - half} ${base} L${cx - half * 0.35} ${top + h * 0.45} L${cx - half * 0.15} ${top + h * 0.3} L${cx} ${top} L${cx + half * 0.3} ${top + h * 0.38} L${cx + half * 0.5} ${top + h * 0.33} L${cx + half} ${base} Z" fill="${i % 2 ? P[3] : mixColor(P[3], P[4], 0.3)}"/>`;
    const k = sh; // la neve segue il profilo della vetta fino a quota k
    s += `<path d="M${cx - half * 0.15 * k / 0.3} ${top + h * k} L${cx} ${top} L${cx + half * 0.3 * k / 0.38} ${top + h * k} l-12 -10 l-10 12 l-12 -14 l-10 10 Z" fill="${snow}" opacity="0.92"/>`;
  }
  return s;
}

// dune lunghe e morbide, con una carovana che le attraversa
function dunes(rnd, P, base, time){
  const sand = mixColor(P[3], time === 'notte' ? '#6A5A7A' : '#E8BE7A', time === 'notte' ? 0.25 : 0.55);
  const sand2 = mixColor(P[5], time === 'notte' ? '#5A4A66' : '#D9A35E', time === 'notte' ? 0.25 : 0.5);
  let s = `<path d="${pathHills(rnd, base + 10, 60, 3)}" fill="${sand}"/>`;
  s += `<path d="${pathHills(rnd, base + 40, 40, 2)}" fill="${sand2}" opacity="0.9"/>`;
  const cx = 60 + rnd() * 220, cy = base + 8;
  for (let i = 0; i < 3; i++){
    const x = cx + i * 26;
    s += `<path d="M${x} ${cy} v-9 c0 -6 3 -9 6 -9 c2 -5 6 -5 8 0 c3 -2 6 0 6 4 l4 -4 l2 2 l-4 6 v10 M${x + 14} ${cy} v-8" stroke="${P[6]}" stroke-width="2.2" fill="none" opacity="0.75"/>`;
  }
  return s;
}

// navi diverse per ogni epoca, con la linea di galleggiamento in y
function shipSvg(era, rnd, P, x, y){
  const c = P[6], sail = mixColor(P[2], '#FFFFFF', 0.4);
  switch (era){
    case 'antichita': { // trireme: scafo lungo, remi, vela quadra a righe, prua a rostro
      let s = `<path d="M${x - 90} ${y - 18} L${x + 70} ${y - 18} L${x + 96} ${y - 8} L${x + 70} ${y} L${x - 70} ${y} Q${x - 92} ${y - 6} ${x - 100} ${y - 30} Z" fill="${c}"/>`;
      for (let k = 0; k < 11; k++) s += `<path d="M${x - 66 + k * 13} ${y - 6} l-8 16" stroke="${c}" stroke-width="2"/>`;
      s += `<path d="M${x} ${y - 18} v-96" stroke="${c}" stroke-width="4"/><path d="M${x - 44} ${y - 108} h88 l-6 70 h-76 Z" fill="${sail}"/>`;
      s += `<path d="M${x - 40} ${y - 84} h80 M${x - 38} ${y - 62} h76" stroke="#9E3A2E" stroke-width="7" opacity="0.8"/>`;
      return `<g class="bob">${s}<circle cx="${x + 74}" cy="${y - 12}" r="3" fill="${P[5]}"/></g>`;
    }
    case 'medioevo': { // cocca: scafo tondo, castelli a prua e poppa, un albero
      let s = `<path d="M${x - 70} ${y - 34} Q${x - 66} ${y} ${x - 40} ${y} L${x + 46} ${y} Q${x + 72} ${y} ${x + 78} ${y - 34} Z" fill="${c}"/>`;
      s += `<rect x="${x - 72}" y="${y - 50}" width="30" height="16" fill="${c}"/><rect x="${x + 50}" y="${y - 48}" width="26" height="14" fill="${c}"/>`;
      s += `<path d="M${x} ${y - 34} v-120" stroke="${c}" stroke-width="4"/><path d="M${x - 40} ${y - 140} Q${x} ${y - 128} ${x + 40} ${y - 140} L${x + 44} ${y - 60} Q${x} ${y - 48} ${x - 44} ${y - 60} Z" fill="${sail}"/>`;
      s += `<path d="M${x} ${y - 132} v74 M${x - 30} ${y - 98} h60" stroke="#9E3A2E" stroke-width="6" opacity="0.75"/>`;
      return `<g class="bob">${s}<path class="flag" d="M${x} ${y - 154} l18 5 l-18 5 Z" fill="#B23A3A"/></g>`;
    }
    case 'rinascimento': { // caravella: vele latine triangolari su tre alberi
      let s = `<path d="M${x - 80} ${y - 30} L${x - 66} ${y - 30} L${x - 50} ${y} L${x + 54} ${y} Q${x + 80} ${y - 10} ${x + 86} ${y - 30} Z" fill="${c}"/>`;
      s += `<rect x="${x - 84}" y="${y - 44}" width="36" height="14" fill="${c}"/>`;
      [[-46, 104], [6, 130], [52, 92]].forEach(([dx, mh], i) => {
        s += `<path d="M${x + dx} ${y - 30} v-${mh}" stroke="${c}" stroke-width="3"/>`;
        if (i === 1) s += `<path d="M${x + dx - 30} ${y - 30 - mh + 16} Q${x + dx} ${y - 30 - mh + 26} ${x + dx + 30} ${y - 30 - mh + 16} L${x + dx + 32} ${y - 62} Q${x + dx} ${y - 54} ${x + dx - 32} ${y - 62} Z" fill="${sail}"/><path d="M${x + dx} ${y - 30 - mh + 34} m-9 14 h18 m-9 -9 v18" stroke="#9E3A2E" stroke-width="4"/>`;
        else s += `<path d="M${x + dx - 34} ${y - 50} L${x + dx + 14} ${y - 30 - mh + 4} L${x + dx + 4} ${y - 44} Z" fill="${sail}"/>`;
      });
      return `<g class="bob">${s}<path class="flag" d="M${x + 6} ${y - 160} l18 5 l-18 5 Z" fill="#B23A3A"/></g>`;
    }
    case 'contemporanea': { // piroscafo con due ciminiere che fumano
      let s = `<path d="M${x - 110} ${y - 30} L${x + 104} ${y - 30} L${x + 88} ${y} L${x - 96} ${y} Z" fill="${c}"/>`;
      s += `<rect x="${x - 70}" y="${y - 50}" width="130" height="20" fill="${P[5]}"/><rect x="${x - 50}" y="${y - 64}" width="88" height="14" fill="${P[5]}"/>`;
      for (let k = 0; k < 9; k++) s += `<circle cx="${x - 62 + k * 14}" cy="${y - 40}" r="2.5" fill="${P[7]}" opacity="0.7"/>`;
      [-30, 14].forEach((dx, i) => {
        s += `<path d="M${x + dx - 9} ${y - 64} L${x + dx - 7} ${y - 100} h16 L${x + dx + 9} ${y - 64} Z" fill="${c}"/><path d="M${x + dx - 7} ${y - 94} h16" stroke="#B23A3A" stroke-width="6"/>`;
        for (let k = 0; k < 2; k++) s += `<circle class="smoke" style="animation-delay:${(i * 0.8 + k * 1.6).toFixed(1)}s" cx="${x + dx + k * 8}" cy="${y - 112 - k * 12}" r="${8 + k * 4}" fill="${P[2]}" opacity="0.35"/>`;
      });
      return `<g class="bob">${s}</g>`;
    }
    default: return null; // l'età moderna ha già il veliero del porto
  }
}

// il mare al posto del monumento: acqua, onde, una nave dell'epoca e una costa lontana
function seaMid(rnd, P, base, era, time){
  if (era === 'moderna') return null;
  const water = mixColor(P[3], P[0], 0.35);
  let s = `<path d="M-10 ${base - 6} Q60 ${base - 70} 130 ${base - 30} Q170 ${base - 10} 200 ${base - 6} Z" fill="${P[4]}" opacity="0.8" transform="translate(${rnd() < 0.5 ? 0 : 210} 0)"/>`;
  s += `<rect x="0" y="${base - 6}" width="400" height="90" fill="${water}"/>`;
  s += `<rect x="0" y="${base - 6}" width="400" height="3" fill="${P[2]}" opacity="0.35"/>`;
  for (let i = 0; i < 8; i++) s += `<path class="wave" style="animation-delay:-${(rnd() * 3).toFixed(1)}s" d="M${(rnd() * 360).toFixed(0)} ${base + 4 + i * 9} q10 -4 20 0 t20 0" stroke="${P[2]}" stroke-width="1.5" fill="none" opacity="0.5"/>`;
  // riflesso dell'astro sull'acqua
  if (time !== 'giorno') s += `<rect x="${140 + rnd() * 120}" y="${base}" width="40" height="60" fill="${P[2]}" opacity="0.12"/>`;
  return s + shipSvg(era, rnd, P, 130 + rnd() * 130, base + 10);
}

// un paesaggio innevato: abeti, terreno bianco e fiocchi che scendono
function snowPines(rnd, P, ground){
  let s = '';
  for (let i = 0; i < 5; i++){
    const x = rnd() < 0.5 ? 10 + rnd() * 110 : 260 + rnd() * 130, h = 50 + rnd() * 60;
    s += `<path d="M${x} ${ground - h} L${x - h * 0.32} ${ground - 4} H${x + h * 0.32} Z" fill="${mixColor(P[6], '#2E5A4A', 0.35)}"/><path d="M${x} ${ground - h} l-${(h * 0.12).toFixed(1)} ${(h * 0.35).toFixed(1)} h${(h * 0.24).toFixed(1)} Z" fill="#F7F9FC" opacity="0.85"/>`;
  }
  return s;
}
function snowfall(rnd){
  let s = '';
  for (let i = 0; i < 40; i++){
    s += `<circle class="snowflake" style="animation-delay:-${(rnd() * 8).toFixed(1)}s;animation-duration:${(6 + rnd() * 5).toFixed(1)}s" cx="${(rnd() * 400).toFixed(0)}" cy="${(rnd() * 560).toFixed(0)}" r="${(1 + rnd() * 1.8).toFixed(1)}" fill="#FFFFFF" opacity="${(0.5 + rnd() * 0.5).toFixed(2)}"/>`;
  }
  return `<g class="l-snow">${s}</g>`;
}

// qualcosa nel cielo, ogni tanto: una mongolfiera nell'età moderna, un aereo nel Novecento
function skyExtra(era, rnd, P, time){
  if (time === 'notte') return '';
  if (era === 'moderna' && rnd() < 0.3){
    const x = 70 + rnd() * 260, y = 130 + rnd() * 90;
    return `<g class="bob" opacity="0.9"><path d="M${x} ${y + 34} C${x - 40} ${y + 6} ${x - 34} ${y - 40} ${x} ${y - 40} C${x + 34} ${y - 40} ${x + 40} ${y + 6} ${x} ${y + 34} Z" fill="#B5533A"/><path d="M${x} ${y - 40} C${x - 14} ${y - 20} ${x - 12} ${y + 14} ${x} ${y + 34} C${x + 12} ${y + 14} ${x + 14} ${y - 20} ${x} ${y - 40}" fill="#E2B04A"/><path d="M${x - 6} ${y + 34} l-2 14 M${x + 6} ${y + 34} l2 14" stroke="${P[6]}" stroke-width="1.2"/><rect x="${x - 9}" y="${y + 48}" width="18" height="10" fill="${P[6]}"/></g>`;
  }
  if (era === 'contemporanea' && rnd() < 0.35){
    const x = 60 + rnd() * 220, y = 90 + rnd() * 90;
    return `<g class="drift" style="animation-duration:60s" opacity="0.85"><path d="M${x - 260} ${y + 1} H${x - 26}" stroke="#FFFFFF" stroke-width="2.5" opacity="0.5"/><path d="M${x - 26} ${y} h46 q8 0 8 3 q0 3 -8 3 h-46 Z M${x - 4} ${y + 2} l-14 16 h6 l18 -16 Z M${x - 4} ${y + 2} l-10 -10 h5 l14 10 Z M${x - 26} ${y} l-6 -10 h5 l8 10 Z" fill="${P[6]}"/></g>`;
  }
  return '';
}

function sceneSvg(fact, opts = {}){
  const rnd = seededRandom(hashString(fact.id || fact.title || 'x'));
  const era = SCENE_PALETTES[fact.era] ? fact.era : 'moderna';
  let time = opts.time || SCENE_TIMES[Math.floor(rnd() * 3)];
  // col tema chiaro niente cieli notturni: stonerebbero con la carta chiara sotto
  if (!opts.time && time === 'notte' && document.documentElement.dataset.theme === 'light') time = 'giorno';
  const P = SCENE_PALETTES[era][time];
  const uid = 's' + (++sceneCounter);
  const theme = (fact.themes && fact.themes[0]) || null;
  const horizon = 420;

  let sky = '';
  if (time === 'notte'){
    for (let i = 0; i < 70; i++){
      const r = rnd() < 0.15 ? 1.6 : 0.8;
      sky += `<circle cx="${(rnd() * 400).toFixed(0)}" cy="${(rnd() * 330).toFixed(0)}" r="${r}" fill="#FFF8E8" opacity="${(0.4 + rnd() * 0.6).toFixed(2)}"${rnd() < 0.3 ? ' class="twinkle" style="animation-delay:' + (rnd() * 3).toFixed(1) + 's"' : ''}/>`;
    }
  }
  const sunX = 60 + rnd() * 280;
  const sunY = time === 'giorno' ? 110 + rnd() * 60 : time === 'tramonto' ? 300 + rnd() * 50 : 90 + rnd() * 70;
  const sunR = time === 'notte' ? 22 : time === 'tramonto' ? 46 : 30;
  sky += `<circle cx="${sunX}" cy="${sunY}" r="${sunR * 4}" fill="url(#${uid}g)"/>`;
  sky += `<circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="${P[2]}"/>`;
  if (time === 'notte') sky += `<circle cx="${sunX + sunR * 0.45}" cy="${sunY - sunR * 0.2}" r="${sunR * 0.9}" fill="${P[0]}" opacity="0.92"/>`;
  if (theme === 'miti') sky += constellation(rnd);

  let clouds = '';
  const nClouds = time === 'notte' ? 2 : 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < nClouds; i++){
    const cx = rnd() * 400, cy = 60 + rnd() * 220, w = 50 + rnd() * 70;
    clouds += `<g class="drift" style="animation-duration:${(40 + rnd() * 40).toFixed(0)}s;animation-delay:-${(rnd() * 40).toFixed(0)}s" opacity="${time === 'notte' ? 0.25 : 0.7}"><ellipse cx="${cx}" cy="${cy}" rx="${w}" ry="${w * 0.22}" fill="${time === 'giorno' ? '#FFFFFF' : P[2]}"/><ellipse cx="${cx + w * 0.25}" cy="${cy - w * 0.12}" rx="${w * 0.5}" ry="${w * 0.22}" fill="${time === 'giorno' ? '#FFFFFF' : P[2]}"/></g>`;
  }
  let birds = '';
  if (time !== 'notte'){
    for (let i = 0; i < 4; i++){
      const bx = 40 + rnd() * 320, by = 120 + rnd() * 140;
      birds += `<path class="bird" style="animation-delay:-${(rnd() * 2).toFixed(1)}s" d="M${bx.toFixed(0)} ${by.toFixed(0)} q6 -6 12 0 q6 -6 12 0" stroke="${P[6]}" stroke-width="1.8" fill="none"/>`;
    }
  }

  // l'ambientazione usa un suo numero casuale, così il resto della scena non cambia
  const setting = sceneSetting(fact);
  const rs = seededRandom(hashString(fact.id || fact.title || 'x') ^ 0x5f3759df);
  sky += skyExtra(era, rs, P, time);
  let far = `<path d="${pathHills(rnd, horizon - 40, 90, 5)}" fill="${P[3]}"/>`;
  if (setting === 'montagna' || setting === 'neve') far = mountainRange(rs, P, horizon + 10, time);
  const landmarks = { antichita: landmarkAntichita, medioevo: landmarkMedioevo, rinascimento: landmarkRinascimento, moderna: landmarkModerna, contemporanea: landmarkContemporanea };
  let mid = landmarks[era](rnd, P, horizon, time);
  if (setting === 'mare') mid = seaMid(rs, P, horizon, era, time) || landmarkModerna(rs, P, horizon, time, true);
  if (setting === 'deserto') mid = dunes(rs, P, horizon - 10, time) + (era === 'antichita' ? landmarkAntichita(seededRandom(7), P, horizon) : mid);
  const ground = horizon + 50;
  // il primo piano prende il colore della sabbia o della neve
  let groundColor = P[6];
  if (setting === 'neve') groundColor = mixColor(P[6], time === 'notte' ? '#9AA6C0' : '#E9EEF4', time === 'notte' ? 0.45 : 0.72);
  if (setting === 'deserto') groundColor = mixColor(P[6], '#B98547', time === 'notte' ? 0.25 : 0.45);
  const near = `<path d="${pathHills(rnd, ground, 30, 4)}" fill="${groundColor}"/>` + (setting === 'neve' ? snowPines(rs, P, ground + 14) : '') + themeProp(theme, rnd, P, ground + 8);

  return `<svg class="scene-svg" viewBox="0 0 400 600" preserveAspectRatio="${opts.align || 'xMidYMid slice'}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" data-time="${time}"${setting ? ` data-setting="${setting}"` : ''}>
<defs><linearGradient id="${uid}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P[0]}"/><stop offset="0.75" stop-color="${P[1]}"/></linearGradient>
<radialGradient id="${uid}g"><stop offset="0" stop-color="${P[2]}" stop-opacity="0.55"/><stop offset="1" stop-color="${P[2]}" stop-opacity="0"/></radialGradient>
<linearGradient id="${uid}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P[1]}" stop-opacity="0"/><stop offset="1" stop-color="${P[1]}" stop-opacity="0.55"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#${uid}s)"/>
<g class="l-sky">${sky}${clouds}${birds}</g>
<g class="l-far">${far}<rect y="${horizon - 120}" width="400" height="140" fill="url(#${uid}h)"/></g>
<g class="l-mid">${mid}</g>
<g class="l-near">${near}<rect y="${ground + 30}" width="400" height="200" fill="${groundColor}"/></g>${setting === 'neve' ? snowfall(rs) : ''}
</svg>`;
}

const travelIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v4.5h4.5"/><path d="M12 7.5V12l3 2"/></svg>';
const nextIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

// Le scene si disegnano solo per le schede vicine a quella che si sta guardando, e si
// tolgono a quelle rimaste parecchio indietro (o avanti): scorrendo a lungo la pagina non
// accumula centinaia di illustrazioni. Tornando su una scheda la scena si ridisegna uguale.
const sceneObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    const box = entry.target;
    const fact = findFact(box.dataset.id);
    if (fact && !box.firstElementChild) box.innerHTML = sceneSvg(fact);
  });
}, { rootMargin: '150% 0px' });
const sceneParker = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    const box = entry.target;
    if (!box.isConnected){ sceneObserver.unobserve(box); sceneParker.unobserve(box); return; } // scheda tolta dal feed
    if (!entry.isIntersecting && box.firstElementChild) box.replaceChildren();
  });
}, { rootMargin: '500% 0px' });
function observeScene(box){
  sceneObserver.observe(box);
  sceneParker.observe(box);
}

// "07-14" -> "14 luglio"
const DAY_FORMAT = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long' });
function dayLabel(day){
  const [m, d] = day.split('-').map(Number);
  return DAY_FORMAT.format(new Date(2000, m - 1, d));
}
function yearBigHtml(fact){
  const long = String(fact.year).length > 6;
  const meta = (fact.day ? `<span class="year-day">${escapeHtml(dayLabel(fact.day))}</span>` : '') + placeChip(fact);
  return (meta ? `<div class="year-meta">${meta}</div>` : '') +
    `<span class="year-big${long ? ' long' : ''}" data-id="${fact.id}"></span>`;
}

function themeTagsHtml(fact){
  if (!fact.themes || !fact.themes.length) return '';
  return '<span class="theme-tags">' + fact.themes.map(t => {
    const on = currentTheme === t;
    const label = on ? 'Mostra tutti i temi' : 'Mostra solo il tema ' + THEME_LABELS[t];
    return `<button type="button" class="theme-tag${on ? ' active' : ''}" data-theme="${t}" aria-pressed="${on}" aria-label="${label}">${THEME_SHORT[t]}</button>`;
  }).join('') + '</span>';
}

function buildSlide(fact, i){
  const slide = document.createElement('section');
  slide.className = 'slide';
  slide.dataset.id = fact.id;

  const color = ERA_COLORS[fact.era] || '#8C7A54';
  const eraLabel = ERA_LABELS[fact.era] || fact.era;
  const isSaved = saved.has(fact.id);
  const fromWiki = fact.source === 'wikipedia';

  slide.style.setProperty('--era-c', color);
  slide.innerHTML = `
    <div class="scene" data-id="${fact.id}" role="button" tabindex="-1" aria-label="Viaggia nel tempo"></div>
    <div class="card">
      <div class="head-row">
        <button type="button" class="tab" data-era="${fact.era}" aria-label="${currentEra === fact.era ? 'Mostra tutte le epoche' : 'Mostra solo ' + eraLabel}">${eraLabel}</button>
        ${themeTagsHtml(fact)}
      </div>
      ${yearBigHtml(fact)}
      <h2 class="title" data-id="${fact.id}"></h2>
      <p class="body-text" data-id="${fact.id}"></p>
      <button type="button" class="more-text" aria-expanded="false" hidden>Leggi tutto</button>
      <div class="src-row">
        ${fact.wiki ? wikiLinkHtml(fact) : fromWiki ? `<div class="wiki-source"><span class="src-k">Fonte</span> <span class="src-v">Wikipedia, CC BY-SA</span></div>` : ''}
        ${listenButton(fact.id, false)}
      </div>
      <div class="foot-row">
        <span class="year"></span>
        <button type="button" class="travel" data-id="${fact.id}">${travelIcon}<span>Viaggia<span class="travel-year"> nel ${escapeHtml(String(fact.year))}</span></span></button>
        <div class="actions">
          <button type="button" class="actionbtn save${isSaved ? ' active' : ''}" aria-pressed="${isSaved}" data-id="${fact.id}">${heartIcon(isSaved)}<span>${isSaved ? 'salvata' : 'salva'}</span></button>
          <button type="button" class="actionbtn share" data-id="${fact.id}" aria-label="Condividi">${shareIcon}<span>condividi</span></button>
        </div>
      </div>
    </div>
    ${i === 0 && !hintShown ? '<div class="hint">scorri per scoprire ↑</div>' : ''}
  `;
  slide.querySelector('.title').textContent = fact.title;
  slide.querySelector('.body-text').textContent = fact.text;
  slide.querySelector('.year').textContent = fact.year;
  slide.querySelector('.year-big').textContent = fact.year;
  observeScene(slide.querySelector('.scene'));
  return slide;
}

// fade-in + progress bar color, tracks whichever card is centered
// «Leggi tutto» compare solo se il testo è davvero tagliato
function checkClamp(slide){
  const text = slide.querySelector('.body-text');
  const more = slide.querySelector('.more-text');
  if (!text || !more || more.getAttribute('aria-expanded') === 'true') return;
  more.hidden = text.scrollHeight <= text.clientHeight + 2;
}
feed.addEventListener('click', (e) => {
  const more = e.target.closest('.more-text');
  if (!more) return;
  const open = more.getAttribute('aria-expanded') !== 'true';
  more.setAttribute('aria-expanded', String(open));
  more.textContent = open ? 'Riduci' : 'Leggi tutto';
  more.closest('.card').classList.toggle('expanded', open);
});
const viewObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    const el = entry.target;
    if (!(entry.isIntersecting && entry.intersectionRatio > 0.6)){
      clearTimeout(readTimers.get(el));
      readTimers.delete(el);
    }
    if (entry.isIntersecting && entry.intersectionRatio > 0.6){
      entry.target.classList.add('in-view');
      checkClamp(el);
      if (el.dataset.id && !readTimers.has(el)){
        readTimers.set(el, setTimeout(() => { readTimers.delete(el); markRead(el.dataset.id); }, READ_AFTER_MS));
      }
      const fact = findFact(entry.target.dataset.id);
      if (fact && progressThumb){ progressThumb.style.background = ERA_COLORS[fact.era] || '#E9B95B'; progressThumb.style.color = progressThumb.style.background; }
      const hintEl = document.querySelector('.hint');
      if (hintEl && entry.target !== feed.firstElementChild){
        hintEl.style.opacity = '0';
      }
    }
  });
}, { threshold: [0, 0.6] });

// infinite-scroll style batch loading: renders more cards as the user approaches the end
let sentinel = null;
const loadMoreObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => { if (entry.isIntersecting) renderNextBatch(); });
}, { rootMargin: '1200px 0px' });

// schede visibili con il filtro attuale: FACTS cresce solo in coda, quindi
// l'ordine delle schede già mostrate non cambia quando ne arrivano altre
// Le già lette si aggiungono in coda solo quando Wikipedia non può più dare schede nuove:
// da quel momento FACTS non cresce più, quindi anche così l'ordine resta stabile.
// Con un tema attivo Wikipedia non serve (le sue schede non hanno temi), quindi le già
// lette si accodano subito; finché il tema resta attivo FACTS non riceve rifornimenti.
function viewFacts(){
  const all = (wikiEnabled && !currentTheme) ? FACTS : FACTS.concat(SEEN_FACTS);
  return all.filter(f =>
    (!currentEra || f.era === currentEra) &&
    (!currentTheme || (f.themes && f.themes.includes(currentTheme))));
}

function buildDivider(allRead){
  const slide = document.createElement('section');
  slide.className = 'slide divider-slide';
  slide.innerHTML = `
    <div class="card divider">
      <svg class="divider-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/></svg>
      <h2 class="title"></h2>
      <p class="body-text"></p>
      <button type="button" class="divider-reset">azzera le curiosità lette</button>
    </div>`;
  const where = (currentEra || currentTheme) ? ' con questo filtro' : '';
  slide.querySelector('.title').textContent = allRead ? 'Le hai già lette tutte' : 'Fine delle curiosità nuove';
  slide.querySelector('.body-text').textContent = allRead
    ? `Hai già letto tutte le curiosità${where} disponibili ora. Eccole di nuovo, in un ordine diverso.`
    : `Hai letto tutte le curiosità nuove${where}. Da qui in poi ritrovi quelle che avevi già letto.`;
  slide.querySelector('.divider-reset').addEventListener('click', resetRead);
  return slide;
}

// la prima scheda dell'apertura non ha la dissolvenza (si vede prima); dopo il primo disegno sì
let firstSlideShown = false;
function renderNextBatch(allowTopUp = true){
  const view = viewFacts();
  const start = renderedCount;
  const end = Math.min(view.length, start + BATCH_SIZE);
  const justRendered = end - start;

  for (let i = start; i < end; i++){
    if (view[i].seen && (i === 0 || !view[i - 1].seen)){
      const divider = buildDivider(i === 0);
      feed.appendChild(divider);
      viewObserver.observe(divider);
    }
    const slide = buildSlide(view[i], i);
    if (i === 0 && !firstSlideShown) slide.classList.add('in-view', 'instant');
    feed.appendChild(slide);
    viewObserver.observe(slide);
  }
  if (end > 0) hintShown = true;
  renderedCount = end;
  updateCounter();

  const remaining = view.length - renderedCount;
  if (allowTopUp && wikiEnabled && !currentTheme && remaining < BATCH_SIZE * 3 && !wikiFetchInFlight){
    wikiFetchInFlight = true;
    topUpFromWikipedia(BATCH_SIZE * 4, currentEra).finally(() => {
      wikiFetchInFlight = false;
      // mostra le schede arrivate, senza avviare subito un altro rifornimento: il prossimo
      // parte solo quando ci si avvicina di nuovo alla fine (evita di scaricare tutto l'anno
      // in background con un'epoca che su Wikipedia ha poche voci)
      renderNextBatch(false);
    });
  }

  if (sentinel){ loadMoreObserver.unobserve(sentinel); sentinel = null; }
  // si riosserva l'ultima scheda se sono arrivate schede nuove o Wikipedia può ancora darne;
  // se c'è un fetch in corso, sarà il suo .finally() a richiamare renderNextBatch
  if ((justRendered > 0 || wikiEnabled) && !wikiFetchInFlight && feed.lastElementChild){
    sentinel = feed.lastElementChild;
    loadMoreObserver.observe(sentinel);
  }
}

// ---------- filtri per epoca e per tema ----------
const eraFilterBtn = document.getElementById('eraFilter');
const eraFilterLabel = document.getElementById('eraFilterLabel');
const eraFilterDot = document.getElementById('eraFilterDot');
const eraMenu = document.getElementById('eraMenu');
const themeFilterBtn = document.getElementById('themeFilter');
const themeFilterLabel = document.getElementById('themeFilterLabel');
const themeMenu = document.getElementById('themeMenu');
const checkIcon = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';

// quante curiosità dell'archivio ha ogni tema, tenendo conto dell'epoca scelta
function themeCount(theme){
  return ALL_SEEDS.filter(f => f.themes && f.themes.includes(theme) && (!currentEra || f.era === currentEra)).length;
}

function renderEraMenu(){
  const options = [[null, 'Tutte le epoche']].concat(Object.entries(ERA_LABELS));
  eraMenu.innerHTML = options.map(([era, label]) => `
    <li role="none">
      <button type="button" class="era-option" role="menuitemradio" aria-checked="${currentEra === era}" data-era="${era || ''}">
        <span class="era-dot${era ? '' : ' all'}" style="${era ? '--era-c:' + ERA_COLORS[era] : ''}" aria-hidden="true"></span>
        <span>${label}</span>${checkIcon}
      </button>
    </li>`).join('');
}
function renderThemeMenu(){
  const options = [[null, 'Tutti i temi']].concat(Object.entries(THEME_LABELS));
  themeMenu.innerHTML = options.map(([theme, label]) => {
    const n = theme ? themeCount(theme) : 0;
    return `
    <li role="none">
      <button type="button" class="era-option" role="menuitemradio" aria-checked="${currentTheme === theme}" data-theme="${theme || ''}">
        <span>${label}</span>${theme && ALL_SEEDS.length ? `<span class="opt-count" aria-label="${n} curiosità">${n}</span>` : ''}${checkIcon}
      </button>
    </li>`;
  }).join('');
}

const MENUS = [
  { btn: eraFilterBtn, menu: eraMenu, render: renderEraMenu },
  { btn: themeFilterBtn, menu: themeMenu, render: renderThemeMenu }
];
function openMenu(m){
  MENUS.forEach(other => { if (other !== m) closeMenu(other, false); });
  m.render();
  m.menu.hidden = false;
  m.btn.setAttribute('aria-expanded', 'true');
  const current = m.menu.querySelector('[aria-checked="true"]');
  if (current) current.focus({ preventScroll: true });
}
function closeMenu(m, returnFocus){
  if (m.menu.hidden) return;
  m.menu.hidden = true;
  m.btn.setAttribute('aria-expanded', 'false');
  if (returnFocus) m.btn.focus({ preventScroll: true });
}

// ricostruisce il feed da capo con le sole schede che passano i filtri
function rebuildFeed(){
  if (sentinel){ loadMoreObserver.unobserve(sentinel); sentinel = null; }
  Array.from(feed.children).forEach(el => viewObserver.unobserve(el));
  feed.innerHTML = '';
  renderedCount = 0;
  feed.scrollTop = 0;
  renderNextBatch();
  if (!feed.children.length) feed.appendChild(buildNoResults());
  showTodaySlide();
  updateProgressOnScroll();
}

function filterToast(){
  const parts = [];
  if (currentEra) parts.push(ERA_LABELS[currentEra]);
  if (currentTheme) parts.push(THEME_LABELS[currentTheme]);
  showToast(parts.length ? 'Solo ' + parts.join(' · ') : 'Tutte le curiosità');
}

function setEraFilter(era){
  era = era || null;
  if (era === currentEra) return;
  currentEra = era;

  eraFilterLabel.textContent = era ? ERA_LABELS[era] : 'Tutte le epoche';
  eraFilterDot.classList.toggle('all', !era);
  eraFilterBtn.style.setProperty('--era-c', era ? ERA_COLORS[era] : '');
  eraFilterBtn.classList.toggle('active', !!era);
  eraFilterBtn.setAttribute('aria-label', 'Epoca: ' + eraFilterLabel.textContent + '. Cambia filtro');
  rebuildFeed();
  filterToast();
}

function setThemeFilter(theme){
  theme = theme || null;
  if (theme === currentTheme) return;
  currentTheme = theme;

  themeFilterLabel.textContent = theme ? THEME_LABELS[theme] : 'Tutti i temi';
  themeFilterBtn.classList.toggle('active', !!theme);
  themeFilterBtn.setAttribute('aria-label', 'Tema: ' + themeFilterLabel.textContent + '. Cambia filtro');
  rebuildFeed();
  filterToast();
}

// nessuna curiosità con questa combinazione di epoca e tema
function buildNoResults(){
  const slide = document.createElement('section');
  slide.className = 'slide divider-slide in-view';
  slide.innerHTML = `
    <div class="card divider">
      <svg class="divider-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <h2 class="title">Nessuna curiosità</h2>
      <p class="body-text">Non ci sono ancora curiosità con questa combinazione di epoca e tema.</p>
      <button type="button" class="divider-reset">mostra tutti i temi</button>
    </div>`;
  slide.querySelector('.divider-reset').addEventListener('click', () => setThemeFilter(null));
  return slide;
}

MENUS.forEach(m => {
  m.btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (m.menu.hidden) openMenu(m); else closeMenu(m, false);
  });
  m.menu.addEventListener('keydown', (e) => {
    const opts = Array.from(m.menu.querySelectorAll('.era-option'));
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown'){ e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
    else if (e.key === 'ArrowUp'){ e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
    else if (e.key === 'Escape'){ e.preventDefault(); closeMenu(m, true); }
    else if (e.key === 'Tab'){ closeMenu(m, false); }
  });
});
eraMenu.addEventListener('click', (e) => {
  const opt = e.target.closest('.era-option');
  if (!opt) return;
  closeMenu(MENUS[0], true);
  setEraFilter(opt.dataset.era);
});
themeMenu.addEventListener('click', (e) => {
  const opt = e.target.closest('.era-option');
  if (!opt) return;
  closeMenu(MENUS[1], true);
  setThemeFilter(opt.dataset.theme);
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.topbar-left')) MENUS.forEach(m => closeMenu(m, false));
});

// ---------- scheda arrivata da un link condiviso (?scheda=f-123) ----------
// Chi apre il link trova quella curiosità in cima al feed, con un'etichetta che lo spiega.
// Le schede di Wikipedia si ricostruiscono dal loro id (giorno, anno, posizione), se nel
// frattempo Wikipedia non ha cambiato l'elenco di quel giorno.
const SHARED_PARAM = 'scheda';
const sharedId = new URLSearchParams(location.search).get(SHARED_PARAM);
let sharedFact = null;

async function loadSharedWikiFact(id){
  const m = /^wiki-(\d\d)(\d\d)-/.exec(id);
  if (!m || !wikiEnabled) return null;
  try {
    const day = await fetchWikiDay(Number(m[1]), Number(m[2]));
    return day.find(f => f.id === id) || null;
  } catch (e) {
    return null;
  }
}

function buildSharedSlide(fact){
  const slide = buildSlide(fact, 1);
  slide.classList.add('shared-slide');
  const badge = document.createElement('div');
  badge.className = 'today-badge';
  badge.innerHTML = '<span>Curiosità condivisa con te</span>';
  const card = slide.querySelector('.card');
  card.insertBefore(badge, card.querySelector('.head-row'));
  return slide;
}

// mette una scheda in cima al feed; quella condivisa resta sempre la prima
function pinSlide(slide){
  const shared = feed.querySelector('.shared-slide');
  const before = shared && shared !== slide ? shared.nextElementSibling : feed.firstElementChild;
  if (before === feed.firstElementChild){
    const hint = before && before.querySelector('.hint');
    if (hint) slide.appendChild(hint); // il suggerimento "scorri" resta sulla prima scheda
  }
  // la prima scheda all'apertura compare subito, senza dissolvenza: è quella che si legge per prima
  if (!firstSlideShown && before === feed.firstElementChild) slide.classList.add('in-view', 'instant');
  feed.insertBefore(slide, before);
  if (slide === feed.firstElementChild) feed.scrollTop = 0; // il browser terrebbe ferma la scheda che si stava guardando
  viewObserver.observe(slide);
  updateProgressOnScroll();
}

// link diretti e scorciatoie dell'icona: ?gioco (?gioco=oggi parte con la sfida), ?passaporto, ?cerca
function openFromAddress(){
  const params = new URLSearchParams(location.search);
  const which = ['sfida', 'gioco', 'passaporto', 'cerca', 'amico'].find(k => params.has(k));
  if (!which) return;
  const value = params.get(which);
  const score = params.get('p');
  // il parametro si toglie: ricaricando si torna al feed
  params.delete(which);
  if (which === 'sfida') params.delete('p');
  const rest = params.toString();
  history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  if (which === 'sfida'){
    const c = parseChallenge(value, score);
    openQuiz(null);
    if (!quiz) return;
    if (c){ quiz.challenge = c; renderQuiz(); }
    else showToast('Il link della sfida non funziona più: gioca una partita normale');
  } else if (which === 'gioco'){
    openQuiz(null);
    const today = dateKey(new Date());
    if (quiz && value === 'oggi' && !(quizStats.daily && quizStats.daily.date === today)) startQuiz('daily');
  } else if (which === 'passaporto') openPassport();
  else if (which === 'amico'){ if (CLOUD_CONFIG && value) pendingFriend = value; }
  else openSearch();
}

async function showSharedFact(){
  if (!sharedId) return;
  // il parametro si toglie dall'indirizzo: ricaricando si torna al feed normale
  history.replaceState(history.state, '', location.pathname + location.hash);
  sharedFact = ALL_SEEDS.find(f => f.id === sharedId) || null;
  if (sharedFact){
    // non deve ricomparire più avanti nello stesso feed
    FACTS = FACTS.filter(f => f.id !== sharedId);
    SEEN_FACTS = SEEN_FACTS.filter(f => f.id !== sharedId);
  } else {
    sharedFact = await loadSharedWikiFact(sharedId);
  }
  if (!sharedFact){
    showToast('La curiosità condivisa non è più disponibile');
    return;
  }
  if (currentEra || currentTheme || feed.scrollTop > 5) return;
  pinSlide(buildSharedSlide(sharedFact));
  // se era già capitata nel primo gruppo di schede, quella copia si toglie
  feed.querySelectorAll('.slide:not(.shared-slide)').forEach(el => {
    if (el.dataset.id === sharedFact.id) el.remove();
  });
}

// ---------- oggi nella storia ----------
// In cima al feed, una scheda con un fatto accaduto in questo giorno: prima le curiosità
// dell'archivio con quella data (funzionano anche offline), poi quelle di Wikipedia, infine
// gli anniversari dei giorni vicini. Compare solo senza filtri e solo se si è ancora in cima
// (non sposta chi sta già leggendo).
let todayFacts = [];
let todayIdx = 0;
let todayWiki = [];
const todayNear = new Map(); // id -> etichetta, per gli anniversari dei giorni vicini
const TODAY_NEAR_DAYS = 3;
const todayLabel = DAY_FORMAT.format(TODAY.date);
const pad2 = n => String(n).padStart(2, '0');
const TODAY_KEY = pad2(TODAY.month) + '-' + pad2(TODAY.day);

// posizione nell'anno (bisestile, così il 29 febbraio c'è) e distanza tra due giorni, a cavallo di capodanno
function dayIndex(day){
  const [m, d] = day.split('-').map(Number);
  return Math.round((Date.UTC(2000, m - 1, d) - Date.UTC(2000, 0, 1)) / 86400000);
}
function dayDistance(a, b){
  const diff = Math.abs(dayIndex(a) - dayIndex(b));
  return Math.min(diff, 366 - diff);
}

function setTodayFacts(){
  // se la scheda è già in cima resta quella; altrimenti si riparte dalla prima dell'elenco
  const current = feed.querySelector('.today-slide') ? todayFacts[todayIdx] : null;
  const exact = ALL_SEEDS.filter(f => f.day === TODAY_KEY);
  const near = ALL_SEEDS
    .filter(f => f.day && f.day !== TODAY_KEY && dayDistance(f.day, TODAY_KEY) <= TODAY_NEAR_DAYS)
    .sort((a, b) => dayDistance(a.day, TODAY_KEY) - dayDistance(b.day, TODAY_KEY) || dayIndex(a.day) - dayIndex(b.day));
  todayNear.clear();
  near.forEach(f => todayNear.set(f.id, 'In questi giorni · ' + dayLabel(f.day)));
  todayFacts = [...exact, ...todayWiki, ...near];
  todayIdx = current ? Math.max(0, todayFacts.indexOf(current)) : 0;
}

async function loadToday(){
  if (!wikiEnabled) return;
  try {
    todayWiki = (await fetchWikiDay(TODAY.month, TODAY.day)).map(f => ({ ...f, today: true }));
  } catch (e) {
    todayWiki = []; // senza Wikipedia restano le curiosità dell'archivio
  }
  setTodayFacts();
  // la scheda già in cima ora può offrirne altre
  const slide = feed.querySelector('.today-slide');
  if (slide && todayFacts.length > 1 && !slide.querySelector('.today-other')){
    slide.querySelector('.today-badge').insertAdjacentHTML('beforeend', '<button type="button" class="today-other" aria-label="Un\'altra curiosità di questi giorni" title="Un\'altra"><span aria-hidden="true">↻</span></button>');
  }
}

function buildTodaySlide(fact){
  const slide = buildSlide(fact, 1);
  slide.classList.add('today-slide');
  const badge = document.createElement('div');
  badge.className = 'today-badge';
  badge.innerHTML = `<span></span>` +
    (todayFacts.length > 1 ? '<button type="button" class="today-other" aria-label="Un\'altra curiosità di questi giorni" title="Un\'altra"><span aria-hidden="true">↻</span></button>' : '');
  badge.firstElementChild.textContent = todayNear.get(fact.id) || `Oggi nella storia · ${todayLabel}`;
  const card = slide.querySelector('.card');
  card.insertBefore(badge, card.querySelector('.head-row'));
  return slide;
}

// le curiosità dell'archivio in cima non devono ricomparire più avanti nello stesso feed
function dropTodayFromFeed(){
  const ids = todayFacts.filter(f => f.source !== 'wikipedia').map(f => f.id);
  if (!ids.length) return;
  const view = viewFacts();
  ids.forEach(id => {
    const i = view.findIndex(f => f.id === id);
    if (i >= renderedCount){
      // non ancora mostrata: si toglie dall'elenco (quelle prima non cambiano posto)
      FACTS = FACTS.filter(f => f.id !== id);
      SEEN_FACTS = SEEN_FACTS.filter(f => f.id !== id);
    } else if (i >= 0){
      feed.querySelectorAll(`.slide[data-id="${id}"]:not(.today-slide):not(.shared-slide)`).forEach(el => {
        viewObserver.unobserve(el);
        el.remove();
      });
    }
  });
}

function showTodaySlide(){
  if (!todayFacts.length || currentEra || currentTheme) return;
  if (feed.querySelector('.today-slide') || !feed.firstElementChild) return;
  // sotto una scheda condivisa si può sempre aggiungere; in cima solo se non si sta già leggendo
  if (!feed.querySelector('.shared-slide') && feed.scrollTop > 5) return;
  pinSlide(buildTodaySlide(todayFacts[todayIdx]));
  dropTodayFromFeed();
}

function nextToday(){
  const old = feed.querySelector('.today-slide');
  if (!old || todayFacts.length < 2) return;
  todayIdx = (todayIdx + 1) % todayFacts.length;
  const slide = buildTodaySlide(todayFacts[todayIdx]);
  slide.classList.add('in-view');
  const hint = old.querySelector('.hint');
  if (hint) slide.appendChild(hint);
  viewObserver.unobserve(old);
  clearTimeout(readTimers.get(old));
  readTimers.delete(old);
  old.replaceWith(slide);
  viewObserver.observe(slide);
  const btn = slide.querySelector('.today-other');
  if (btn) btn.focus({ preventScroll: true });
}

function updateProgressOnScroll(){
  const track = document.getElementById('progressTrack');
  if (!track || !progressThumb) return;
  const trackH = track.clientHeight - progressThumb.clientHeight;
  const max = feed.scrollHeight - feed.clientHeight;
  const frac = max > 0 ? feed.scrollTop / max : 0;
  progressThumb.style.setProperty('--y', Math.min(trackH, Math.max(0, frac * trackH)).toFixed(1) + 'px');
}
let scrollTicking = false;
feed.addEventListener('scroll', () => {
  if (!scrollTicking){
    requestAnimationFrame(() => { updateProgressOnScroll(); scrollTicking = false; });
    scrollTicking = true;
  }
});

// ---------- barra laterale trascinabile: scorrimento rapido su/giù, anche fino in fondo ----------
const progressTrackEl = document.getElementById('progressTrack');
let isDraggingProgress = false;

function jumpFeedToPointer(clientY){
  const rect = progressTrackEl.getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
  const max = feed.scrollHeight - feed.clientHeight;
  feed.scrollTop = frac * max;
}

progressTrackEl.addEventListener('pointerdown', (e) => {
  isDraggingProgress = true;
  progressTrackEl.classList.add('dragging');
  feed.style.scrollSnapType = 'none'; // niente "scatti" mentre si trascina
  try { progressTrackEl.setPointerCapture(e.pointerId); } catch(err){}
  jumpFeedToPointer(e.clientY);
  e.preventDefault();
});
progressTrackEl.addEventListener('pointermove', (e) => {
  if (!isDraggingProgress) return;
  jumpFeedToPointer(e.clientY);
});
function endProgressDrag(e){
  if (!isDraggingProgress) return;
  isDraggingProgress = false;
  progressTrackEl.classList.remove('dragging');
  feed.style.scrollSnapType = '';
  try { progressTrackEl.releasePointerCapture(e.pointerId); } catch(err){}
}
progressTrackEl.addEventListener('pointerup', endProgressDrag);
progressTrackEl.addEventListener('pointercancel', endProgressDrag);

function loadSaved(){
  if (!HAS_STORAGE) return;
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    list.forEach(f => {
      if (!(f && typeof f.id === 'string' && f.title && f.text)) return;
      if (typeof f.wiki !== 'string') delete f.wiki;
      saved.set(f.id, f);
    });
  } catch (e) {
    console.error('Preferiti salvati illeggibili, li ignoro', e);
  }
}
function savedList(){
  return Array.from(saved.values()).map(f => ({
    id: f.id, era: f.era, year: f.year, title: f.title, text: f.text,
    ...(f.source ? { source: f.source } : {}),
    ...(f.wiki ? { wiki: f.wiki } : {})
  }));
}
function persistSaved(){
  cloudDirty();
  if (!HAS_STORAGE) return;
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(savedList()));
  } catch (e) {
    console.error('Errore nel salvataggio dei preferiti', e);
    showToast('Impossibile salvare i preferiti su questo dispositivo');
  }
}

// I preferiti sono copie delle schede fatte al momento del salvataggio: quando una
// curiosità di facts.json viene corretta o riceve il link a Wikipedia, la copia salvata
// si aggiorna qui. Le schede di Wikipedia restano come sono state salvate.
function refreshSavedFromSeeds(seeds){
  let changed = false;
  const byId = new Map(seeds.map(f => [f.id, f]));
  saved.forEach((f, id) => {
    const seed = byId.get(id);
    if (!seed || f.source === 'wikipedia') return;
    const same = ['era', 'year', 'title', 'text', 'wiki'].every(k => f[k] === seed[k]);
    if (same) return;
    saved.set(id, seed); // set su una chiave esistente non cambia l'ordine dei preferiti
    changed = true;
  });
  if (changed) persistSaved();
}

// schede mostrate nella raccolta aperta: restano recuperabili anche dopo aver tolto
// il cuore, così si possono risalvare (le schede Wikipedia possono non essere più nel feed)
const favsShown = new Map();

function findFact(id){
  return saved.get(id) || favsShown.get(id) || FACTS.find(f => f.id === id) || SEEN_FACTS.find(f => f.id === id) ||
    todayFacts.find(f => f.id === id) || ALL_SEEDS.find(f => f.id === id) ||
    (sharedFact && sharedFact.id === id ? sharedFact : undefined);
}

function setSaveButtonState(btn, isSaved){
  btn.classList.toggle('active', isSaved);
  btn.setAttribute('aria-pressed', String(isSaved));
  btn.innerHTML = heartIcon(isSaved) + `<span>${isSaved ? 'salvata' : 'salva'}</span>`;
}

// Aggiorna ogni pulsante "salva" della stessa scheda: nel feed e nella raccolta
function toggleSave(id){
  const fact = findFact(id);
  if (!fact) return;
  const nowSaved = !saved.has(id);
  if (nowSaved) saved.set(id, fact);
  else saved.delete(id);
  document.querySelectorAll(`.save[data-id="${CSS.escape(id)}"]`)
    .forEach(btn => setSaveButtonState(btn, nowSaved));
  const favItem = favsList.querySelector(`.fav[data-id="${CSS.escape(id)}"]`);
  if (favItem) favItem.classList.toggle('removed', !nowSaved);
  updateCounter();
  updateFavsSub();
  persistSaved();
}

function copyToClipboard(text){
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text)
      .then(() => showToast('Copiato negli appunti'))
      .catch(() => showToast('Impossibile copiare'));
  } else {
    showToast('Copia non disponibile');
  }
}

// Sul telefono apre il menu di condivisione del sistema (WhatsApp, Messaggi, ecc.);
// dove non c'è, o se il sistema lo rifiuta, copia il testo negli appunti.
// ---------- condivisione come immagine ----------
// La scheda viene disegnata su un canvas nello stile d'archivio (1080×1350, il formato
// verticale di chat e social) e condivisa come file PNG; dove il sistema non accetta file
// l'immagine si scarica.
const IMG_W = 1080, IMG_H = 1350;
const IMG_FONTS = ['650 64px Fraunces', '800 120px Fraunces', '400 38px Lora', '400 30px "IBM Plex Mono"', '600 30px "IBM Plex Mono"'];

function wrapText(ctx, text, maxWidth){
  const lines = [];
  for (const paragraph of String(text).split('\n')){
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)){
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && line){ lines.push(line); line = word; }
      else line = test;
    }
    lines.push(line);
  }
  return lines;
}

function roundRect(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadSceneImage(fact, w, h){
  const svg = sceneSvg(fact).replace('<svg class="scene-svg"', `<svg width="${w}" height="${h}"`);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

async function drawFactImage(fact){
  try {
    await Promise.all(IMG_FONTS.map(f => document.fonts.load(f, fact.title + fact.text + fact.year)));
  } catch (e) { /* senza i caratteri dell'app si usano quelli di sistema */ }
  const canvas = document.createElement('canvas');
  canvas.width = IMG_W; canvas.height = IMG_H;
  const ctx = canvas.getContext('2d');
  const color = ERA_COLORS[fact.era] || '#E9B95B';
  const eraLabel = ERA_LABELS[fact.era] || fact.era;
  const BG = '#0D0B12';
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, IMG_W, IMG_H);

  // la scena in alto, che sfuma nel fondo scuro
  const sceneH = 860;
  const img = await loadSceneImage(fact, IMG_W, sceneH);
  if (img) ctx.drawImage(img, 0, 0, IMG_W, sceneH);
  const fade = ctx.createLinearGradient(0, 0, 0, sceneH);
  fade.addColorStop(0, 'rgba(13,11,18,0.35)');
  fade.addColorStop(0.18, 'rgba(13,11,18,0)');
  fade.addColorStop(0.5, 'rgba(13,11,18,0)');
  fade.addColorStop(0.82, 'rgba(13,11,18,0.85)');
  fade.addColorStop(1, BG);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, IMG_W, sceneH);

  // marchio in alto
  ctx.fillStyle = '#F4ECDD';
  ctx.font = '650 40px Fraunces, Georgia, serif';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 16;
  ctx.fillText('Cronoteca', 72, 104);
  ctx.shadowBlur = 0;

  const left = 72, innerW = IMG_W - 144;
  // pastiglia dell'epoca
  ctx.font = '600 26px "IBM Plex Mono", monospace';
  const pill = eraLabel.toUpperCase();
  const pillW = ctx.measureText(pill).width + 44;
  let y = 640;
  ctx.fillStyle = color;
  roundRect(ctx, left, y, pillW, 48, 24); ctx.fill();
  ctx.fillStyle = '#14111A';
  ctx.fillText(pill, left + 22, y + 34);
  y += 48;

  // anno grande, con lo stesso oro sfumato dell'app
  const yearStr = String(fact.year);
  let yearSize = yearStr.length > 6 ? 104 : 168;
  ctx.font = `800 ${yearSize}px Fraunces, Georgia, serif`;
  while (ctx.measureText(yearStr).width > innerW && yearSize > 60){ yearSize -= 6; ctx.font = `800 ${yearSize}px Fraunces, Georgia, serif`; }
  y += yearSize * 0.92 + 14;
  const gold = ctx.createLinearGradient(0, y - yearSize, 0, y);
  gold.addColorStop(0, '#F7D893'); gold.addColorStop(1, color);
  ctx.fillStyle = gold;
  ctx.fillText(yearStr, left - 4, y);

  // titolo e testo: si rimpiccioliscono finché non entrano
  const footerTop = IMG_H - 130;
  let titleSize = 64, bodySize = 38, titleLines, bodyLines, titleLH, bodyLH;
  for (;;){
    ctx.font = `650 ${titleSize}px Fraunces, Georgia, serif`;
    titleLines = wrapText(ctx, fact.title, innerW);
    titleLH = titleSize * 1.15;
    ctx.font = `400 ${bodySize}px Lora, Georgia, serif`;
    bodyLines = wrapText(ctx, fact.text, innerW);
    bodyLH = bodySize * 1.5;
    const needed = 26 + titleLines.length * titleLH + 18 + bodyLines.length * bodyLH;
    if (y + needed <= footerTop || bodySize <= 22) break;
    bodySize -= 2;
    if (titleSize > 44) titleSize -= 2;
  }
  y += 26 + titleSize * 0.9;
  ctx.fillStyle = '#F4ECDD';
  ctx.font = `650 ${titleSize}px Fraunces, Georgia, serif`;
  for (const line of titleLines){ ctx.fillText(line, left, y); y += titleLH; }
  y += 18 - titleLH + bodySize * 1.2;
  ctx.fillStyle = 'rgba(244,236,221,0.75)';
  ctx.font = `400 ${bodySize}px Lora, Georgia, serif`;
  for (const line of bodyLines){
    if (y > footerTop) break; // testo lunghissimo: meglio tagliare che uscire dall'immagine
    ctx.fillText(line, left, y); y += bodyLH;
  }

  // piede
  ctx.strokeStyle = 'rgba(244,236,221,0.18)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(left, footerTop + 30); ctx.lineTo(left + innerW, footerTop + 30); ctx.stroke();
  ctx.font = '400 24px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(244,236,221,0.6)';
  let foot = sourceLine(fact) || tr('Un viaggio nel tempo con Cronoteca');
  const close = EN ? '…”' : '…»';
  const footMax = innerW - 200; // spazio per CRONOTECA a destra
  if (ctx.measureText(foot).width > footMax){
    while (foot.length > 10 && ctx.measureText(foot + close).width > footMax) foot = foot.slice(0, -1);
    foot = foot.replace(/\s+$/, '') + (fact.wiki && fact.source !== 'wikipedia' ? close : '…');
  }
  ctx.fillText(foot, left, footerTop + 80);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#F7D893';
  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.fillText('CRONOTECA', left + innerW, footerTop + 80);
  ctx.textAlign = 'left';
  return canvas;
}

function canvasToFile(canvas, id){
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (!blob) return reject(new Error('immagine non generata'));
    resolve(new File([blob], `cronoteca-${id}.png`, { type: 'image/png' }));
  }, 'image/png'));
}

const shareSheet = document.getElementById('shareSheet');
const sharePreview = document.getElementById('sharePreview');
const shareAsImageBtn = document.getElementById('shareAsImage');
let shareSheetId = null;
let shareSheetOpener = null;
let shareImage = null; // { id, promise } dell'immagine in preparazione o pronta
let sharePreviewUrl = null;

function prepareShareImage(id){
  if (shareImage && shareImage.id === id) return shareImage.promise;
  const fact = findFact(id);
  const promise = drawFactImage(fact).then(canvas => canvasToFile(canvas, id));
  shareImage = { id, promise };
  return promise;
}

function openShareSheet(id, opener){
  if (!findFact(id)) return;
  shareSheetId = id;
  shareSheetOpener = opener || null;
  shareSheet.hidden = false;
  history.pushState({ share: true }, '');
  document.getElementById('shareAsText').focus({ preventScroll: true });
  // l'immagine si prepara subito, così quando la si sceglie la condivisione parte al volo
  // (il menu di sistema va aperto entro pochi istanti dal tocco)
  sharePreview.hidden = true;
  prepareShareImage(id).then(file => {
    if (shareSheetId !== id) return;
    if (sharePreviewUrl) URL.revokeObjectURL(sharePreviewUrl);
    sharePreviewUrl = URL.createObjectURL(file);
    sharePreview.src = sharePreviewUrl;
    sharePreview.hidden = false;
  }).catch(e => console.warn('Anteprima non disponibile', e));
}

function closeShareSheet(fromPopState){
  if (shareSheet.hidden) return false;
  shareSheet.hidden = true;
  shareSheetId = null;
  if (!fromPopState && history.state && history.state.share) popOwnState();
  if (shareSheetOpener && document.contains(shareSheetOpener)) shareSheetOpener.focus({ preventScroll: true });
  return true;
}

async function shareFactImage(id){
  const fact = findFact(id);
  shareAsImageBtn.setAttribute('aria-busy', 'true');
  let file;
  try {
    file = await prepareShareImage(id);
  } catch (e) {
    console.error('Immagine non generata', e);
    showToast('Impossibile creare l\'immagine');
    return;
  } finally {
    shareAsImageBtn.removeAttribute('aria-busy');
  }
  const data = { files: [file], title: fact.title };
  if (/^https?:$/.test(location.protocol) && window.top === window) data.text = `${fact.title} — da Cronoteca: ${factUrl(id)}`;
  if (typeof navigator.share === 'function' && navigator.canShare && navigator.canShare({ files: [file] })){
    try {
      await navigator.share(data);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      // altrimenti si scarica, come sotto
    }
  }
  if (EMBEDDED){
    showToast('Qui non si possono scaricare immagini: apri Cronoteca nel browser o installata per salvarla');
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  showToast('Immagine scaricata');
}

document.getElementById('shareAsText').addEventListener('click', () => {
  const id = shareSheetId;
  closeShareSheet(false);
  shareFact(id);
});
shareAsImageBtn.addEventListener('click', () => {
  const id = shareSheetId;
  closeShareSheet(false);
  shareFactImage(id);
});
shareSheet.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeShareSheet(false); });
shareSheet.addEventListener('keydown', (e) => {
  if (e.key === 'Escape'){ e.stopPropagation(); closeShareSheet(false); }
});

// l'indirizzo pubblico dell'app (link canonical): lì ogni curiosità locale ha la sua pagina
// c/<id>/, con titolo, testo e immagine, che è anche l'anteprima mostrata da WhatsApp e simili
let SITE_URL = (document.querySelector('link[rel="canonical"]') || {}).href || '';
function factUrl(id){
  if (SITE_URL && /^f-\d+$/.test(id) && (location.origin + location.pathname).startsWith(SITE_URL)){
    return SITE_URL + 'c/' + id + '/';
  }
  return location.origin + location.pathname + '?' + SHARED_PARAM + '=' + encodeURIComponent(id);
}

function shareFact(id){
  const fact = findFact(id);
  if (!fact) return;
  const source = sourceLine(fact);
  const text = `${fact.title} (${fact.year}) — ${fact.text}${source ? '\n' + source : ''}`;
  const data = { title: fact.title, text };
  // il link solo se l'app è aperta direttamente da un indirizzo web (non da file né dentro un riquadro):
  // porta proprio a questa scheda, che chi lo apre trova in cima al feed
  if (/^https?:$/.test(location.protocol) && window.top === window) data.url = factUrl(fact.id);
  const fullText = data.url ? `${text}\n\n${EN ? 'From Cronoteca' : 'Da Cronoteca'}: ${data.url}` : text;

  if (typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(data))){
    navigator.share(data).catch((err) => {
      if (err && err.name === 'AbortError') return; // menu chiuso dall'utente: niente da fare
      copyToClipboard(fullText);
    });
  } else {
    copyToClipboard(fullText);
  }
}

function handleCardActions(e){
  const tab = e.target.closest('.tab');
  if (tab){
    if (searchOpen) closeSearch(false);
    setEraFilter(currentEra === tab.dataset.era ? null : tab.dataset.era); return;
  }
  const tag = e.target.closest('.theme-tag');
  if (tag){
    if (searchOpen) closeSearch(false);
    setThemeFilter(currentTheme === tag.dataset.theme ? null : tag.dataset.theme); return;
  }
  if (e.target.closest('.today-other')){ nextToday(); return; }
  const place = e.target.closest('.place-chip');
  if (place){
    if (searchOpen) closeSearch(false);
    openMapAt(place.dataset.place); return;
  }
  const go = e.target.closest('.travel, .fav-thumb, .slide .scene, .slide .title, .slide .body-text, .slide .year-big');
  if (go){ openJourney(go.dataset.id, go); return; }
  const saveBtn = e.target.closest('.save');
  if (saveBtn){ toggleSave(saveBtn.dataset.id); return; }
  const shareBtn = e.target.closest('.share');
  if (shareBtn){ openShareSheet(shareBtn.dataset.id, shareBtn); return; }
}
feed.addEventListener('click', handleCardActions);

// ---------- glossario ----------
// Le parole meno comuni (visir, conciatori, cuneiforme…) nel racconto del viaggio e nella raccolta
// si possono toccare: compare una spiegazione breve. Le parole stanno in glossary.json, ognuna
// con le sue forme («crociata», «crociate», «crociati») e la spiegazione; si spiega solo la prima
// volta che compare in un testo.
let glossary = null;      // { re, byForm }
let glossaryLoading = null;
function loadGlossary(){
  if (glossary || glossaryLoading) return glossaryLoading;
  glossaryLoading = fetch(EN ? 'glossary.en.json' : 'glossary.json').then(r => (r.ok ? r.json() : [])).then(list => {
    const byForm = new Map();
    list.forEach((entry, i) => (entry.f || []).forEach(form => byForm.set(form.toLowerCase(), i)));
    const forms = [...byForm.keys()].sort((a, b) => b.length - a.length).map(f => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    glossary = { list, byForm, re: forms.length ? new RegExp(`(?<!\\p{L})(?:${forms.join('|')})(?!\\p{L})`, 'giu') : null };
  }).catch(() => { glossary = { list: [], byForm: new Map(), re: null }; });
  return glossaryLoading;
}
function glossHtml(text, seen){
  const s = String(text || '');
  if (!glossary || !glossary.re) return escapeHtml(s);
  const done = seen || new Set();
  let html = '', at = 0, m;
  glossary.re.lastIndex = 0;
  while ((m = glossary.re.exec(s))){
    const i = glossary.byForm.get(m[0].toLowerCase());
    if (i === undefined || done.has(i)) continue;
    done.add(i);
    html += escapeHtml(s.slice(at, m.index)) +
      `<button type="button" class="gl" data-gl="${i}" aria-haspopup="dialog" aria-expanded="false">${escapeHtml(m[0])}</button>`;
    at = m.index + m[0].length;
  }
  return html + escapeHtml(s.slice(at));
}
const glossEl = document.getElementById('gloss');
let glossFrom = null;
function closeGloss(){
  if (glossEl.hidden) return false;
  glossEl.hidden = true;
  if (glossFrom){ glossFrom.setAttribute('aria-expanded', 'false'); if (document.contains(glossFrom)) glossFrom.focus({ preventScroll: true }); }
  glossFrom = null;
  return true;
}
function openGloss(btn){
  const entry = glossary && glossary.list[Number(btn.dataset.gl)];
  if (!entry) return;
  if (glossFrom === btn){ closeGloss(); return; }
  closeGloss();
  glossFrom = btn;
  btn.setAttribute('aria-expanded', 'true');
  glossEl.querySelector('.gloss-t').textContent = entry.t;
  glossEl.querySelector('.gloss-d').textContent = entry.d;
  glossEl.hidden = false;
  // sotto la parola, o sopra se non c'è posto; sempre dentro lo schermo
  const r = btn.getBoundingClientRect();
  const w = Math.min(320, window.innerWidth - 24);
  glossEl.style.width = w + 'px';
  glossEl.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + 'px';
  const h = glossEl.offsetHeight;
  const below = r.bottom + 10 + h < window.innerHeight - 12;
  glossEl.style.top = (below ? r.bottom + 10 : Math.max(12, r.top - 10 - h)) + 'px';
  glossEl.querySelector('.gloss-close').focus({ preventScroll: true });
}
// la parola toccata non apre la scheda né fa andare avanti il viaggio
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.gl[data-gl]');
  if (btn){ e.stopPropagation(); e.preventDefault(); openGloss(btn); return; }
  if (!glossEl.hidden && !glossEl.contains(e.target)){ closeGloss(); }
}, true);
document.addEventListener('pointerdown', (e) => {
  // un tocco fuori chiude la spiegazione, senza fare altro
  if (!glossEl.hidden && !glossEl.contains(e.target) && !e.target.closest('.gl')){
    e.stopPropagation();
    glossEl.dataset.swallow = '1';
    setTimeout(() => { delete glossEl.dataset.swallow; }, 700);
    closeGloss();
  }
}, true);
document.addEventListener('click', (e) => {
  if (glossEl.dataset.swallow){ delete glossEl.dataset.swallow; e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && closeGloss()){ e.stopPropagation(); e.preventDefault(); }
}, true);
glossEl.querySelector('.gloss-close').addEventListener('click', closeGloss);
window.addEventListener('resize', () => closeGloss());
// il glossario arriva quando la pagina è pronta: non serve per il primo disegno
(window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => loadGlossary());
document.addEventListener('scroll', () => closeGloss(), true);

// ---------- viaggio nel tempo ----------
// Toccando una curiosità si parte: gli anni scorrono all'indietro (o in avanti) fino alla
// data, poi la curiosità si racconta a tappe sopra la sua scena. Alla fine si può
// proseguire verso altre curiosità dello stesso periodo o dello stesso tema: ogni salto
// è un nuovo viaggio, e il percorso fatto resta segnato.
const ERA_INTROS = {
  antichita: 'Imperi, città-stato e grandi civiltà: la scrittura è giovane e la storia comincia a essere raccontata.',
  medioevo: 'Castelli, monasteri e mercanti: l\'Europa si riorganizza, mentre tra Bisanzio, il mondo islamico e l\'Asia viaggiano idee e merci.',
  rinascimento: 'Botteghe, corti e cantieri: si riscoprono gli antichi, arriva la stampa e le navi aprono nuove rotte.',
  moderna: 'Navigatori, scienziati e rivoluzioni: il mondo si allarga, si misura e cambia le sue regole.',
  contemporanea: 'Fabbriche, ferrovie, radio e schermi: il tempo accelera e la storia arriva fino a noi.'
};
localizeTable(ERA_INTROS);
// linea del tempo: scala logaritmica sugli anni trascorsi, così il Novecento non è schiacciato
const TL_START = -3500;
const TL_SEGMENTS = [[-3500, 476, 'antichita'], [476, 1400, 'medioevo'], [1400, 1600, 'rinascimento'], [1600, 1850, 'moderna'], [1850, NOW_YEAR, 'contemporanea']];
const TL_TICKS = [[-3000, EN ? '3000 BC' : '3000 a.C.'], [1000, '1000'], [1500, '1500'], [1900, '1900'], [NOW_YEAR, EN ? 'today' : 'oggi']];
function timelinePos(year){
  const span = Math.log10(1 + (NOW_YEAR - TL_START) / 10);
  const ago = Math.max(0, NOW_YEAR - Math.max(TL_START, Math.min(NOW_YEAR, year)));
  return (1 - Math.log10(1 + ago / 10) / span) * 100;
}
// inquadrature della scena, una per tappa: la "camera" si sposta mentre si va avanti
const CAMERA = [
  { kx: '0%', ky: '0%', ks: 1.02, l: 0 },
  { kx: '0%', ky: '-2%', ks: 1.08, l: 0 },
  { kx: '-3%', ky: '-4%', ks: 1.14, l: 1 },
  { kx: '3%', ky: '-3%', ks: 1.12, l: 2 },
  { kx: '-2%', ky: '-6%', ks: 1.2, l: 3 },
  { kx: '2%', ky: '-2%', ks: 1.06, l: 4 }
];

const journeyEl = document.getElementById('journey');
const jScene = document.getElementById('jScene');
const jStage = document.getElementById('jStage');
const jProgress = document.getElementById('jProgress');
const jWhere = document.getElementById('jWhere');
const jTimeline = document.getElementById('jTimeline');
const jPrev = document.getElementById('jPrev');
const jNext = document.getElementById('jNext');
const jClose = document.getElementById('jClose');
let journey = null;
// ---------- lettura ad alta voce ----------
// La voce italiana del telefono (Web Speech API): funziona anche senza rete e senza servizi
// esterni. Se il browser non la offre, il pulsante non compare.
const TTS = 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
let speakingId = null;
// voce e velocità si scelgono nelle Impostazioni (cronoteca-voice): { voice: nome, rate: 0.7–1.5 }
const VOICE_KEY = 'cronoteca-voice';
function voicePrefs(){
  try {
    const v = JSON.parse(localStorage.getItem(VOICE_KEY) || '{}');
    const rate = Number(v.rate);
    return { voice: typeof v.voice === 'string' ? v.voice : '', rate: rate >= 0.7 && rate <= 1.5 ? rate : 1 };
  } catch (e) { return { voice: '', rate: 1 }; }
}
function setVoicePrefs(prefs){
  try { localStorage.setItem(VOICE_KEY, JSON.stringify(prefs)); } catch (e) {}
}
function italianVoices(){
  const re = EN ? /^en(-|_|$)/i : /^it(-|_|$)/i;
  return (window.speechSynthesis.getVoices() || []).filter(v => re.test(v.lang));
}
function italianVoice(){
  const voices = italianVoices();
  const chosen = voicePrefs().voice;
  return (chosen && voices.find(v => v.name === chosen)) || voices.find(v => v.localService) || voices[0] || null;
}
function updateListenButtons(root = document){
  root.querySelectorAll('.listen[data-id]').forEach(btn => {
    const on = btn.dataset.id === speakingId;
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('active', on);
    const label = on ? 'Ferma la lettura' : 'Ascolta';
    if (btn.classList.contains('actionbtn')) btn.setAttribute('aria-label', label);
    const svg = btn.querySelector('svg');
    if (svg) svg.outerHTML = on ? stopIcon : listenIcon;
    const span = btn.querySelector('span');
    if (span) span.textContent = on ? (btn.classList.contains('actionbtn') ? 'ferma' : 'Ferma') : (btn.classList.contains('actionbtn') ? 'ascolta' : 'Ascolta');
  });
}
// «Ascolta tutte» nella raccolta: le curiosità da leggere dopo quella in corso, una dopo l'altra
let speakQueue = [];
function stopSpeaking(){
  if (!TTS) return;
  speakingId = null;
  speakQueue = [];
  window.speechSynthesis.cancel();
  updateListenButtons();
  updateListenAll();
}
function utterance(text){
  const u = new SpeechSynthesisUtterance(text);
  u.lang = EN ? 'en-GB' : 'it-IT';
  const voice = italianVoice();
  if (voice) u.voice = voice;
  u.rate = 0.98 * voicePrefs().rate;
  return u;
}
function speakFact(id, keepQueue){
  if (!TTS) return;
  if (speakingId === id && !keepQueue){ stopSpeaking(); return; }
  const fact = findFact(id);
  if (!fact) return;
  if (!keepQueue){ speakQueue = []; listenAllOn = false; }
  else {
    // nella raccolta la curiosità letta resta in vista
    const li = favsList.querySelector(`.fav[data-id="${CSS.escape(id)}"]`);
    if (li && favsOpen) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  window.speechSynthesis.cancel();
  const u = utterance(`${fact.title}. ${fact.text}`);
  let finished = false;
  const done = (e) => {
    if (finished || speakingId !== id) return;
    finished = true;
    // la prossima della coda, se la lettura è finita da sola (non fermata né interrotta)
    const next = e && e.type === 'end' ? speakQueue.shift() : null;
    speakingId = null;
    if (next){ speakFact(next, true); return; }
    speakQueue = [];
    updateListenButtons();
    updateListenAll();
  };
  u.onend = done;
  u.onerror = done;
  speakingId = id;
  updateListenButtons();
  updateListenAll();
  window.speechSynthesis.speak(u);
}
function speakAll(ids){
  if (!TTS || !ids.length) return;
  speakQueue = ids.slice(1);
  speakFact(ids[0], true);
}
// il pulsante della raccolta: acceso finché la lettura in corso viene dalla coda o è una della raccolta
const listenAllBtn = document.getElementById('listenAll');
let listenAllOn = false;
function updateListenAll(){
  if (!listenAllBtn) return;
  if (!speakingId) listenAllOn = false;
  listenAllBtn.classList.toggle('active', listenAllOn);
  listenAllBtn.setAttribute('aria-pressed', String(listenAllOn));
  listenAllBtn.querySelector('span').textContent = listenAllOn ? 'Ferma' : 'Ascolta tutte';
}
if (TTS){
  // le voci arrivano dopo il caricamento su alcuni browser: chiederle subito le prepara
  window.speechSynthesis.getVoices();
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopSpeaking(); });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.listen[data-id]');
    if (btn){ e.stopPropagation(); speakFact(btn.dataset.id); }
  }, true);
}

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

const voiceSec = document.getElementById('voiceSec');
const voicePick = document.getElementById('voicePick');
const ratePick = document.getElementById('ratePick');
const rateOut = document.getElementById('rateOut');
function rateLabel(rate){
  return rate < 0.95 ? 'più lenta' : rate > 1.05 ? 'più veloce' : 'normale';
}
function fillVoiceSettings(){
  if (!TTS) return;
  voiceSec.hidden = false;
  const prefs = voicePrefs();
  const voices = italianVoices();
  const current = italianVoice();
  voicePick.innerHTML = '';
  voices.forEach(v => {
    const o = document.createElement('option');
    o.value = v.name;
    o.textContent = v.name.replace(/^(Microsoft|Google)\s+/, '').replace(/\s*\(.*\)$/, '').replace(/\s+-\s+(Italian|English).*$/i, '') + (v.localService ? '' : ' (in rete)');
    voicePick.appendChild(o);
  });
  if (current) voicePick.value = current.name;
  // con una voce sola (o nessuna) non c'è niente da scegliere
  document.getElementById('voiceField').hidden = voices.length < 2;
  ratePick.value = String(prefs.rate);
  rateOut.textContent = rateLabel(prefs.rate);
}
if (TTS){
  fillVoiceSettings();
  if ('onvoiceschanged' in window.speechSynthesis) window.speechSynthesis.addEventListener('voiceschanged', fillVoiceSettings);
  voicePick.addEventListener('change', () => setVoicePrefs({ ...voicePrefs(), voice: voicePick.value }));
  ratePick.addEventListener('input', () => {
    const rate = Number(ratePick.value);
    rateOut.textContent = rateLabel(rate);
    setVoicePrefs({ ...voicePrefs(), rate });
  });
  document.getElementById('voiceTry').addEventListener('click', () => {
    stopSpeaking();
    window.speechSynthesis.speak(utterance(tr('Benvenuto nel 1773: il tè finisce in mare, nel porto di Boston.')));
  });
}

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

(function buildTimeline(){
  const bar = TL_SEGMENTS.map(([a, b, era]) =>
    `<i style="width:${(timelinePos(b) - timelinePos(a)).toFixed(2)}%;background:${ERA_COLORS[era]}"></i>`).join('');
  const ticks = TL_TICKS.map(([y, label]) => `<span class="j-tl-tick" style="left:${timelinePos(y).toFixed(2)}%">${label}</span>`).join('');
  jTimeline.innerHTML = `<div class="j-tl-bar">${bar}</div>${ticks}<div class="j-tl-marker" id="jMarker"><b></b></div>`;
  const streaks = document.getElementById('jStreaks');
  let html = '';
  for (let i = 0; i < 28; i++) html += `<i style="--a:${(i * 360 / 28).toFixed(0)}deg;animation-delay:-${(i * 0.37 % 0.9).toFixed(2)}s"></i>`;
  streaks.innerHTML = html;
})();
const jMarker = document.getElementById('jMarker');

function journeyPool(){
  return ALL_SEEDS.length ? ALL_SEEDS : FACTS.concat(SEEN_FACTS);
}

// il testo diviso in frasi, raggruppate in tappe da leggere con calma
function storyChunks(text){
  const parts = String(text).split(/(?<=[.!?…»"”])\s+(?=[A-ZÀ-ÖØ-Ý«"“(0-9])/);
  const sentences = [];
  for (const part of parts){
    // "44 a.C. Cesare…": dopo a.C./d.C. o un'iniziale non finisce la frase
    if (sentences.length && /(\b[ad]\.\s?C\.|\b[A-Z]\.|\b(?:c|St|Mr|Mrs|Dr|ca)\.)$/.test(sentences[sentences.length - 1])) sentences[sentences.length - 1] += ' ' + part;
    else sentences.push(part);
  }
  const chunks = [];
  for (const sentence of sentences){
    const last = chunks[chunks.length - 1];
    if (last && last.join(' ').length + sentence.length < 230) last.push(sentence);
    else chunks.push([sentence]);
  }
  // un'ultima frase cortissima si unisce alla tappa prima
  if (chunks.length > 1 && chunks[chunks.length - 1].join(' ').length < 70){
    const tail = chunks.pop();
    chunks[chunks.length - 1].push(...tail);
  }
  return chunks;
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

function nearbyFacts(fact){
  const y = factYear(fact);
  const visited = new Set(journey ? journey.trail : []);
  return journeyPool()
    .filter(f => f.id !== fact.id && f.title !== fact.title && !visited.has(f.id))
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
  // e un salto a sorpresa, lontano nel tempo
  const others = journeyPool().filter(f => f.era !== fact.era && !visited.has(f.id));
  const distant = others.filter(f => Math.abs(factYear(f) - y) >= 400);
  const far = distant.length ? distant : others;
  const surprise = far.length ? far[hashString(fact.id + (journey ? journey.trail.length : 0)) % far.length] : null;
  return { theme, before, after, surprise };
}

function buildSteps(fact){
  const steps = [{ type: 'warp' }, { type: 'arrive' }];
  const chunks = storyChunks(fact.text);
  chunks.forEach((c, i) => steps.push({ type: 'story', sentences: c, part: i, parts: chunks.length }));
  const near = nearbyFacts(fact);
  if (near.length) steps.push({ type: 'meanwhile', facts: near });
  steps.push({ type: 'next', ...nextStops(fact) });
  return steps;
}

function hopHtml(f, from, label){
  const color = ERA_COLORS[f.era] || '#E9B95B';
  label = label || String(f.year);
  let delta = deltaLabel(from, f);
  if (/circa|^c\. /.test(label)) delta = delta.replace(/^(circa|about) /, '');
  return `<li><button type="button" class="j-hop" data-hop="${f.id}" style="--hop-c:${color}">
    <span class="j-hop-thumb">${sceneSvg(f)}</span>
    <span class="j-hop-body"><span class="j-hop-meta">${escapeHtml(label)} · ${escapeHtml(delta)}</span>
    <span class="j-hop-title">${escapeHtml(f.title)}</span></span>
    ${nextIcon.replace('<svg ', '<svg class="j-hop-go" ')}
  </button></li>`;
}

function yearHtml(y){
  return y < 0 ? `${-y}<small>${EN ? 'BC' : 'a.C.'}</small>` : String(y);
}

function setCamera(index){
  const cam = CAMERA[Math.min(index, CAMERA.length - 1)];
  const svg = jScene.lastElementChild;
  if (!svg) return;
  svg.style.setProperty('--kx', cam.kx);
  svg.style.setProperty('--ky', cam.ky);
  svg.style.setProperty('--ks', cam.ks);
  // parallasse: i piani più vicini si spostano di più
  [['l-far', 3], ['l-mid', 7], ['l-near', 14]].forEach(([cls, k]) => {
    const g = svg.querySelector('.' + cls);
    if (g) g.style.transform = `translateX(${(-cam.l * k + (index % 2 ? k : 0)).toFixed(0)}px)`;
  });
}

function renderStep(dir = 1){
  const { fact, steps, index } = journey;
  const step = steps[index];
  const color = ERA_COLORS[fact.era] || '#E9B95B';
  journeyEl.style.setProperty('--era-c', color);
  jProgress.innerHTML = steps.map((_, i) => `<i class="${i <= index ? 'done' : ''}"></i>`).join('');
  jWhere.innerHTML = `<span class="era-dot"></span><span></span>`;
  jWhere.lastElementChild.textContent = `${ERA_LABELS[fact.era] || ''} · ${fact.year}`;
  journeyEl.classList.toggle('dim', step.type !== 'warp' && step.type !== 'arrive');
  jPrev.disabled = index <= 1;
  const last = index === steps.length - 1;
  jNext.innerHTML = step.type === 'warp' ? 'Salta' + nextIcon
    : last ? travelIcon + 'Torna al presente' : 'Avanti' + nextIcon;
  jNext.setAttribute('aria-label', step.type === 'warp' ? 'Salta il viaggio' : last ? 'Torna al presente' : 'Avanti: tappa successiva');
  setCamera(index);

  const el = document.createElement('div');
  el.className = 'j-step' + (dir < 0 ? ' back' : '');
  const fromYear = factYear(fact);
  if (step.type === 'warp'){
    el.classList.add('j-warp-step');
    el.innerHTML = `<p class="j-kicker">Viaggio nel tempo in corso</p>
      <span class="j-counter" id="jCounter">${yearHtml(journey.fromYear)}</span>
      <p class="j-dest"></p>`;
    el.querySelector('.j-dest').textContent = `Destinazione: ${ERA_LABELS[fact.era] || ''}, ${fact.year}`;
  } else if (step.type === 'arrive'){
    const long = String(fact.year).length > 6;
    el.innerHTML = `<p class="j-kicker">${/^[\dIVXLC]/.test(String(fact.year)) ? 'Benvenuto nel' : 'Sei arrivato'}</p>
      <p class="j-year${long ? ' long' : ''}"></p>
      <h2 class="j-title"></h2>
      <p class="j-intro"></p>`;
    el.querySelector('.j-year').textContent = fact.year;
    el.querySelector('.j-title').textContent = fact.title;
    el.querySelector('.j-intro').textContent = ERA_INTROS[fact.era] || '';
    const path = journey.path && findPath(journey.path.id);
    if (path) el.querySelector('.j-kicker').textContent = `Percorso «${path.title}» · tappa ${journey.path.index + 1} di ${path.ids.length}`;
  } else if (step.type === 'story'){
    el.innerHTML = `<p class="j-kicker">${step.parts > 1 ? `Il racconto · ${step.part + 1} di ${step.parts}` : 'Il racconto'}</p><p class="j-story${step.part ? ' cont' : ''}"></p>`;
    const p = el.querySelector('.j-story');
    const glossed = new Set(); // ogni parola del glossario si spiega una volta sola per tappa
    step.sentences.forEach((t, i) => {
      const span = document.createElement('span');
      span.className = 's';
      span.style.animationDelay = (0.15 + i * 0.55) + 's';
      span.innerHTML = glossHtml(t, glossed) + ' ';
      p.appendChild(span);
    });
  } else if (step.type === 'meanwhile'){
    const close = step.facts.every(f => Math.abs(factYear(f) - fromYear) <= 60);
    el.innerHTML = `<p class="j-kicker">${close ? 'Intanto, nello stesso periodo' : 'Più o meno in quei tempi'}</p>
      <p class="j-sub">Tocca una curiosità per spostarti lì: il viaggio continua.</p>
      <ul class="j-hops">${step.facts.map(f => hopHtml(f, fact)).join('')}</ul>`;
  } else {
    const themeName = step.theme ? THEME_LABELS[step.theme] : ERA_LABELS[fact.era];
    let hops = '';
    // nel percorso la prossima tappa sta già in evidenza: non la si ripete qui sotto
    const pathNext = journey.path && (findPath(journey.path.id) || { ids: [] }).ids[journey.path.index + 1];
    ['before', 'after', 'surprise'].forEach(k => { if (step[k] && step[k].id === pathNext) step[k] = null; });
    if (step.before) hops += hopHtml(step.before, fact, 'Indietro · ' + step.before.year);
    if (step.after) hops += hopHtml(step.after, fact, 'Avanti · ' + step.after.year);
    if (step.surprise) hops += hopHtml(step.surprise, fact, 'A sorpresa · ' + step.surprise.year);
    const isSaved = saved.has(fact.id);
    const path = journey.path && findPath(journey.path.id);
    let pathBlock = '';
    if (path){
      const n = journey.path.index + 1;
      const nextFact = findFact(path.ids[n]);
      pathBlock = nextFact
        ? `<p class="j-kicker">Percorso «${escapeHtml(path.title)}» · prossima tappa</p>
           <ul class="j-hops j-path-next">${hopHtml(nextFact, fact, `Tappa ${n + 1} di ${path.ids.length} · ${nextFact.year}`)}</ul>
           <p class="j-kicker j-kicker-2">Oppure esci dal percorso</p>`
        : `<p class="j-kicker">Percorso «${escapeHtml(path.title)}» completato!</p>
           <p class="j-sub">Hai attraversato tutte le ${path.ids.length} tappe, da ${escapeHtml(String(findFact(path.ids[0]).year))} a ${escapeHtml(String(fact.year))}.</p>
           <p class="j-kicker j-kicker-2">Prossime fermate</p>`;
    }
    el.innerHTML = `${pathBlock || '<p class="j-kicker">Prossime fermate</p>'}
      <p class="j-sub j-sub-theme"></p>
      <ul class="j-hops">${hops}</ul>
      ${fact.place ? `<div class="j-place">${miniMapSvg(fact.place)}<span class="j-place-t"><span class="src-k">Dove</span> ${escapeHtml(fact.place.name)}</span></div>` : ''}
      <div class="j-actions">
        <button type="button" class="actionbtn save${isSaved ? ' active' : ''}" aria-pressed="${isSaved}" data-id="${fact.id}">${heartIcon(isSaved)}<span>${isSaved ? 'salvata' : 'salva'}</span></button>
        <button type="button" class="actionbtn share" data-id="${fact.id}" aria-label="Condividi">${shareIcon}<span>condividi</span></button>
        ${listenButton(fact.id, true)}
        ${fact.wiki ? wikiLinkHtml(fact) : ''}
      </div>
      ${journey.trail.length > 1 ? '<p class="j-trail"></p>' : ''}`;
    el.querySelector('.j-sub-theme').textContent = `Sul filo «${themeName}», prima e dopo questa curiosità.`;
    const trail = el.querySelector('.j-trail');
    if (trail){
      trail.innerHTML = 'Il tuo viaggio: ' + journey.trail.map(id => {
        const f = findFact(id);
        return f ? `<b>${escapeHtml(String(f.year))}</b>` : '';
      }).filter(Boolean).join(' → ');
    }
  }
  jStage.replaceChildren(el);
}

let markerAnim = null; // tenuta qui: chiederla al browser (getAnimations) ricalcolerebbe gli stili
function runWarp(fromYear, toYear){
  cancelAnimationFrame(journey.raf);
  clearTimeout(journey.warpTimer);
  journeyEl.classList.add('warping');
  const distance = Math.abs(toYear - fromYear);
  const duration = REDUCED_MOTION ? 300 : Math.min(2600, 1300 + Math.log10(distance + 1) * 380);
  // animazione esplicita da… a…: non serve forzare un ricalcolo della pagina per farla partire
  const fromPos = timelinePos(fromYear).toFixed(2) + '%';
  const toPos = timelinePos(toYear).toFixed(2) + '%';
  if (markerAnim) markerAnim.cancel();
  jMarker.style.setProperty('--pos', toPos);
  markerAnim = jMarker.animate([{ left: fromPos }, { left: toPos }], { duration, easing: 'cubic-bezier(.65,0,.35,1)' });
  jMarker.firstElementChild.textContent = formatYearNum(toYear);
  const start = performance.now();
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const frame = (now) => {
    const t = Math.min(1, (now - start) / duration);
    let y = Math.round(fromYear + (toYear - fromYear) * ease(t));
    if (y === 0) y = toYear < 0 ? -1 : 1;
    const counter = document.getElementById('jCounter');
    const shown = t >= 1 ? toYear : y;
    if (counter && counter.dataset.y !== String(shown)){ counter.dataset.y = shown; counter.innerHTML = yearHtml(shown); }
    if (t < 1){ journey.raf = requestAnimationFrame(frame); return; }
    journeyEl.classList.remove('warping');
    journey.warpTimer = setTimeout(() => { if (journey && journey.index === 0) goToStep(1); }, REDUCED_MOTION ? 200 : 650);
  };
  journey.raf = requestAnimationFrame(frame);
}

function stopWarp(){
  if (!journey) return;
  cancelAnimationFrame(journey.raf);
  clearTimeout(journey.warpTimer);
  journeyEl.classList.remove('warping');
  // la corsa del segnalino già partita non si accorcia cambiando la durata: la si porta subito alla fine
  if (markerAnim){ markerAnim.finish(); markerAnim = null; }
}

function goToStep(i){
  if (!journey) return;
  const n = journey.steps.length;
  if (i >= n){ closeJourney(false); return; }
  if (i < 1 || i === journey.index) return;
  if (journey.index === 0) stopWarp();
  const dir = i > journey.index ? 1 : -1;
  journey.index = i;
  renderStep(dir);
}

function setJourneyScene(fact, markup){
  const old = jScene.lastElementChild;
  jScene.insertAdjacentHTML('beforeend', markup || sceneSvg(fact));
  if (old) old.remove();
}

const journeyInert = [];
function openJourney(id, opener, opts){
  const fact = findFact(id);
  if (!fact) return;
  // la posizione del pulsante si legge prima di cambiare la pagina: così non costa un ricalcolo
  const from = opener && opener.getBoundingClientRect ? opener.getBoundingClientRect() : null;
  if (journey) closeJourney(true);
  journey = { fact, steps: [], index: 0, trail: [fact.id], fromYear: NOW_YEAR, opener: opener || document.activeElement,
    path: opts && opts.path ? { id: opts.path.id, index: opts.path.index } : null };
  // tappe e scena preparate già al tocco del pulsante, se è lo stesso viaggio
  const prep = journeyPrep && journeyPrep.id === fact.id ? journeyPrep : null;
  journeyPrep = null;
  journey.steps = prep ? prep.steps : buildSteps(fact);
  setJourneyScene(fact, prep && prep.scene);
  // il cerchio d'apertura parte dal pulsante toccato
  if (from){
    journeyEl.style.setProperty('--ox', (from.left + from.width / 2) + 'px');
    journeyEl.style.setProperty('--oy', (from.top + from.height / 2) + 'px');
  }
  journeyEl.hidden = false;
  journeyEl.classList.add('opening');
  // tutto il resto della pagina resta fermo sotto il viaggio
  journeyInert.length = 0;
  document.querySelectorAll('.topbar, #feed, #progressTrack, #favs, #search, #passport, #quiz, #explore').forEach(el => {
    journeyInert.push([el, el.inert]);
    el.inert = true;
  });
  history.pushState({ journey: true }, '');
  rememberOpened(fact.id);
  renderStep();
  runWarp(NOW_YEAR, factYear(fact));
  const current = journey;
  // il fuoco nel fotogramma successivo (spostarlo subito obbligherebbe a ricalcolare la pagina
  // una volta in più), il resto (letture, passaporto, avvisi) dopo il primo fotogramma
  requestAnimationFrame(() => { if (journey === current && !journeyEl.contains(document.activeElement)) jNext.focus({ preventScroll: true }); });
  current.afterOpen = () => { markRead(fact.id); recordTrip(fact, NOW_YEAR, 0); };
  requestAnimationFrame(() => setTimeout(() => flushJourneyOpen(current)));
}
// la partenza va registrata prima di qualunque salto o della chiusura, anche se arrivano subito
function flushJourneyOpen(j){
  if (j && j.afterOpen){ const f = j.afterOpen; j.afterOpen = null; f(); }
}

// Al tocco di un pulsante «Viaggia» si preparano tappe e scena: tra il tocco e il clic passa
// quasi un decimo di secondo, e così all'apertura resta meno lavoro da fare tutto insieme.
let journeyPrep = null;
function prepareJourney(id){
  if (journey || (journeyPrep && journeyPrep.id === id)) return;
  const fact = findFact(id);
  if (!fact) return;
  // le tappe dipendono dal percorso del viaggio: qui è appena cominciato
  journey = { trail: [fact.id] };
  try { journeyPrep = { id, steps: buildSteps(fact), scene: sceneSvg(fact) }; }
  finally { journey = null; }
}
document.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('#feed .travel[data-id], #feed .scene[data-id], #feed .year-big[data-id], .pp-go[data-id]');
  if (btn) prepareJourney(btn.dataset.id);
}, { passive: true });
journeyEl.addEventListener('animationend', (e) => { if (e.target === journeyEl) journeyEl.classList.remove('opening'); });

function travelTo(id){
  const fact = findFact(id);
  if (!journey || !fact) return;
  flushJourneyOpen(journey);
  stopWarp();
  const from = factYear(journey.fact);
  // si resta nel percorso solo andando alla sua tappa successiva
  if (journey.path){
    const p = findPath(journey.path.id);
    if (p && p.ids[journey.path.index + 1] === fact.id) journey.path.index++;
    else journey.path = null;
  }
  journey.fact = fact;
  journey.trail.push(fact.id);
  rememberOpened(fact.id);
  journey.fromYear = from;
  journey.index = 0;
  journey.steps = buildSteps(fact);
  setJourneyScene(fact);
  markRead(fact.id);
  recordTrip(fact, from, journey.trail.length - 1);
  renderStep();
  runWarp(from, factYear(fact));
  jNext.focus({ preventScroll: true });
}

function closeJourney(fromPopState){
  if (!journey) return false;
  flushJourneyOpen(journey);
  stopWarp();
  const opener = journey.opener;
  journey = null;
  journeyEl.hidden = true;
  journeyEl.classList.remove('warping', 'dim', 'opening');
  jStage.replaceChildren();
  journeyInert.forEach(([el, was]) => { el.inert = was; });
  journeyInert.length = 0;
  if (!fromPopState && history.state && history.state.journey) popOwnState();
  if (passportOpen) renderPassport();
  refreshExplore();
  if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  return true;
}

jNext.addEventListener('click', () => {
  if (!journey) return;
  if (journey.index === 0){ goToStep(1); return; }
  goToStep(journey.index + 1);
});
jPrev.addEventListener('click', () => { if (journey) goToStep(journey.index - 1); });
jClose.addEventListener('click', () => closeJourney(false));
jStage.addEventListener('click', (e) => {
  const hop = e.target.closest('[data-hop]');
  if (hop){ travelTo(hop.dataset.hop); return; }
  const saveBtn = e.target.closest('.save');
  if (saveBtn){ toggleSave(saveBtn.dataset.id); return; }
  const shareBtn = e.target.closest('.share');
  if (shareBtn){ openShareSheet(shareBtn.dataset.id, shareBtn); return; }
});

// tocchi e gesti: a destra avanti, a sinistra indietro, come le storie; si può anche trascinare
let swipe = null;
journeyEl.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, a')) return;
  swipe = { x: e.clientX, y: e.clientY, t: Date.now() };
});
journeyEl.addEventListener('pointerup', (e) => {
  if (!swipe || !journey) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  const quick = Date.now() - swipe.t < 500;
  swipe = null;
  if (e.target.closest('button, a')) return;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)){
    if (dx < 0) jNext.click(); else jPrev.click();
  } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && quick){
    if (e.clientX < window.innerWidth * 0.3 && journey.index > 1) jPrev.click();
    else if (journey.index < journey.steps.length - 1) jNext.click();
  }
});
journeyEl.addEventListener('pointercancel', () => { swipe = null; });
journeyEl.addEventListener('keydown', (e) => {
  if (!journey) return;
  if (e.key === 'ArrowRight'){ e.preventDefault(); jNext.click(); }
  else if (e.key === 'ArrowLeft'){ e.preventDefault(); jPrev.click(); }
  else if (e.key === 'Tab'){
    // il fuoco resta dentro il viaggio
    const items = Array.from(journeyEl.querySelectorAll('button:not(:disabled), a[href]'));
    const i = items.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0){ e.preventDefault(); items[items.length - 1].focus(); }
    else if (!e.shiftKey && i === items.length - 1){ e.preventDefault(); items[0].focus(); }
  }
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
    <button type="button" class="fav-thumb" data-id="" aria-label="Viaggia nel tempo">${sceneSvg(fact)}</button>
    <div class="fav-meta"><span class="fav-era"></span><span class="fav-year"></span></div>
    <h3 class="fav-title"></h3>
    <p class="fav-text" tabindex="0" role="button" aria-expanded="false"></p>
    ${wikiLinkHtml(fact)}
    <div class="fav-foot">
      <button type="button" class="travel" data-id="">${travelIcon}<span>Viaggia</span></button>
      <button type="button" class="actionbtn save" data-id=""></button>
      <button type="button" class="actionbtn share" data-id="" aria-label="Condividi">${shareIcon}<span>condividi</span></button>
      ${listenButton('', true)}
    </div>`;
  li.querySelector('.fav-era').textContent = (ERA_LABELS[fact.era] || fact.era) +
    (fact.source === 'wikipedia' ? ' · Wikipedia' : '');
  li.querySelector('.fav-year').textContent = fact.year;
  li.querySelector('.fav-title').textContent = fact.title;
  li.querySelector('.fav-text').innerHTML = glossHtml(fact.text);
  li.querySelectorAll('[data-id]').forEach(el => { el.dataset.id = fact.id; });
  if (TTS && speakingId === fact.id) updateListenButtons(li); // la lettura in corso si vede anche qui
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
  listenAllBtn.hidden = !TTS || facts.length < 2;
  updateFavsSub();
}
// «Ascolta tutte»: legge la raccolta dall'alto in basso, una curiosità dopo l'altra, come un podcast
listenAllBtn.addEventListener('click', () => {
  if (listenAllOn){ stopSpeaking(); return; }
  const ids = Array.from(favsList.querySelectorAll('.fav[data-id]')).map(li => li.dataset.id).filter(id => saved.has(id));
  if (!ids.length) return;
  listenAllOn = true;
  speakAll(ids);
}, true);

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
  if (closeJourney(true)) return;    // poi il viaggio, tornando dove si era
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

// ---------- passaporto del viaggiatore ----------
// Ogni viaggio nel tempo lascia un timbro: uno per epoca e uno per tema, che sale di
// livello a 10 e 25 curiosità visitate. Si contano anche i salti fra una curiosità
// e l'altra, gli anni percorsi e qualche traguardo. Tutto resta sul telefono.
const PASSPORT_KEY = 'cronoteca-passport-v1';
const PASSPORT_VISITED_MAX = 5000;
const STAMP_LEVELS = [1, 10, 25];
const passportEl = document.getElementById('passport');
const passportBody = document.getElementById('passportBody');
const passportSub = document.getElementById('passportSub');
const openPassportBtn = document.getElementById('openPassport');
const closePassportBtn = document.getElementById('closePassport');
let passportOpen = false;

function emptyPassport(){
  return { journeys: 0, hops: 0, years: 0, maxLeap: 0, maxChain: 0, oldest: null, since: '',
    visited: [], eras: {}, themes: {}, done: [], paths: [], days: {} };
}
// ---------- i giorni di viaggio ----------
// Per i traguardi a tempo e il riepilogo del mese: per ogni giorno in cui si è usata l'app,
// t = arrivi in un viaggio, n = curiosità nuove, e = epoche visitate, g = partite,
// c = sfide di oggi completate ('year', 'order', 'where', 'tf'). Si tengono gli ultimi DAYS_MAX giorni.
const DAYS_MAX = 400;
const DAILY_KINDS = ['year', 'order', 'where', 'tf'];
function cleanDays(raw){
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.keys(raw).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort().slice(-DAYS_MAX).forEach(k => {
    const d = raw[k] || {};
    const num = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
    const day = { t: num(d.t), n: num(d.n), g: num(d.g),
      e: Array.isArray(d.e) ? [...new Set(d.e.filter(x => ERA_LABELS[x]))] : [],
      c: Array.isArray(d.c) ? [...new Set(d.c.filter(x => DAILY_KINDS.includes(x)))] : [] };
    if (day.t || day.g || day.c.length) out[k] = day;
  });
  return out;
}
function todayKey(){ return dateKey(new Date()); }
function dayEntry(){
  const key = todayKey();
  if (!passport.days[key]){
    passport.days[key] = { t: 0, n: 0, g: 0, e: [], c: [] };
    const keys = Object.keys(passport.days).sort();
    keys.slice(0, Math.max(0, keys.length - DAYS_MAX)).forEach(k => delete passport.days[k]);
  }
  return passport.days[key];
}
function logTripDay(fact, isNew){
  const d = dayEntry();
  d.t++;
  if (isNew) d.n++;
  if (ERA_LABELS[fact.era] && !d.e.includes(fact.era)) d.e.push(fact.era);
}
function logGameDay(q){
  const d = dayEntry();
  d.g++;
  const kind = q.mode === 'daily' ? 'year' : q.mode === 'order' && q.orderDaily ? 'order'
    : q.mode === 'where' && q.whereDaily ? 'where' : q.mode === 'tf' && q.tfDaily ? 'tf' : '';
  if (kind && !d.c.includes(kind)) d.c.push(kind);
  persistPassport();
}
function dayShift(key, n){
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
// giorni di fila: il più lungo di sempre, e quello in corso (che vale anche se oggi non si è ancora giocato)
function dayStreaks(){
  const keys = Object.keys(passport.days).sort();
  let best = 0, run = 0, prev = '';
  keys.forEach(k => {
    run = prev && dayShift(prev, 1) === k ? run + 1 : 1;
    best = Math.max(best, run);
    prev = k;
  });
  const t = todayKey();
  const current = prev === t || prev === dayShift(t, -1) ? run : 0;
  return { best, current };
}
// il massimo di epoche diverse visitate in sette giorni di fila
function erasInAWeek(){
  const keys = Object.keys(passport.days).sort();
  let best = 0;
  keys.forEach(k => {
    const eras = new Set();
    for (let i = 0; i < 7; i++) (passport.days[dayShift(k, i)] || { e: [] }).e.forEach(e => eras.add(e));
    best = Math.max(best, eras.size);
  });
  return best;
}
function dailiesInADay(){
  return Object.values(passport.days).reduce((m, d) => Math.max(m, d.c.length), 0);
}
let passport = emptyPassport();
const passportVisited = new Set();

function cleanCounts(obj, labels){
  const out = {};
  if (obj && typeof obj === 'object'){
    Object.keys(labels).forEach(k => {
      const n = Number(obj[k]);
      if (Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
    });
  }
  return out;
}
// accetta solo i campi conosciuti, con numeri sensati: il dato può venire da un backup
function cleanPassport(raw){
  const p = emptyPassport();
  if (!raw || typeof raw !== 'object') return p;
  ['journeys', 'hops', 'years', 'maxLeap', 'maxChain'].forEach(k => {
    const n = Number(raw[k]);
    if (Number.isFinite(n) && n > 0) p[k] = Math.floor(n);
  });
  if (Number.isFinite(Number(raw.oldest)) && raw.oldest !== null && raw.oldest !== '') p.oldest = Math.floor(Number(raw.oldest));
  if (typeof raw.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.since)) p.since = raw.since;
  if (Array.isArray(raw.visited)) p.visited = raw.visited.filter(id => typeof id === 'string').slice(-PASSPORT_VISITED_MAX);
  p.eras = cleanCounts(raw.eras, ERA_LABELS);
  p.themes = cleanCounts(raw.themes, THEME_LABELS);
  if (Array.isArray(raw.done)) p.done = raw.done.filter(id => typeof id === 'string');
  if (Array.isArray(raw.paths)) p.paths = raw.paths.filter(id => typeof id === 'string');
  p.days = cleanDays(raw.days);
  return p;
}
function loadPassport(){
  if (!HAS_STORAGE) return;
  try {
    passport = cleanPassport(JSON.parse(localStorage.getItem(PASSPORT_KEY) || 'null'));
  } catch (e) {
    console.error('Passaporto illeggibile, ne inizio uno nuovo', e);
    passport = emptyPassport();
  }
  passportVisited.clear();
  passport.visited.forEach(id => passportVisited.add(id));
}
function persistPassport(){
  cloudDirty();
  if (!HAS_STORAGE) return;
  try {
    passport.visited = Array.from(passportVisited).slice(-PASSPORT_VISITED_MAX);
    localStorage.setItem(PASSPORT_KEY, JSON.stringify(passport));
  } catch (e) {
    console.error('Errore nel salvataggio del passaporto', e);
  }
}

const PATHS = [
  { id: 'tavola', title: 'Storia a tavola', desc: 'Dalla salsa di pesce dei romani al caffè espresso: duemila anni di ricette, ingredienti e abitudini.',
    ids: ['f-232', 'f-500', 'f-503', 'f-504', 'f-341', 'f-508', 'f-515', 'f-518'] },
  { id: 'leggende', title: 'Leggende smentite', desc: 'Storie famosissime che probabilmente non sono andate così: maratone, mele, mostri e panico alla radio.',
    ids: ['f-17', 'f-106', 'f-522', 'f-525', 'f-512', 'f-64', 'f-526', 'f-527'] },
  { id: 'mondo', title: 'Ai confini del mondo', desc: 'Navigatori e viaggiatori che allargarono la mappa, dai mari del Nord al Polo Sud.',
    ids: ['f-528', 'f-25', 'f-274', 'f-308', 'f-58', 'f-149', 'f-78', 'f-494'] },
  { id: 'tempo', title: 'Misurare il tempo', desc: 'Ore da 60 minuti, anni da 445 giorni, giorni cancellati e orologi da tasca: come abbiamo contato il tempo.',
    ids: ['f-215', 'f-18', 'f-294', 'f-365', 'f-337', 'f-432', 'f-69', 'f-399'] },
  { id: 'medicina', title: 'Medici e cure', desc: 'Da Ippocrate alla penicillina: le idee che hanno cambiato il modo di curare.',
    ids: ['f-223', 'f-318', 'f-369', 'f-137', 'f-511', 'f-389', 'f-453', 'f-86'] },
  { id: 'fede', title: 'Fede e potere', desc: 'Faraoni, papi, riformatori e concili: quando la religione ha cambiato la storia.',
    ids: ['f-538', 'f-216', 'f-539', 'f-283', 'f-148', 'f-540', 'f-541', 'f-542'] },
  { id: 'giorni', title: 'La vita di tutti i giorni', desc: 'Graffiti, cibo da strada, terme, forchette e semafori: la storia vista dalla strada.',
    ids: ['f-235', 'f-501', 'f-537', 'f-75', 'f-532', 'f-534', 'f-535', 'f-536'] },
  { id: 'donne', title: 'Donne nella storia', desc: 'Regine, scienziate, pittrici, elettrici e cosmonaute: donne che hanno lasciato il segno, da Hatshepsut a Valentina Tereškova.',
    ids: ['f-211', 'f-209', 'f-254', 'f-267', 'f-377', 'f-383', 'f-440', 'f-468'] },
  { id: 'italia', title: 'Inventato in Italia', desc: 'Università, occhiali, partita doppia, pila, radio, Vespa e un computer da scrivania: idee nate in Italia.',
    ids: ['f-24', 'f-132', 'f-323', 'f-167', 'f-435', 'f-450', 'f-483', 'f-482'] },
  { id: 'epidemie', title: 'Epidemie e contagi', desc: 'Dalla peste antonina al vaiolo sconfitto: come le malattie hanno cambiato il mondo e come abbiamo imparato a difenderci.',
    ids: ['f-260', 'f-266', 'f-127', 'f-21', 'f-388', 'f-387', 'f-190', 'f-489'] },
  { id: 'soldi', title: 'Soldi, banche e borse', desc: 'Tavolette per fare i conti, prime monete, banconote cinesi, fiorini, azioni e bolle: la storia del denaro.',
    ids: ['f-206', 'f-252', 'f-275', 'f-557', 'f-316', 'f-589', 'f-79', 'f-185'] }
];
localizeTable(PATHS, ['title', 'desc']);
function findPath(id){ return PATHS.find(p => p.id === id); }
function pathProgress(p){ return p.ids.filter(id => passportVisited.has(id)).length; }

// traguardi: value() dice a che punto si è, goal quanto serve
const ACHIEVEMENTS = [
  { id: 'primo', name: 'Primo viaggio', desc: 'Parti per il tuo primo viaggio nel tempo', goal: 1, value: p => p.journeys },
  { id: 'abituale', name: 'Viaggiatore abituale', desc: 'Fai 10 viaggi nel tempo', goal: 10, value: p => p.journeys },
  { id: 'catena', name: 'Di tappa in tappa', desc: 'Salta 5 volte di fila da una curiosità all\'altra in un solo viaggio', goal: 5, value: p => p.maxChain },
  { id: 'mille', name: 'Un salto di mille anni', desc: 'Passa da una curiosità a un\'altra lontana almeno 1.000 anni', goal: 1000, value: p => p.maxLeap, unit: 'anni' },
  { id: 'tremila', name: 'Tremila anni in un balzo', desc: 'Attraversa 3.000 anni in un solo salto', goal: 3000, value: p => p.maxLeap, unit: 'anni' },
  { id: 'remoto', name: 'Prima del ferro', desc: 'Raggiungi un momento più antico del 1000 a.C.', goal: 1, value: p => (p.oldest !== null && p.oldest <= -1000 ? 1 : 0) },
  { id: 'epoche', name: 'Tutte le epoche', desc: 'Visita almeno una curiosità di ognuna delle 5 epoche', goal: 5, value: p => Object.keys(p.eras).length },
  { id: 'temi', name: 'Mille interessi', desc: 'Visita almeno una curiosità di ognuno degli 11 temi', goal: Object.keys(THEME_LABELS).length, value: p => Object.keys(p.themes).length },
  { id: 'cinquanta', name: 'Cinquanta tappe', desc: 'Visita 50 curiosità diverse', goal: 50, value: () => passportVisited.size },
  { id: 'occhio', name: 'Occhio per le date', desc: 'Centra l\'anno giusto in «Indovina l\'anno»', goal: 1, value: () => quizStats.exact },
  { id: 'provetto', name: 'Storico provetto', desc: 'Fai almeno 4000 punti in una partita di «Indovina l\'anno»', goal: 4000, value: () => quizStats.best, unit: 'punti' },
  { id: 'costante', name: 'Tre giorni di fila', desc: 'Completa la sfida di oggi per tre giorni di seguito', goal: 3, value: () => quizStats.bestStreak },
  { id: 'percorso', name: 'Sulla strada giusta', desc: 'Completa un percorso a tema', goal: 1, value: p => p.paths.length },
  { id: 'percorsi', name: 'Tutti i percorsi', desc: `Completa tutti i ${PATHS.length} percorsi a tema`, goal: PATHS.length, value: p => p.paths.length },
  { id: 'diecimila', name: 'Diecimila anni', desc: 'Percorri in tutto 10.000 anni avanti e indietro', goal: 10000, value: p => p.years, unit: 'anni' },
  // traguardi a tempo: vengono dai giorni di viaggio (passport.days)
  { id: 'settimana', name: 'Sette giorni di fila', desc: 'Fai un viaggio o una partita per 7 giorni di seguito', goal: 7, value: () => dayStreaks().best, unit: 'giorni' },
  { id: 'mese', name: 'Un mese nella storia', desc: 'Fai un viaggio o una partita per 30 giorni di seguito', goal: 30, value: () => dayStreaks().best, unit: 'giorni' },
  { id: 'giro', name: 'Il giro del tempo', desc: 'Visita curiosità di tutte e 5 le epoche nell\'arco di una settimana', goal: 5, value: () => erasInAWeek() },
  { id: 'poker', name: 'Poker di sfide', desc: 'Completa le quattro sfide di oggi nello stesso giorno', goal: 4, value: () => dailiesInADay() },
  { id: 'infallibile', name: 'Infallibile', desc: 'Rispondi giusto a tutte e dieci le affermazioni di «Vero o falso?»', goal: 1, value: () => (quizStats.tfBest >= 5000 ? 1 : 0) }
];
localizeTable(ACHIEVEMENTS, ['name', 'desc']);
function achievementDone(a){ return a.value(passport) >= a.goal; }

function stampLevel(n){ return STAMP_LEVELS.filter(t => n >= t).length; }

// registra un arrivo: chain è il numero di salti già fatti in questo viaggio (0 all'apertura)
function recordTrip(fact, fromYear, chain){
  const toYear = factYear(fact);
  const leap = Math.abs(yearsBetween(fromYear, toYear));
  const news = passportNews();
  if (chain === 0){
    passport.journeys++;
    if (!passport.since) passport.since = new Date().toISOString().slice(0, 10);
  } else {
    passport.hops++;
    passport.maxLeap = Math.max(passport.maxLeap, leap);
    passport.maxChain = Math.max(passport.maxChain, chain);
  }
  passport.years += leap;
  if (passport.oldest === null || toYear < passport.oldest) passport.oldest = toYear;
  logTripDay(fact, !passportVisited.has(fact.id));
  if (!passportVisited.has(fact.id)){
    passportVisited.add(fact.id);
    const bump = (counts, key, label) => {
      const before = counts[key] || 0;
      counts[key] = before + 1;
      const lv = stampLevel(counts[key]);
      if (lv > stampLevel(before)) (lv === 1 ? news.stamps : news.levels).push(lv === 1 ? label : `${label} al livello ${lv}`);
    };
    if (ERA_LABELS[fact.era]) bump(passport.eras, fact.era, ERA_LABELS[fact.era]);
    (fact.themes || []).forEach(t => { if (THEME_LABELS[t]) bump(passport.themes, t, THEME_SHORT[t] || t); });
  }
  PATHS.forEach(path => {
    if (!passport.paths.includes(path.id) && pathProgress(path) === path.ids.length){
      passport.paths.push(path.id);
      news.paths.push(path.title);
    }
  });
  checkAchievements();
  persistPassport();
  flushPassportNews(900);
}
// timbri e traguardi nuovi, raccolti e mostrati insieme in un solo avviso
let pendingNews = null;
let pendingNewsTimer = 0;
function passportNews(){
  return pendingNews || (pendingNews = { stamps: [], levels: [], goals: [], paths: [] });
}
function checkAchievements(){
  const news = passportNews();
  ACHIEVEMENTS.forEach(a => {
    if (!passport.done.includes(a.id) && achievementDone(a)){
      passport.done.push(a.id);
      news.goals.push(a.name);
    }
  });
}
function flushPassportNews(delay){
  const news = pendingNews;
  if (!news || !(news.stamps.length || news.levels.length || news.goals.length || news.paths.length)) return;
  // il messaggio arriva a salto finito; più arrivi ravvicinati finiscono in un solo avviso
  clearTimeout(pendingNewsTimer);
  pendingNewsTimer = setTimeout(() => {
      pendingNews = null;
      const list = EN ? (arr) => arr.length <= 2 ? arr.join(' and ')
        : arr.slice(0, 2).join(', ') + (arr.length === 3 ? ' and one more' : ` and ${arr.length - 2} more`)
        : (arr) => arr.length <= 2 ? arr.join(' e ')
        : arr.slice(0, 2).join(', ') + (arr.length === 3 ? ' e un altro' : ` e altri ${arr.length - 2}`);
      const parts = news.paths.map(t => `Percorso «${t}» completato!`);
      if (news.goals.length) parts.push((news.goals.length === 1 ? 'Traguardo: ' : 'Traguardi: ') + list(news.goals));
      if (news.stamps.length) parts.push((news.stamps.length === 1 ? 'Nuovo timbro: ' : 'Nuovi timbri: ') + list(news.stamps));
      if (news.levels.length) parts.push('Timbro ' + list(news.levels));
      showToast(parts.join(' · '), 3600);
  }, delay);
}

// backup: unione delle curiosità visitate, per i contatori si tiene il valore più alto
function passportForBackup(){
  persistPassport();
  return Object.assign({}, passport, { visited: Array.from(passportVisited) });
}
function mergePassport(raw){
  if (!raw) return 0;
  const other = cleanPassport(raw);
  const before = JSON.stringify(passport) + passportVisited.size;
  ['journeys', 'hops', 'years', 'maxLeap', 'maxChain'].forEach(k => { passport[k] = Math.max(passport[k], other[k]); });
  if (other.oldest !== null && (passport.oldest === null || other.oldest < passport.oldest)) passport.oldest = other.oldest;
  if (other.since && (!passport.since || other.since < passport.since)) passport.since = other.since;
  other.visited.forEach(id => passportVisited.add(id));
  Object.keys(other.eras).forEach(k => { passport.eras[k] = Math.max(passport.eras[k] || 0, other.eras[k]); });
  other.paths.forEach(id => { if (!passport.paths.includes(id)) passport.paths.push(id); });
  Object.keys(other.themes).forEach(k => { passport.themes[k] = Math.max(passport.themes[k] || 0, other.themes[k]); });
  Object.keys(other.days).forEach(k => {
    const a = passport.days[k], b = other.days[k];
    passport.days[k] = !a ? b : { t: Math.max(a.t, b.t), n: Math.max(a.n, b.n), g: Math.max(a.g, b.g),
      e: [...new Set([...a.e, ...b.e])], c: [...new Set([...a.c, ...b.c])] };
  });
  passport.days = cleanDays(passport.days);
  ACHIEVEMENTS.forEach(a => { if (!passport.done.includes(a.id) && (other.done.includes(a.id) || achievementDone(a))) passport.done.push(a.id); });
  persistPassport();
  return (JSON.stringify(passport) + passportVisited.size) === before ? 0 : 1;
}

const STAMP_ICONS = {
  antichita: '<path d="M4 20h16M5 9h14M12 4l7 5H5zM7 9v11M12 9v11M17 9v11"/>',
  medioevo: '<path d="M4 20V8l2 1V6l2 1V5h8v2l2-1v3l2-1v12zM10 20v-5a2 2 0 0 1 4 0v5"/>',
  rinascimento: '<path d="M4 20h16M6 20v-6a6 6 0 0 1 12 0v6M12 8V4M9 20v-5M15 20v-5"/>',
  moderna: '<path d="M4 12h16M12 4v16M6 6l12 12M18 6L6 18"/><circle cx="12" cy="12" r="3"/>',
  contemporanea: '<path d="M5 20V9h4v11M10 20V4h5v16M16 20v-8h3v8M3 20h18"/>',
  scienza: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7 15h10"/>',
  tecnologia: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M5 19l3-3M16 8l3-3"/>',
  arte: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-2 0-3 3 0 4-1 3-3 3-5c0-4-4-7-9-7z"/><circle cx="8" cy="10" r="1"/><circle cx="12" cy="7" r="1"/><circle cx="16" cy="10" r="1"/>',
  cibo: '<path d="M5 11h14a7 7 0 0 1-14 0zM4 21h16M9 7c0-2 2-2 2-4M13 7c0-2 2-2 2-4"/>',
  guerre: '<path d="M5 19L19 5M15 5h4v4M9 13l2 2M5 15l4 4M3 21l3-3"/>',
  politica: '<path d="M4 18h16l-2-10-4 4-2-6-2 6-4-4z"/>',
  religione: '<path d="M12 3v18M7 8h10M8 21h8"/>',
  esplorazioni: '<circle cx="12" cy="12" r="9"/><path d="M15 9l-2 4-4 2 2-4z"/>',
  economia: '<circle cx="12" cy="12" r="8"/><path d="M15 9a3 3 0 0 0-3-1.5c-2 0-3 1-3 2.2C9 13 15 11 15 14.3c0 1.3-1.2 2.2-3 2.2A3.2 3.2 0 0 1 9 15M12 6v1.5M12 16.5V18"/>',
  vita: '<path d="M4 11l8-7 8 7M6 10v10h12V10M10 20v-5h4v5"/>',
  miti: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z"/>'
};
const ERA_STAMP = { antichita: 'Antichità', medioevo: 'Medioevo', rinascimento: 'Rinascimento', moderna: 'Moderna', contemporanea: 'Contemporanea' };
localizeTable(ERA_STAMP);
function stampHtml(key, label, count, color){
  const lv = stampLevel(count);
  const rot = ((hashString(key) % 17) - 8) + 'deg';
  const stars = lv ? '★'.repeat(lv) + '☆'.repeat(STAMP_LEVELS.length - lv) : '';
  const next = STAMP_LEVELS.find(t => count < t);
  const countTxt = !count ? 'da visitare' : (count === 1 ? '1 curiosità' : count + ' curiosità');
  const fullTxt = !count ? 'ancora da visitare' : countTxt + (next ? `, prossimo livello a ${next}` : ', livello massimo');
  return `<li class="stamp${lv ? '' : ' locked'}" style="${lv ? `--c:${color};` : ''}--rot:${rot}" aria-label="${escapeHtml(label)}: ${fullTxt}">
    <span class="stamp-ink" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${STAMP_ICONS[key] || ''}</svg><b>${escapeHtml(ERA_STAMP[key] || label)}</b>${stars ? `<span class="stamp-stars">${stars}</span>` : ''}</span>
    <span class="stamp-name" aria-hidden="true">${escapeHtml(label)}<span class="stamp-count">${countTxt}</span></span>
  </li>`;
}
function formatCount(n){ return Number(n).toLocaleString(LOCALE); }

// il prossimo viaggio suggerito: un'epoca mai vista, poi un tema mai visto, poi qualcosa di nuovo
function passportSuggestion(){
  const pool = ALL_SEEDS.length ? ALL_SEEDS : FACTS;
  const fresh = pool.filter(f => !passportVisited.has(f.id));
  const eras = Object.keys(ERA_LABELS).filter(e => !passport.eras[e]);
  if (eras.length){
    const era = eras[Math.floor(Math.random() * eras.length)];
    const list = fresh.filter(f => f.era === era);
    if (list.length) return { fact: list[Math.floor(Math.random() * list.length)], label: `Parti per un'epoca mai visitata: ${ERA_LABELS[era]}` };
  }
  const themes = Object.keys(THEME_LABELS).filter(t => !passport.themes[t]);
  if (themes.length){
    const t = themes[Math.floor(Math.random() * themes.length)];
    const list = fresh.filter(f => (f.themes || []).includes(t));
    if (list.length) return { fact: list[Math.floor(Math.random() * list.length)], label: `Parti per un tema mai visitato: ${THEME_SHORT[t] || t}` };
  }
  const list = fresh.length ? fresh : pool;
  if (!list.length) return null;
  return { fact: list[Math.floor(Math.random() * list.length)], label: 'Parti per una curiosità mai vista' };
}

// ---------- statistiche dei giochi ----------
// In fondo alla schermata dei giochi: per ogni gioco partite, media e record; le epoche, dalla
// più forte alla più debole (punti medi per curiosità, da Indovina l'anno, Dove è successo? e
// Vero o falso?); le sfide di oggi di fila e i giorni di fila in cui si è usata l'app.
const STATS_GAMES = [
  ['year', "Indovina l'anno", () => quizStats.games, () => quizStats.best, 1000 * 5],
  ['order', 'Metti in ordine', () => quizStats.orderGames, () => quizStats.orderBest, 1000 * 5],
  ['where', 'Dove è successo?', () => quizStats.whereGames, () => quizStats.whereBest, 1000 * 5],
  ['tf', 'Vero o falso?', () => quizStats.tfGames, () => quizStats.tfBest, 500 * 10],
];
if (EN) STATS_GAMES.forEach(g => { g[1] = tr(g[1]); });
const STATS_MIN_ERA = 3; // curiosità giocate perché un'epoca conti tra la più forte e la più debole
function gameStatsHtml(){
  const played = STATS_GAMES.some(([, , games]) => games() > 0);
  if (!played) return '';
  const fmt = n => Math.round(n).toLocaleString(LOCALE);
  const rows = STATS_GAMES.map(([k, name, games, best, max]) => {
    const a = quizStats.avg[k];
    const avg = a && a[1] ? fmt(a[0] / a[1]) : '–';
    return `<tr><th scope="row">${name}</th><td>${fmt(games())}</td><td>${avg}</td><td>${best() ? `${fmt(best())}<small> / ${fmt(max)}</small>` : '–'}</td></tr>`;
  }).join('');
  const eras = Object.keys(ERA_LABELS).map(k => {
    const v = quizStats.eraPts[k];
    return { k, n: v ? v[1] : 0, pct: v && v[1] ? Math.round(v[0] / v[1] / 10) : 0 };
  });
  const ranked = eras.filter(e => e.n >= STATS_MIN_ERA).sort((a, b) => b.pct - a.pct);
  const strong = ranked.length >= 2 ? ranked[0] : null;
  const weak = ranked.length >= 2 ? ranked[ranked.length - 1] : null;
  const bars = eras.map(e => `<li style="--c:${ERA_COLORS[e.k]}">
      <span class="gs-era">${ERA_LABELS[e.k]}${e === strong ? ' <b>la tua migliore</b>' : e === weak ? ' <b>da ripassare</b>' : ''}</span>
      <span class="gs-bar" aria-hidden="true"><i style="width:${e.pct}%"></i></span>
      <span class="gs-pct">${e.n ? e.pct + '%' : '–'}<small>${e.n ? ` · ${e.n}` : ''}</small></span>
    </li>`).join('');
  const days = dayStreaks();
  const streak = quizStats.streak > 0 && quizStats.lastDaily >= dayBefore(dateKey(new Date())) ? quizStats.streak : 0;
  return `<details class="g-stats" id="gameStats">
    <summary>Le tue statistiche</summary>
    <table class="gs-table">
      <thead><tr><th scope="col">Gioco</th><th scope="col">Partite</th><th scope="col">Media</th><th scope="col">Record</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <h4 class="gs-h">Le epoche<small>punti medi per curiosità</small></h4>
    <ul class="gs-eras">${bars}</ul>
    <ul class="gs-streaks">
      <li><span class="pp-num">${streak}</span><span class="pp-lbl">sfide di «Indovina l'anno» di fila${quizStats.bestStreak ? ` · record ${quizStats.bestStreak}` : ''}</span></li>
      <li><span class="pp-num">${days.current}</span><span class="pp-lbl">giorni di fila con Cronoteca${days.best ? ` · record ${days.best}` : ''}</span></li>
    </ul>
  </details>`;
}

// ---------- il tuo mese nella storia ----------
// Nel passaporto: viaggi, curiosità nuove, giorni, partite e sfide del mese, con l'epoca più
// visitata, da condividere. Nei primi giorni del mese, se questo è ancora vuoto, si vede il mese prima.
function monthSummary(){
  const now = new Date();
  let ym = dateKey(now).slice(0, 7);
  const daysOf = m => Object.entries(passport.days).filter(([k]) => k.startsWith(m));
  if (!daysOf(ym).length && now.getDate() <= 7){
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 15);
    ym = dateKey(prev).slice(0, 7);
  }
  const list = daysOf(ym);
  if (!list.length) return null;
  const sum = key => list.reduce((s, [, d]) => s + d[key], 0);
  const eraDays = {};
  list.forEach(([, d]) => d.e.forEach(e => { eraDays[e] = (eraDays[e] || 0) + 1; }));
  const fav = Object.entries(eraDays).sort((a, b) => b[1] - a[1])[0];
  const month = new Date(ym + '-15T12:00:00').toLocaleDateString(LOCALE, { month: 'long' });
  return { ym, month, days: list.length, trips: sum('t'), fresh: sum('n'), games: sum('g'),
    dailies: list.reduce((s, [, d]) => s + d.c.length, 0), era: fav ? fav[0] : '' };
}
function monthSummaryHtml(){
  const m = monthSummary();
  if (!m) return '';
  const stat = (n, one, many) => `<li><span class="pp-num">${formatCount(n)}</span><span class="pp-lbl">${n === 1 ? one : many}</span></li>`;
  return `<section class="pp-month">
    <h3 class="pp-h">Il tuo ${escapeHtml(m.month)} nella storia</h3>
    <ul class="pp-stats">
      ${stat(m.days, 'giorno di viaggio', 'giorni di viaggio')}
      ${stat(m.fresh, 'curiosità nuova', 'curiosità nuove')}
      ${stat(m.games, 'partita', 'partite')}
      ${stat(m.dailies, 'sfida di oggi', 'sfide di oggi')}
    </ul>
    ${m.era ? `<p class="pp-month-era">L'epoca del mese: <b style="color:${ERA_COLORS[m.era]}">${ERA_LABELS[m.era]}</b></p>` : ''}
    <button type="button" class="tool-btn pp-month-share">${shareIcon}Condividi il mese</button>
  </section>`;
}
async function shareMonth(){
  const m = monthSummary();
  if (!m) return;
  const text = EN ? `My ${m.month} on Cronoteca: ${m.days} ${m.days === 1 ? 'day' : 'days'} of time travel, ` +
    `${m.fresh} new ${m.fresh === 1 ? 'curiosity' : 'curiosities'}, ${m.games} ${m.games === 1 ? 'game' : 'games'}` +
    `${m.era ? ` and a soft spot for the ${ERA_LABELS[m.era]}` : ''}.` :
    `Il mio ${m.month} su Cronoteca: ${m.days} ${m.days === 1 ? 'giorno' : 'giorni'} di viaggio nel tempo, ` +
    `${m.fresh} ${m.fresh === 1 ? 'curiosità nuova' : 'curiosità nuove'}, ${m.games} ${m.games === 1 ? 'partita' : 'partite'}` +
    `${m.era ? ` e un debole per ${ERA_LABELS[m.era].toLowerCase().replace(/^età/, "l'età")}` : ''}.`;
  const url = location.origin + location.pathname;
  if (navigator.share){
    try { await navigator.share({ text, url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text + '\n' + url);
    showToast('Riepilogo copiato: incollalo dove vuoi');
  } catch (e) {
    showToast('Non riesco a copiare il riepilogo');
  }
}

function renderPassport(){
  const p = passport;
  passportSub.textContent = p.since
    ? 'In viaggio dal ' + new Date(p.since + 'T12:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })
    : 'Ancora nessun viaggio';
  const stat = (n, lbl) => `<li><span class="pp-num">${n}</span><span class="pp-lbl">${lbl}</span></li>`;
  const sug = passportSuggestion();
  const eraKeys = Object.keys(ERA_LABELS);
  const themeKeys = Object.keys(THEME_LABELS);
  const goalsDone = ACHIEVEMENTS.filter(achievementDone).length;
  passportBody.innerHTML = `
    ${p.journeys ? '' : '<p class="pp-empty">Tocca «Viaggia» su una curiosità: ogni viaggio nel tempo lascia un timbro qui, uno per epoca e uno per tema.</p>'}
    <ul class="pp-stats">
      ${stat(formatCount(p.journeys), p.journeys === 1 ? 'viaggio' : 'viaggi')}
      ${stat(formatCount(passportVisited.size), 'curiosità visitate')}
      ${stat(formatCount(p.maxLeap), 'anni nel salto più lungo')}
      ${stat(formatCount(p.years), 'anni percorsi in tutto')}
    </ul>
    ${sug ? `<button type="button" class="pp-go" data-id="${escapeHtml(sug.fact.id)}">${travelIcon}<span>${escapeHtml(sug.label)}</span></button>` : ''}
    ${monthSummaryHtml()}
    <section class="pp-quiz">
      <h3 class="pp-h">Giochi</h3>
      <p>${quizStats.games
        ? `${quizStats.games === 1 ? '1 partita' : quizStats.games + ' partite'} · record ${quizStats.best.toLocaleString(LOCALE)} punti · ${quizStats.exact === 1 ? '1 anno centrato' : quizStats.exact + ' anni centrati'}${reviewFacts().length ? ` · ${reviewFacts().length} da ripassare` : ''}${quizStats.orderBest ? ` · Metti in ordine: record ${quizStats.orderBest.toLocaleString(LOCALE)}` : ''}${quizStats.whereBest ? ` · Dove è successo?: record ${quizStats.whereBest.toLocaleString(LOCALE)}` : ''}${quizStats.tfBest ? ` · Vero o falso?: record ${quizStats.tfBest.toLocaleString(LOCALE)}` : ''}`
        : 'Indovina l\'anno, Metti in ordine, Dove è successo? e Vero o falso?: quattro giochi, ognuno con una sfida nuova ogni giorno.'}</p>
      <button type="button" class="tool-btn pp-play">Apri i giochi</button>
    </section>
    <h3 class="pp-h">Epoche<small>${eraKeys.filter(k => p.eras[k]).length}/${eraKeys.length}</small></h3>
    <ul class="pp-stamps">${eraKeys.map((k, i) => stampHtml(k, ERA_LABELS[k], p.eras[k] || 0, ERA_COLORS[k])).join('')}</ul>
    <h3 class="pp-h">Temi<small>${themeKeys.filter(k => p.themes[k]).length}/${themeKeys.length}</small></h3>
    <ul class="pp-stamps">${themeKeys.map((k, i) => stampHtml(k, THEME_SHORT[k] || k, p.themes[k] || 0, 'var(--gold)')).join('')}</ul>
    <h3 class="pp-h">Traguardi<small>${goalsDone}/${ACHIEVEMENTS.length}</small></h3>
    <ul class="pp-goals">${ACHIEVEMENTS.map(a => {
      const v = Math.min(a.value(p), a.goal);
      const done = achievementDone(a);
      const prog = a.goal > 1 && !done ? ` · ${formatCount(v)}/${formatCount(a.goal)}${a.unit ? ' ' + a.unit : ''}` : '';
      return `<li class="goal${done ? ' done' : ''}">
        <span class="goal-mark" aria-hidden="true">${done ? '✓' : ''}</span>
        <span class="goal-name">${escapeHtml(a.name)}<span class="sr-only">${done ? ' (raggiunto)' : ' (da raggiungere)'}</span></span>
        <span class="goal-desc">${escapeHtml(a.desc)}${prog}</span>
        ${a.goal > 1 ? `<span class="goal-bar" aria-hidden="true"><i style="width:${Math.round(v / a.goal * 100)}%"></i></span>` : ''}
      </li>`;
    }).join('')}</ul>`;
}

function openPassport(){
  if (passportOpen) return;
  passportOpen = true;
  renderPassport();
  passportBody.scrollTop = 0;
  passportEl.classList.add('open');
  passportEl.setAttribute('aria-hidden', 'false');
  feed.inert = true;
  progressTrackEl.inert = true;
  pushPanelState({ passport: true });
  closePassportBtn.focus({ preventScroll: true });
}
function closePassport(fromPopState){
  if (!passportOpen) return;
  passportOpen = false;
  passportEl.classList.remove('open');
  passportEl.setAttribute('aria-hidden', 'true');
  feed.inert = false;
  progressTrackEl.inert = false;
  if (!fromPopState && history.state && history.state.passport) popOwnState();
  openPassportBtn.focus({ preventScroll: true });
}
openPassportBtn.addEventListener('click', openPassport);
closePassportBtn.addEventListener('click', () => closePassport(false));
passportBody.addEventListener('click', (e) => {
  const go = e.target.closest('.pp-go');
  if (go) openJourney(go.dataset.id, go);
  const play = e.target.closest('.pp-play');
  if (play) openQuiz(play);
  if (e.target.closest('.pp-month-share')) shareMonth();
});
loadPassport();

// ---------- gioco: indovina l'anno ----------
// Cinque curiosità, una per epoca: si vede la scena e il titolo, e si trascina il segnalino
// sulla linea del tempo fino all'anno giusto. Più ci si avvicina più punti (fino a 1000);
// per le curiosità di un secolo o di un intervallo vale qualsiasi anno al suo interno.
// La sfida di oggi è uguale per tutti (scelta a partire dalla data); poi si gioca libero.
const QUIZ_KEY = 'cronoteca-quiz-v1';
const QUIZ_ROUNDS = 5;
const ORDER_ROUNDS = 5;   // «Metti in ordine»: manche per partita
const ORDER_CARDS = 4;    // curiosità da ordinare in ogni manche
const ORDER_GAP = 25;     // anni minimi tra due curiosità della stessa manche
const QUIZ_REVIEW_BELOW = 400; // sotto questi punti (🟧 e 🟥) la curiosità va nel ripasso
const QUIZ_REVIEW_MAX = 60;
const quizEl = document.getElementById('quiz');
const qScene = document.getElementById('qScene');
const qStage = document.getElementById('qStage');
const qDock = document.getElementById('qDock');
const qProgress = document.getElementById('qProgress');
const qWhere = document.getElementById('qWhere');
const qClose = document.getElementById('qClose');
const openQuizBtn = document.getElementById('openQuiz');
let quiz = null;
// argomento delle partite libere: '' (tutto), 'era:medioevo', 'tema:cibo'
let quizTopic = '';
function topicMatch(topic){
  const [kind, key] = (topic || '').split(':');
  if (kind === 'era') return f => f.era === key;
  if (kind === 'tema') return f => (f.themes || []).includes(key);
  return () => true;
}
function topicLabel(topic){
  const [kind, key] = (topic || '').split(':');
  return kind === 'era' ? ERA_LABELS[key] || '' : kind === 'tema' ? THEME_LABELS[key] || '' : '';
}
function freeLabel(main){
  return (main ? 'Gioca una partita libera' : 'oppure gioca una partita libera') + (quizTopic ? ': ' + topicLabel(quizTopic) : '');
}
function quizTopicSelect(){
  const pool = quizPool();
  const option = (value, label) => {
    const n = pool.filter(topicMatch(value)).length;
    const off = n < QUIZ_ROUNDS;
    return `<option value="${value}"${value === quizTopic ? ' selected' : ''}${off ? ' disabled' : ''}>${escapeHtml(label)}${off ? ' (poche curiosità)' : ''}</option>`;
  };
  return `<div class="q-topic">
    <label for="qTopic">Partita libera su</label>
    <select id="qTopic">
      <option value=""${quizTopic ? '' : ' selected'}>tutte le epoche e i temi</option>
      <optgroup label="Epoche">${Object.entries(ERA_LABELS).map(([k, v]) => option('era:' + k, v)).join('')}</optgroup>
      <optgroup label="Temi">${Object.entries(THEME_LABELS).map(([k, v]) => option('tema:' + k, v)).join('')}</optgroup>
    </select>
  </div>`;
}
const quizInert = [];

function emptyQuizStats(){
  return { games: 0, best: 0, exact: 0, streak: 0, bestStreak: 0, lastDaily: '', daily: null, review: [], orderGames: 0, orderBest: 0, orderDaily: null, whereGames: 0, whereBest: 0, whereDaily: null,
    tfGames: 0, tfBest: 0, tfDaily: null,
    // per le statistiche: punti di tutte le partite (per la media) e, per epoca, punti e curiosità giocate
    avg: {}, eraPts: {} };
}
let quizStats = emptyQuizStats();
function cleanQuizStats(raw){
  const q = emptyQuizStats();
  if (!raw || typeof raw !== 'object') return q;
  ['games', 'best', 'exact', 'streak', 'bestStreak', 'orderGames', 'orderBest', 'whereGames', 'whereBest', 'tfGames', 'tfBest'].forEach(k => {
    const n = Number(raw[k]);
    if (Number.isFinite(n) && n > 0) q[k] = Math.floor(n);
  });
  q.best = Math.min(q.best, QUIZ_ROUNDS * 1000);
  q.orderBest = Math.min(q.orderBest, ORDER_ROUNDS * 1000);
  q.whereBest = Math.min(q.whereBest, WHERE_ROUNDS * 1000);
  q.tfBest = Math.min(q.tfBest, 10 * 500);
  // [somma dei punti, partite] per gioco, contate da quando ci sono le statistiche
  if (raw.avg && typeof raw.avg === 'object'){
    ['year', 'order', 'where', 'tf'].forEach(k => {
      const v = raw.avg[k];
      if (Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n) && n >= 0) && v[0] <= v[1] * 5000) q.avg[k] = [Math.round(v[0]), Math.floor(v[1])];
    });
  }
  if (raw.eraPts && typeof raw.eraPts === 'object'){
    Object.keys(ERA_LABELS).forEach(k => {
      const v = raw.eraPts[k];
      if (Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n) && n >= 0) && v[0] <= v[1] * 1000) q.eraPts[k] = [Math.round(v[0]), Math.floor(v[1])];
    });
  }
  if (typeof raw.lastDaily === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastDaily)) q.lastDaily = raw.lastDaily;
  const cleanDaily = (d, rounds) => (d && typeof d === 'object' && typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(Number(d.score)))
    ? { date: d.date, score: Math.max(0, Math.min(rounds * 1000, Math.floor(Number(d.score)))),
        marks: Array.isArray(d.marks) ? d.marks.filter(m => Number.isFinite(m)).slice(0, rounds) : [] }
    : null;
  q.daily = cleanDaily(raw.daily, QUIZ_ROUNDS);
  q.orderDaily = cleanDaily(raw.orderDaily, ORDER_ROUNDS);
  q.whereDaily = cleanDaily(raw.whereDaily, WHERE_ROUNDS);
  q.tfDaily = cleanDaily(raw.tfDaily, 10);
  if (Array.isArray(raw.review)){
    q.review = [...new Set(raw.review.filter(id => typeof id === 'string' && /^[\w-]{1,40}$/.test(id)))].slice(0, QUIZ_REVIEW_MAX);
  }
  return q;
}
function loadQuizStats(){
  if (!HAS_STORAGE) return;
  try { quizStats = cleanQuizStats(JSON.parse(localStorage.getItem(QUIZ_KEY) || 'null')); }
  catch (e) { console.error('Punteggi del gioco illeggibili, riparto da zero', e); quizStats = emptyQuizStats(); }
}
function persistQuizStats(){
  cloudDirty();
  if (!HAS_STORAGE) return;
  try { localStorage.setItem(QUIZ_KEY, JSON.stringify(quizStats)); }
  catch (e) { console.error('Errore nel salvataggio dei punteggi del gioco', e); }
}
function mergeQuizStats(raw){
  if (!raw) return 0;
  const other = cleanQuizStats(raw);
  const before = JSON.stringify(quizStats);
  ['games', 'best', 'exact', 'bestStreak', 'orderGames', 'orderBest', 'whereGames', 'whereBest', 'tfGames', 'tfBest'].forEach(k => { quizStats[k] = Math.max(quizStats[k], other[k]); });
  Object.keys(other.avg).forEach(k => { if (!quizStats.avg[k] || other.avg[k][1] > quizStats.avg[k][1]) quizStats.avg[k] = other.avg[k]; });
  Object.keys(other.eraPts).forEach(k => { if (!quizStats.eraPts[k] || other.eraPts[k][1] > quizStats.eraPts[k][1]) quizStats.eraPts[k] = other.eraPts[k]; });
  if (other.lastDaily > quizStats.lastDaily){ quizStats.lastDaily = other.lastDaily; quizStats.streak = other.streak; }
  if (other.daily && (!quizStats.daily || other.daily.date > quizStats.daily.date)) quizStats.daily = other.daily;
  if (other.orderDaily && (!quizStats.orderDaily || other.orderDaily.date > quizStats.orderDaily.date)) quizStats.orderDaily = other.orderDaily;
  if (other.whereDaily && (!quizStats.whereDaily || other.whereDaily.date > quizStats.whereDaily.date)) quizStats.whereDaily = other.whereDaily;
  if (other.tfDaily && (!quizStats.tfDaily || other.tfDaily.date > quizStats.tfDaily.date)) quizStats.tfDaily = other.tfDaily;
  quizStats.review = [...new Set([...quizStats.review, ...other.review])].slice(0, QUIZ_REVIEW_MAX);
  persistQuizStats();
  return JSON.stringify(quizStats) === before ? 0 : 1;
}

// data locale come "2026-12-13"
function dateKey(d){
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function dayBefore(key){
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return dateKey(d);
}

// le curiosità adatte: data entro un secolo, non troppo antica, e titolo senza l'anno dentro
function quizPool(){
  return (ALL_SEEDS.length ? ALL_SEEDS : FACTS).filter(f => {
    const s = yearSpan(f.year);
    return s && s[1] - s[0] <= 100 && s[0] >= -3000 && s[1] <= NOW_YEAR && ERA_LABELS[f.era] &&
      !/\d/.test(f.title) && !/\b[IVXLC]{2,}\b/.test(f.title);
  });
}
// il testo della curiosità senza gli indizi sulla data: anni, secoli, numeri romani
const QUIZ_MASK_I = new RegExp([
  "\\d[\\d.]*\\s*[ad]\\.\\s?C\\.",
  // anni di quattro cifre (anche «1990-91»), ma non numeri come 1936,27 o 11 000
  "(?<![\\d.,]|\\d[\\s\\u00A0\\u202F])\\d{4}(?:[-–]\\d{2,4})?(?!\\d)(?![.,]\\d)(?![\\s\\u00A0\\u202F]\\d{3}\\b)",
  // tre cifre solo dove sembrano un anno: «nel 476», «dell'800», «il 711»
  "(?<=(?:\\b(?:nel|del|dal|al|il|anno|verso|entro|tra|fra|e|dopo|prima)\\s|['’]))\\d{3}(?:[-–]\\d{2,3})?(?!\\d)(?![.,]\\d)",
  // distanze nel tempo che permettono di fare il conto: «circa 500 anni prima di Colombo»
  "(?<![\\d.,])\\d{2,4}(?=\\s+anni\\s+(?:prima|dopo|più\\s+tardi)\\b)",
  "\\b(?:prim|second|terz|quart|quint|sest|settim|ottav|non|decim|\\w+esim)[oa]\\s+secol[oi]",
  "\\b(?:duecent|trecent|quattrocent|cinquecent|seicent|settecent|ottocent|novecent)\\w*",
  "\\banni\\s+(?:dieci|venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta)\\b",
  "['’]\\d{2}\\b"
].join('|'), 'gi');
const QUIZ_MASK_R = /\b[IVXL]+\s+(?:secol[oi]|sec\.)|\b[IVXL]{2,}\b|\b[ad]\.\s?C\./g;
// gli stessi indizi nei testi in inglese: «in 476», «the 1920s», «16th century», «44 BC»
const QUIZ_MASK_EN = new RegExp([
  "\\b(?:AD|c\\.)\\s?\\d+(?:,\\d{3})*",
  "\\d+(?:,\\d{3})*\\s*(?:BC|AD|BCE|CE)\\b",
  "(?<![\\d.,]|\\d[\\s\\u00A0\\u202F])\\d{4}(?:[-–]\\d{2,4})?s?(?!\\d)(?![.,]\\d)(?!,\\d{3}\\b)",
  "(?<=\\b(?:in|of|from|to|by|around|until|till|after|before|year|and|the|since|between|about|c\\.)\\s)\\d{3}(?:[-–]\\d{2,3})?s?(?!\\d)(?![.,]\\d)",
  "(?<![\\d.,])\\d{2,4}(?=\\s+years\\s+(?:before|after|later|earlier)\\b)",
  "\\b\\d{1,2}(?:st|nd|rd|th)(?:(?:[\\s-]+(?:and|or|to)[\\s-]+|[-–])\\d{1,2}(?:st|nd|rd|th))?[\\s-]+(?:centur(?:y|ies)|millenni(?:um|a))",
  "\\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty-first)[\\s-]+centur(?:y|ies)",
  "\\b(?:twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)\\b",
  "['’]\\d{2}s?\\b",
  "\\b[IVXL]{2,}\\b"
].join('|'), 'gi');
function maskedQuizText(text){
  const ranges = [];
  for (const re of (EN ? [QUIZ_MASK_EN] : [QUIZ_MASK_I, QUIZ_MASK_R])){
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) ranges.push([m.index, m.index + m[0].length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let html = '', at = 0;
  for (const [a, b] of ranges){
    if (b <= at) continue;
    html += escapeHtml(text.slice(at, a)) +
      `<span class="q-mask"><span aria-hidden="true">••••</span><span class="sr-only">data nascosta</span></span>`;
    at = b;
  }
  return html + escapeHtml(text.slice(at));
}
function pickQuizFacts(rand, topic){
  const pool = quizPool().filter(topicMatch(topic));
  const eras = Object.keys(ERA_LABELS);
  for (let i = eras.length - 1; i > 0; i--){
    const j = Math.floor(rand() * (i + 1));
    [eras[i], eras[j]] = [eras[j], eras[i]];
  }
  const used = new Set();
  const picked = [];
  for (let i = 0; i < QUIZ_ROUNDS; i++){
    const era = eras[i % eras.length];
    let list = pool.filter(f => f.era === era && !used.has(f.id));
    if (!list.length) list = pool.filter(f => !used.has(f.id));
    if (!list.length) break;
    // in ordine di id, così la sfida di oggi è la stessa su ogni telefono
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    const f = list[Math.floor(rand() * list.length)];
    used.add(f.id);
    picked.push(f);
  }
  return picked;
}

// anni sulla linea del tempo (stessa scala logaritmica del viaggio)
const TL_LOG_SPAN = Math.log10(1 + (NOW_YEAR - TL_START) / 10);
function yearAtPos(p){
  const ago = 10 * (Math.pow(10, (1 - p / 100) * TL_LOG_SPAN) - 1);
  const y = Math.round(NOW_YEAR - ago);
  return y === 0 ? 1 : Math.max(TL_START, Math.min(NOW_YEAR, y));
}
// somma anni saltando l'anno zero, che non esiste
function addYears(y, d){
  let a = y < 0 ? y + 1 : y;
  a += d;
  const r = a <= 0 ? a - 1 : a;
  return Math.max(TL_START, Math.min(NOW_YEAR, r));
}
function quizStep(y){
  const ago = NOW_YEAR - y;
  return ago >= 1500 ? 10 : ago >= 500 ? 5 : 1;
}
function quizError(fact, guess){
  const [a, b] = yearSpan(fact.year);
  if (guess >= a && guess <= b) return 0;
  return Math.abs(yearsBetween(guess, guess < a ? a : b));
}
// più l'evento è lontano, più si perdona l'errore: 10 anni pesano sul Novecento, poco su Roma antica
function quizPoints(fact, err){
  const scale = Math.max(15, (NOW_YEAR - factYear(fact)) * 0.1);
  return Math.round(1000 * Math.exp(-err / scale));
}
function quizVerdict(err, pts){
  if (err === 0) return 'Centrato!';
  if (pts >= 800) return 'Vicinissimo!';
  if (pts >= 500) return 'Ci sei quasi';
  if (pts >= 200) return 'Non lontano';
  return 'Fuori strada';
}
function quizMark(pts){ return pts >= 800 ? '🟩' : pts >= 400 ? '🟨' : pts >= 100 ? '🟧' : '🟥'; }
function scoreVerdict(total){
  const max = QUIZ_ROUNDS * 1000;
  if (total >= max * 0.9) return 'Memoria da archivista';
  if (total >= max * 0.75) return 'Storico provetto';
  if (total >= max * 0.5) return 'Buon viaggiatore nel tempo';
  if (total >= max * 0.25) return 'Turista del passato';
  return 'Appena sbarcato nella storia';
}
function differenceText(guess, fact, err){
  if (err === 0) return `Hai detto ${formatYearNum(guess)}: proprio così.`;
  const d = yearsBetween(factYear(fact), guess);
  if (EN) return `You said ${formatYearNum(guess)}: ${err === 1 ? 'one year' : err.toLocaleString(LOCALE) + ' years'} too ${d < 0 ? 'early' : 'late'}.`;
  const n = err === 1 ? 'un anno' : err.toLocaleString(LOCALE) + ' anni';
  return `Hai detto ${formatYearNum(guess)}: ${n} ${d < 0 ? 'prima' : 'dopo'}.`;
}

function quizTimelineHtml(){
  const bar = TL_SEGMENTS.map(([a, b, era]) =>
    `<i style="width:${(timelinePos(b) - timelinePos(a)).toFixed(2)}%;background:${ERA_COLORS[era]}"></i>`).join('');
  const ticks = TL_TICKS.map(([y, label]) => `<span class="j-tl-tick" style="left:${timelinePos(y).toFixed(2)}%">${label}</span>`).join('');
  return `<div class="j-tl-bar">${bar}</div>${ticks}`;
}

// le curiosità sbagliate da ripassare (solo quelle che esistono ancora e possono stare nel gioco)
function reviewFacts(){
  const pool = new Set(quizPool().map(f => f.id));
  return quizStats.review.filter(id => pool.has(id)).map(findFact).filter(Boolean);
}
function reviewLabel(){
  const n = reviewFacts().length;
  return n ? `Ripassa gli errori (${n})` : '';
}
function updateReview(round){
  const id = round.fact.id;
  const had = quizStats.review.includes(id);
  quizStats.review = quizStats.review.filter(x => x !== id);
  if (round.points < QUIZ_REVIEW_BELOW){
    quizStats.review.unshift(id);
    quizStats.review.length = Math.min(quizStats.review.length, QUIZ_REVIEW_MAX);
    round.review = had ? 'again' : 'added';
  } else if (had) round.review = 'learned';
}

function openQuiz(opener){
  if (!quizPool().length){ showToast('Le curiosità non sono ancora pronte'); return; }
  if (quiz) return;
  quiz = { phase: 'intro', mode: 'daily', rounds: [], index: 0, guess: 0, opener: opener || document.activeElement };
  quizEl.hidden = false;
  quizEl.classList.add('opening');
  if (opener && opener.getBoundingClientRect){
    const r = opener.getBoundingClientRect();
    quizEl.style.setProperty('--ox', (r.left + r.width / 2) + 'px');
    quizEl.style.setProperty('--oy', (r.top + r.height / 2) + 'px');
  }
  quizInert.length = 0;
  document.querySelectorAll('.topbar, #feed, #progressTrack, #favs, #search, #passport').forEach(el => {
    quizInert.push([el, el.inert]);
    el.inert = true;
  });
  history.pushState({ quiz: true }, '');
  renderQuiz();
}
quizEl.addEventListener('animationend', (e) => { if (e.target === quizEl) quizEl.classList.remove('opening'); });

function closeQuiz(fromPopState){
  if (!quiz) return false;
  const opener = quiz.opener;
  quiz = null;
  quizEl.hidden = true;
  quizEl.classList.remove('opening', 'dim');
  qStage.replaceChildren();
  qDock.replaceChildren();
  quizInert.forEach(([el, was]) => { el.inert = was; });
  quizInert.length = 0;
  if (!fromPopState && history.state && history.state.quiz) popOwnState();
  if (passportOpen) renderPassport();
  if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  return true;
}

function startQuiz(mode){
  quiz.challenge = null;
  const today = dateKey(new Date());
  const rand = mode === 'daily' ? seededRandom(hashString('indovina-' + today)) : Math.random;
  let facts;
  if (mode === 'review'){
    // le più vecchie nel ripasso prima, in ordine sparso
    facts = reviewFacts().slice(-QUIZ_ROUNDS);
    for (let i = facts.length - 1; i > 0; i--){
      const j = Math.floor(Math.random() * (i + 1));
      [facts[i], facts[j]] = [facts[j], facts[i]];
    }
    if (!facts.length){ quiz.phase = 'intro'; renderQuiz(); return; }
  } else if (mode === 'order' || mode === 'orderDaily'){
    // la sfida di oggi si gioca una volta: rigiocando diventa una partita libera
    const daily = mode === 'orderDaily' && !orderDailyDone();
    const sets = pickOrderSets(daily ? seededRandom(hashString('ordine-' + today)) : Math.random);
    if (!sets.length){ showToast('Non ci sono abbastanza curiosità per giocare'); return; }
    quiz.mode = 'order';
    quiz.orderDaily = daily;
    quiz.date = today;
    quiz.rounds = sets.map(set => ({ facts: set, fact: set[0], pick: [], pairs: 0, points: 0 }));
    quiz.index = 0;
    quiz.phase = 'guess';
    renderQuiz();
    return;
  } else if (mode === 'where' || mode === 'whereDaily'){
    const daily = mode === 'whereDaily' && !whereDailyDone();
    const picked = pickWhereFacts(daily ? seededRandom(hashString('dove-' + today)) : Math.random);
    if (!picked.length){ showToast('Non ci sono abbastanza luoghi per giocare'); return; }
    loadMapLand();
    quiz.mode = 'where';
    quiz.whereDaily = daily;
    quiz.date = today;
    quiz.rounds = picked.map(fact => ({ fact, spot: null, guess: null, km: 0, points: 0 }));
    quiz.index = 0;
    quiz.wZoom = 0; quiz.wCx = 180; quiz.wCy = 80;
    quiz.phase = 'guess';
    renderQuiz();
    return;
  } else if (mode === 'tf' || mode === 'tfDaily'){
    const daily = mode === 'tfDaily' && !tfDailyDone();
    const picked = pickTfFacts(daily ? seededRandom(hashString('vero-' + today)) : Math.random);
    if (!picked.length){ showToast('Non ci sono abbastanza curiosità per giocare'); return; }
    quiz.mode = 'tf';
    quiz.tfDaily = daily;
    quiz.date = today;
    quiz.rounds = picked.map(tfRound);
    quiz.index = 0;
    quiz.phase = 'guess';
    renderQuiz();
    return;
  } else facts = pickQuizFacts(rand, mode === 'free' ? quizTopic : '');
  quiz.topic = mode === 'free' ? quizTopic : '';
  quiz.mode = mode;
  quiz.date = today;
  quiz.rounds = facts.map(fact => ({ fact, guess: null, err: null, points: 0, review: '' }));
  quiz.index = 0;
  quiz.phase = 'guess';
  quiz.guess = yearAtPos(50);
  renderQuiz();
}

function setQuizScene(fact){
  const old = qScene.lastElementChild;
  if (old && old.dataset.id === fact.id) return;
  qScene.insertAdjacentHTML('beforeend', sceneSvg(fact));
  qScene.lastElementChild.dataset.id = fact.id;
  if (old) old.remove();
}

function renderQuiz(){
  if (!quiz) return;
  const { phase } = quiz;
  const round = quiz.rounds[quiz.index];
  qProgress.innerHTML = quiz.rounds.length
    ? quiz.rounds.map((r, i) => `<i class="${i < quiz.index || (i === quiz.index && phase !== 'guess') ? 'done' : ''}"></i>`).join('')
    : '';
  qWhere.textContent = quiz.phase === 'intro' && !quiz.challenge ? 'Giochi'
    : quiz.challenge ? (quiz.phase === 'intro' ? 'Sfida di un amico' : CHALLENGE_GAMES[quiz.challenge.kind] + ' · sfida di un amico')
    : quiz.mode === 'order' ? 'Metti in ordine · ' + (quiz.orderDaily ? 'sfida di oggi' : 'partita libera')
    : quiz.mode === 'where' ? 'Dove è successo? · ' + (quiz.whereDaily ? 'sfida di oggi' : 'partita libera')
    : quiz.mode === 'tf' ? 'Vero o falso? · ' + (quiz.tfDaily ? 'sfida di oggi' : 'partita libera')
    : 'Indovina l\'anno · ' + (quiz.mode === 'daily' ? 'sfida di oggi' : quiz.mode === 'review' ? 'ripasso' : 'partita libera' + (quiz.topic ? ' · ' + topicLabel(quiz.topic) : ''));
  quizEl.classList.add('dim');
  const pool = quizPool();
  const sceneFact = round ? round.fact : (quiz.rounds[quiz.rounds.length - 1] || {}).fact ||
    pool[hashString(dateKey(new Date())) % pool.length];
  if (sceneFact){
    setQuizScene(sceneFact);
    quizEl.style.setProperty('--era-c', ERA_COLORS[sceneFact.era] || 'var(--gold)');
  }
  if (phase === 'intro') renderQuizIntro();
  else if (phase === 'guess') renderQuizGuess(round);
  else if (phase === 'reveal') renderQuizReveal(round);
  else renderQuizEnd();
}

// i disegnini delle tre schede dei giochi
const GAME_ART = {
  year: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" class="g-bg"/><path d="M10 38h44" class="g-line"/><path d="M14 34v8M24 35v6M34 35v6M44 35v6M50 34v8" class="g-tick"/><path d="M36 20h-8l4 8z" class="g-acc"/><path d="M32 28v10" class="g-line"/><text x="32" y="17" class="g-txt">?</text></svg>',
  order: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" class="g-bg"/><rect x="14" y="13" width="30" height="11" rx="3" class="g-card1"/><rect x="18" y="27" width="30" height="11" rx="3" class="g-card2"/><rect x="22" y="41" width="30" height="11" rx="3" class="g-acc"/><text x="19.5" y="21.5" class="g-num">1</text><text x="23.5" y="35.5" class="g-num">2</text><text x="27.5" y="49.5" class="g-num g-num-d">3</text></svg>',
  tf: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" class="g-bg"/><rect x="11" y="20" width="19" height="24" rx="4" class="g-card1"/><rect x="34" y="20" width="19" height="24" rx="4" class="g-acc"/><path d="M16 32l3.5 3.5L25 28" class="g-line"/><path d="M39.5 27.5l8 9M47.5 27.5l-8 9" class="g-line"/></svg>',
  where: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30" class="g-bg"/><path d="M12 30c6-8 14-9 18-5s10 2 14-3 8 0 9 6c-4 5-10 4-14 9s-12 8-18 3-12-3-9-10z" class="g-land"/><path d="M38 14c-5 0-8 3.6-8 8 0 6 8 13 8 13s8-7 8-13c0-4.4-3-8-8-8z" class="g-acc"/><circle cx="38" cy="22" r="3" class="g-dot"/></svg>',
};
function gameStatus(done, score, marks, rounds, perRound){
  return done
    ? `Sfida di oggi completata: <b>${score.toLocaleString(LOCALE)}</b> punti su ${(rounds * (perRound || 1000)).toLocaleString(LOCALE)} <span class="g-marks">${marks.map(quizMark).join('')}</span>`
    : 'La sfida di oggi ti aspetta';
}
function renderQuizIntro(){
  if (quiz.challenge) return renderChallengeIntro();
  const today = dateKey(new Date());
  const done = !!(quizStats.daily && quizStats.daily.date === today);
  const orderDone = orderDailyDone(), whereDone = whereDailyDone(), tfDone = tfDailyDone();
  const streak = quizStats.streak > 1 && quizStats.lastDaily >= dayBefore(today) ? ` · sfide di fila: ${quizStats.streak}` : '';
  const record = n => n ? `<p class="g-record">Record: ${n.toLocaleString(LOCALE)} punti</p>` : '';
  const buttons = (doneToday, dailyQ, freeQ, freeText) => doneToday
    ? `<button type="button" class="tool-btn g-play" data-q="${freeQ}">${freeText || 'Gioca una partita libera'}</button>`
    : `<button type="button" class="tool-btn g-play g-main" data-q="${dailyQ}">Gioca la sfida di oggi</button><button type="button" class="q-link" data-q="${freeQ}">${freeText ? freeText.replace(/^Gioca una/, 'o una') : 'o una partita libera'}</button>`;
  const review = reviewLabel();
  qStage.innerHTML = `<div class="j-step g-step">
    <p class="j-kicker">Giochi</p>
    <h2 class="j-title g-h">Quattro giochi, una sfida nuova ogni giorno</h2>
    <p class="g-lead">La sfida di oggi è uguale per tutti e si gioca una volta; dopo si gioca liberi quanto si vuole.</p>
    <ul class="g-list">
      <li class="g-card${done ? ' g-done' : ''}" data-game="year" style="--g-c:var(--gold-2)">
        <span class="g-art">${GAME_ART.year}</span>
        <div class="g-body">
          <h3 class="g-name">Indovina l'anno</h3>
          <p class="g-desc">Cinque curiosità con la data coperta: trascina il segnalino sulla linea del tempo.</p>
          <p class="g-status">${gameStatus(done, done && quizStats.daily.score, done ? quizStats.daily.marks : [], QUIZ_ROUNDS)}${streak}</p>
          ${record(quizStats.best)}
          <div class="g-row">${buttons(done, 'daily', 'free', freeLabel(true))}</div>
          ${quizTopicSelect()}
          ${review ? `<button type="button" class="q-link q-review-link" data-q="review">${review}</button>` : ''}
        </div>
      </li>
      <li class="g-card${orderDone ? ' g-done' : ''}" data-game="order" style="--g-c:${ERA_COLORS.medioevo}">
        <span class="g-art">${GAME_ART.order}</span>
        <div class="g-body">
          <h3 class="g-name">Metti in ordine</h3>
          <p class="g-desc">Quattro curiosità alla volta da mettere in fila, dalla più antica alla più recente.</p>
          <p class="g-status">${gameStatus(orderDone, orderDone && quizStats.orderDaily.score, orderDone ? quizStats.orderDaily.marks : [], ORDER_ROUNDS)}</p>
          ${record(quizStats.orderBest)}
          <div class="g-row">${buttons(orderDone, 'orderDaily', 'order')}</div>
        </div>
      </li>
      <li class="g-card${whereDone ? ' g-done' : ''}" data-game="where" style="--g-c:${ERA_COLORS.moderna}">
        <span class="g-art">${GAME_ART.where}</span>
        <div class="g-body">
          <h3 class="g-name">Dove è successo?</h3>
          <p class="g-desc">Il luogo è coperto: toccalo sulla mappa. Più ti avvicini, più punti.</p>
          <p class="g-status">${gameStatus(whereDone, whereDone && quizStats.whereDaily.score, whereDone ? quizStats.whereDaily.marks : [], WHERE_ROUNDS)}</p>
          ${record(quizStats.whereBest)}
          <div class="g-row">${buttons(whereDone, 'whereDaily', 'where')}</div>
        </div>
      </li>
      <li class="g-card${tfDone ? ' g-done' : ''}" data-game="tf" style="--g-c:${ERA_COLORS.contemporanea}">
        <span class="g-art">${GAME_ART.tf}</span>
        <div class="g-body">
          <h3 class="g-name">Vero o falso?</h3>
          <p class="g-desc">Dieci affermazioni su secolo, luogo e «prima o dopo»: quali sono vere?</p>
          <p class="g-status">${gameStatus(tfDone, tfDone && quizStats.tfDaily.score, tfDone ? quizStats.tfDaily.marks : [], TF_ROUNDS, TF_POINTS)}</p>
          ${record(quizStats.tfBest)}
          <div class="g-row">${buttons(tfDone, 'tfDaily', 'tf')}</div>
        </div>
      </li>
    </ul>
    ${gameStatsHtml()}
    ${boardHtmlShell()}
  </div>`;
  qDock.replaceChildren();
  qStage.scrollTop = 0;
  qStage.querySelector('.g-play').focus({ preventScroll: true });
  refreshBoard();
}

function renderQuizGuess(round){
  if (quiz.mode === 'order') return renderOrderGuess(round);
  if (quiz.mode === 'where') return renderWhereGuess(round);
  if (quiz.mode === 'tf') return renderTfGuess(round);
  const fact = round.fact;
  const span = yearSpan(fact.year);
  const wide = span[1] > span[0];
  const themes = (fact.themes || []).map(t => THEME_SHORT[t] || t).join(' · ');
  qStage.innerHTML = `<div class="j-step">
    <p class="j-kicker">${quiz.mode === 'review' ? 'Ripasso' : 'Curiosità'} ${quiz.index + 1} di ${quiz.rounds.length} · ${escapeHtml(ERA_LABELS[fact.era])}${themes ? ' · ' + escapeHtml(themes) : ''}</p>
    <h2 class="j-title">${escapeHtml(fact.title)}</h2>
    <p class="q-text q-text-guess">${maskedQuizText(fact.text)}</p>
    <p class="q-ask">${wide ? 'Quando? Qui la data è un periodo: va bene qualsiasi anno al suo interno.' : 'In che anno?'}</p>
    <p class="j-year q-guess-year" id="qGuessYear" aria-hidden="true"></p>
  </div>`;
  qDock.innerHTML = `
    <div class="q-dial">
      ${quizTimelineHtml()}
      <div class="j-tl-marker q-mark-guess" id="qMarker"><b></b></div>
      <input type="range" class="q-range" id="qRange" min="0" max="1000" step="1" aria-label="Anno scelto sulla linea del tempo">
    </div>
    <div class="q-row">
      <button type="button" class="j-prev q-step" id="qMinus"><span aria-hidden="true">−</span></button>
      <button type="button" class="j-next q-main" id="qConfirm">Conferma</button>
      <button type="button" class="j-prev q-step" id="qPlus"><span aria-hidden="true">+</span></button>
    </div>`;
  const range = document.getElementById('qRange');
  range.value = String(Math.round(timelinePos(quiz.guess) * 10));
  range.addEventListener('input', () => { quiz.guess = yearAtPos(Number(range.value) / 10); updateGuess(false); });
  document.getElementById('qMinus').addEventListener('click', () => { quiz.guess = addYears(quiz.guess, -quizStep(quiz.guess)); updateGuess(true); });
  document.getElementById('qPlus').addEventListener('click', () => { quiz.guess = addYears(quiz.guess, quizStep(quiz.guess)); updateGuess(true); });
  updateGuess(false);
  range.focus({ preventScroll: true });
}
function updateGuess(syncRange){
  const y = quiz.guess;
  const label = formatYearNum(y);
  const yearEl = document.getElementById('qGuessYear');
  yearEl.textContent = label;
  yearEl.classList.toggle('long', label.length > 5);
  const marker = document.getElementById('qMarker');
  marker.style.setProperty('--pos', timelinePos(y).toFixed(2) + '%');
  marker.querySelector('b').textContent = label;
  const range = document.getElementById('qRange');
  if (syncRange) range.value = String(Math.round(timelinePos(y) * 10));
  range.setAttribute('aria-valuetext', y < 0 ? `${-y} avanti Cristo` : `anno ${y}`);
  document.getElementById('qConfirm').textContent = `Conferma ${label}`;
  const step = quizStep(y);
  document.getElementById('qMinus').setAttribute('aria-label', step === 1 ? 'Un anno prima' : `${step} anni prima`);
  document.getElementById('qPlus').setAttribute('aria-label', step === 1 ? 'Un anno dopo' : `${step} anni dopo`);
}

function confirmGuess(){
  const round = quiz.rounds[quiz.index];
  round.guess = quiz.guess;
  round.err = quizError(round.fact, round.guess);
  round.points = quizPoints(round.fact, round.err);
  if (round.err === 0 && quiz.mode !== 'review') quizStats.exact++;
  updateReview(round);
  persistQuizStats();
  markRead(round.fact.id);
  quiz.phase = 'reveal';
  renderQuiz();
}

const REVIEW_NOTES = {
  added: 'Finisce tra gli errori da ripassare.',
  again: 'Resta tra gli errori da ripassare.',
  learned: 'Imparata: esce dal ripasso.'
};
localizeTable(REVIEW_NOTES);
function renderQuizReveal(round){
  if (quiz.mode === 'order') return renderOrderReveal(round);
  if (quiz.mode === 'where') return renderWhereReveal(round);
  if (quiz.mode === 'tf') return renderTfReveal(round);
  const fact = round.fact;
  const last = quiz.index === quiz.rounds.length - 1;
  qStage.innerHTML = `<div class="j-step">
    <p class="j-kicker">${quizVerdict(round.err, round.points)} · +${round.points.toLocaleString(LOCALE)} punti</p>
    <p class="j-year${String(fact.year).length > 5 ? ' long' : ''}">${escapeHtml(fact.year)}</p>
    <p class="q-diff">${differenceText(round.guess, fact, round.err)}</p>
    ${round.review ? `<p class="q-review q-review-${round.review}">${REVIEW_NOTES[round.review]}</p>` : ''}
    <h2 class="j-title">${escapeHtml(fact.title)}</h2>
    <p class="q-text">${escapeHtml(fact.text)}</p>
  </div>`;
  const truthPos = timelinePos(factYear(fact));
  const guessPos = timelinePos(round.guess);
  qDock.innerHTML = `
    <div class="q-dial q-reveal" aria-hidden="true">
      ${quizTimelineHtml()}
      <div class="q-gap" style="left:${Math.min(truthPos, guessPos).toFixed(2)}%;width:${Math.abs(truthPos - guessPos).toFixed(2)}%"></div>
      <div class="j-tl-marker q-mark-guess" style="--pos:${guessPos.toFixed(2)}%"><b>tu</b></div>
      <div class="j-tl-marker q-mark-truth" style="--pos:${truthPos.toFixed(2)}%"><b>${escapeHtml(formatYearNum(factYear(fact)))}</b></div>
    </div>
    <div class="q-row">
      <button type="button" class="j-prev q-travel" data-q="travel" aria-label="Viaggia in questa curiosità">${travelIcon}</button>
      <button type="button" class="j-next q-main" data-q="next">${last ? 'Vedi il risultato' : 'Avanti'}${nextIcon}</button>
    </div>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}

// ---------- «Metti in ordine» ----------
// Quattro curiosità con date ben distinte (almeno ORDER_GAP anni tra un intervallo e l'altro,
// così l'ordine giusto è uno solo); si toccano dalla più antica alla più recente.
function orderDailyDone(){
  return !!(quizStats.orderDaily && quizStats.orderDaily.date === dateKey(new Date()));
}
function pickOrderSets(rand){
  // in ordine di id, così la sfida di oggi è la stessa su ogni telefono
  const pool = quizPool().sort((a, b) => (a.id < b.id ? -1 : 1));
  const used = new Set();
  const sets = [];
  const apart = (a, b) => a[1] + ORDER_GAP <= b[0] || b[1] + ORDER_GAP <= a[0];
  for (let r = 0; r < ORDER_ROUNDS; r++){
    let set = null;
    for (let attempt = 0; attempt < 50 && !set; attempt++){
      const picked = [];
      for (let tries = 0; tries < 80 && picked.length < ORDER_CARDS; tries++){
        const f = pool[Math.floor(rand() * pool.length)];
        if (used.has(f.id) || picked.includes(f)) continue;
        const s = yearSpan(f.year);
        if (picked.every(p => apart(yearSpan(p.year), s))) picked.push(f);
      }
      if (picked.length === ORDER_CARDS) set = picked;
    }
    if (!set) break;
    set.forEach(f => used.add(f.id));
    sets.push(set);
  }
  return sets;
}
// coppie nell'ordine giusto, su 6
function orderPairs(ids){
  const years = ids.map(id => factYear(findFact(id)));
  let ok = 0;
  for (let i = 0; i < years.length; i++) for (let j = i + 1; j < years.length; j++) if (years[i] < years[j]) ok++;
  return ok;
}
const ORDER_PAIRS = ORDER_CARDS * (ORDER_CARDS - 1) / 2;

function renderOrderGuess(round){
  qStage.innerHTML = `<div class="j-step o-step">
    <p class="j-kicker">Manche ${quiz.index + 1} di ${quiz.rounds.length}</p>
    <h2 class="j-title">Dalla più antica alla più recente</h2>
    <p class="q-ask">Tocca prima la più antica. Ritocca una curiosità per toglierla.</p>
    <ul class="o-cards">${round.facts.map(f => `<li><button type="button" class="o-card" data-o="${escapeHtml(f.id)}" aria-pressed="false">
      <span class="o-num" aria-hidden="true"></span>
      <span class="o-body"><span class="o-title"><span class="sr-only o-pos"></span>${escapeHtml(f.title)}</span><span class="o-text">${maskedQuizText(f.text)}</span></span>
    </button></li>`).join('')}</ul>
  </div>`;
  qDock.innerHTML = `<div class="q-row">
      <button type="button" class="j-prev o-reset" data-q="reset" aria-label="Ricomincia l'ordine">↺</button>
      <button type="button" class="j-next q-main" data-q="check" id="oCheck">Controlla</button>
    </div>`;
  updateOrderPicks();
  qStage.querySelector('.o-card').focus({ preventScroll: true });
}
function updateOrderPicks(){
  const round = quiz.rounds[quiz.index];
  qStage.querySelectorAll('.o-card').forEach(btn => {
    const n = round.pick.indexOf(btn.dataset.o) + 1;
    btn.classList.toggle('on', n > 0);
    btn.setAttribute('aria-pressed', String(n > 0));
    btn.querySelector('.o-num').textContent = n ? String(n) : '';
    btn.querySelector('.o-pos').textContent = n ? `Posizione ${n}: ` : '';
  });
  const missing = round.facts.length - round.pick.length;
  const check = document.getElementById('oCheck');
  check.disabled = missing > 0;
  check.textContent = missing ? (missing === 1 ? 'Ne manca una' : `Ne mancano ${missing}`) : 'Controlla';
}
qStage.addEventListener('change', (e) => {
  if (e.target.id !== 'qTopic') return;
  quizTopic = e.target.value;
  const free = qStage.querySelector('.g-card [data-q="free"]') || qDock.querySelector('[data-q="free"]');
  if (free) free.textContent = free.classList.contains('q-link') && free.closest('.g-row') ? freeLabel(true).replace(/^Gioca una/, 'o una') : freeLabel(free.classList.contains('q-main') || free.classList.contains('g-play'));
});
qStage.addEventListener('click', (e) => {
  const invite = quiz && e.target.closest('.o-invite [data-q], .g-card [data-q]');
  if (invite){ startQuiz(invite.dataset.q); return; }
  const card = e.target.closest('.o-card');
  if (!card || !quiz || quiz.mode !== 'order' || quiz.phase !== 'guess') return;
  const round = quiz.rounds[quiz.index];
  const id = card.dataset.o;
  round.pick = round.pick.includes(id) ? round.pick.filter(x => x !== id) : [...round.pick, id];
  updateOrderPicks();
  if (round.pick.length === round.facts.length) document.getElementById('oCheck').focus({ preventScroll: true });
});
function checkOrder(){
  const round = quiz.rounds[quiz.index];
  if (round.pick.length !== round.facts.length) return;
  round.pairs = orderPairs(round.pick);
  round.points = Math.round(1000 * round.pairs / ORDER_PAIRS);
  round.pick.forEach(markRead);
  quiz.phase = 'reveal';
  renderQuiz();
}
function renderOrderReveal(round){
  const right = round.facts.slice().sort((a, b) => factYear(a) - factYear(b));
  const last = quiz.index === quiz.rounds.length - 1;
  const verdict = round.pairs === ORDER_PAIRS ? 'Ordine perfetto!' : round.pairs >= ORDER_PAIRS - 1 ? 'Quasi perfetto' : round.pairs >= ORDER_PAIRS / 2 ? 'Non male' : 'Tutto da rifare';
  qStage.innerHTML = `<div class="j-step o-step">
    <p class="j-kicker">${verdict} · +${round.points.toLocaleString(LOCALE)} punti</p>
    <h2 class="j-title">${EN ? `${round.pairs} ${round.pairs === 1 ? 'pair' : 'pairs'} out of ${ORDER_PAIRS} in the right order` : `${round.pairs} ${round.pairs === 1 ? 'coppia' : 'coppie'} su ${ORDER_PAIRS} nell'ordine giusto`}</h2>
    <ol class="o-result">${right.map((f, i) => {
      const yours = round.pick.indexOf(f.id) + 1;
      const ok = yours === i + 1;
      return `<li class="${ok ? 'ok' : 'ko'}">
        <span class="o-year">${escapeHtml(String(f.year))}</span>
        <span class="o-body"><span class="o-title">${escapeHtml(f.title)}</span>
        <small>${ok ? '✓ al posto giusto' : `l'avevi messa ${yours}ª`}</small></span>
      </li>`;
    }).join('')}</ol>
  </div>`;
  qDock.innerHTML = `<div class="q-row">
      <button type="button" class="j-next q-main" data-q="next">${last ? 'Vedi il risultato' : 'Avanti'}${nextIcon}</button>
    </div>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}
function renderOrderEnd(){
  const total = quiz.total;
  qStage.innerHTML = `<div class="j-step">
    <p class="j-kicker">${quiz.orderDaily ? 'Metti in ordine · sfida di oggi' : quiz.challenge ? 'Metti in ordine · sfida di un amico' : 'Metti in ordine'}${quiz.record ? ' · nuovo record!' : ''}</p>
    <p class="j-year q-total">${total.toLocaleString(LOCALE)}</p>
    <p class="q-of">punti su ${(quiz.rounds.length * 1000).toLocaleString(LOCALE)} · ${scoreVerdict(total)}</p>
    ${challengeResultHtml()}
    <ol class="q-recap">${quiz.rounds.map((r, i) => `<li>
      <span class="q-recap-mark" aria-hidden="true">${quizMark(r.points)}</span>
      <span class="q-recap-title">Manche ${i + 1}<small>${r.pairs} coppie su ${ORDER_PAIRS} · ${r.facts.slice().sort((a, b) => factYear(a) - factYear(b)).map(f => escapeHtml(String(f.year))).join(' → ')}</small></span>
      <span class="q-recap-pts">${r.points.toLocaleString(LOCALE)}</span>
    </li>`).join('')}</ol>
  </div>`;
  qDock.innerHTML = `<div class="q-row">
      <button type="button" class="j-prev q-share" data-q="share" aria-label="Condividi il risultato">${shareIcon}</button>
      <button type="button" class="j-next q-main" data-q="order">${quiz.orderDaily ? 'Gioca una partita libera' : 'Gioca ancora'}</button>
    </div>
    <button type="button" class="q-link" data-q="free">oppure gioca a Indovina l'anno</button>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}

// ---------- sfida un amico ----------
// Il link condiviso alla fine di una partita porta le stesse curiosità (per numero di id) e il
// punteggio da battere: ?sfida=a12.55.301.4.9&p=3400. La lettera dice il gioco: a = Indovina
// l'anno, o = Metti in ordine (cinque gruppi da quattro), d = Dove è successo?.
const CHALLENGE_GAMES = { a: "Indovina l'anno", o: 'Metti in ordine', d: 'Dove è successo?', v: 'Vero o falso?' };
localizeTable(CHALLENGE_GAMES);
function challengeCode(){
  if (!quiz || !quiz.rounds.length) return '';
  const num = f => (/^f-(\d+)$/.exec(f.id) || [])[1];
  const kind = quiz.mode === 'order' ? 'o' : quiz.mode === 'where' ? 'd' : quiz.mode === 'tf' ? 'v' : quiz.mode === 'review' ? '' : 'a';
  if (!kind) return '';
  const facts = kind === 'o' ? quiz.rounds.flatMap(r => r.facts) : quiz.rounds.map(r => r.fact);
  const nums = facts.map(num);
  return nums.every(Boolean) ? kind + nums.join('.') : '';
}
function challengeUrl(){
  const code = challengeCode();
  return code ? `${location.origin}${location.pathname}?sfida=${code}&p=${quiz.total}` : '';
}
function parseChallenge(code, score){
  const m = /^([aodv])(\d{1,5}(?:\.\d{1,5}){0,39})$/.exec(code || '');
  if (!m) return null;
  const kind = m[1];
  const ids = m[2].split('.').map(n => 'f-' + n);
  const ok = new Set((kind === 'd' ? wherePool() : kind === 'v' ? tfPool() : quizPool()).map(f => f.id));
  if (!ids.every(id => ok.has(id)) || new Set(ids).size !== ids.length) return null;
  const facts = ids.map(findFact);
  let rounds;
  if (kind === 'o'){
    if (facts.length % ORDER_CARDS || facts.length > ORDER_ROUNDS * ORDER_CARDS) return null;
    rounds = [];
    for (let i = 0; i < facts.length; i += ORDER_CARDS) rounds.push(facts.slice(i, i + ORDER_CARDS));
  } else {
    if (facts.length > (kind === 'd' ? WHERE_ROUNDS : kind === 'v' ? TF_ROUNDS : QUIZ_ROUNDS)) return null;
    if (kind === 'v' && !facts.every(tfClaim)) return null;
    rounds = facts;
  }
  const n = Number(score);
  const max = rounds.length * (kind === 'v' ? TF_POINTS : 1000);
  return { kind, rounds, score: Number.isFinite(n) && n >= 0 ? Math.min(max, Math.round(n)) : null };
}
function renderChallengeIntro(){
  const c = quiz.challenge;
  const game = CHALLENGE_GAMES[c.kind];
  const how = c.kind === 'a' ? 'trascina il segnalino sulla linea del tempo fino all\'anno giusto'
    : c.kind === 'o' ? 'metti in fila quattro curiosità alla volta, dalla più antica alla più recente'
    : c.kind === 'v' ? 'di\' se ogni affermazione è vera o falsa'
    : 'tocca sulla mappa il punto dove è successo';
  qStage.innerHTML = `<div class="j-step">
    <p class="j-kicker">Sfida di un amico · ${escapeHtml(game)}</p>
    <h2 class="j-title">${c.score !== null ? `Da battere: ${c.score.toLocaleString(LOCALE)} punti` : 'Una sfida per te'}</h2>
    <p class="q-lead">${EN ? `You'll play with the same ${c.rounds.length === 1 ? 'curiosity' : c.rounds.length + (c.kind === 'o' ? ' rounds' : ' curiosities')} as the person who sent you the link: ${tr(how)}. At the end you'll see who won.`
      : `Ti tocca giocare con le stesse ${c.rounds.length === 1 ? 'curiosità' : c.rounds.length + (c.kind === 'o' ? ' manche' : ' curiosità')} della partita di chi ti ha mandato il link: ${how}. Alla fine vedi chi ha vinto.`}</p>
  </div>`;
  qDock.innerHTML = `<div class="q-row"><button type="button" class="j-next q-main" data-q="challenge">Accetta la sfida</button></div>
    <button type="button" class="q-link" data-q="daily">oppure gioca la sfida di oggi</button>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}
function startChallenge(){
  const c = quiz.challenge;
  if (!c) return;
  quiz.date = dateKey(new Date());
  quiz.index = 0;
  quiz.topic = '';
  if (c.kind === 'o'){
    quiz.mode = 'order'; quiz.orderDaily = false;
    quiz.rounds = c.rounds.map(set => ({ facts: set, fact: set[0], pick: [], pairs: 0, points: 0 }));
  } else if (c.kind === 'v'){
    quiz.mode = 'tf'; quiz.tfDaily = false;
    quiz.rounds = c.rounds.map(tfRound);
  } else if (c.kind === 'd'){
    loadMapLand();
    quiz.mode = 'where'; quiz.whereDaily = false;
    quiz.wZoom = 0; quiz.wCx = 180; quiz.wCy = 80;
    quiz.rounds = c.rounds.map(fact => ({ fact, spot: null, guess: null, km: 0, points: 0 }));
  } else {
    quiz.mode = 'free';
    quiz.rounds = c.rounds.map(fact => ({ fact, guess: null, err: null, points: 0, review: '' }));
    quiz.guess = yearAtPos(50);
  }
  quiz.phase = 'guess';
  renderQuiz();
}
// alla fine: il confronto con l'amico
function challengeResultHtml(){
  const c = quiz.challenge;
  if (!c || c.score === null) return '';
  const d = quiz.total - c.score;
  const text = d > 0 ? `Hai vinto tu, di ${d.toLocaleString(LOCALE)} punti!` : d < 0 ? `Ha vinto il tuo amico, di ${(-d).toLocaleString(LOCALE)} punti.` : 'Pareggio perfetto!';
  return `<p class="q-vs${d > 0 ? ' win' : ''}">Tu ${quiz.total.toLocaleString(LOCALE)} · l'amico ${c.score.toLocaleString(LOCALE)} — ${text}</p>`;
}

// ---------- «Dove è successo?» ----------
// Una curiosità con il luogo coperto: si tocca il punto sulla mappa. Il primo tocco sul mondo
// avvicina la zona; i punti dipendono dalla distanza vera, sulla sfera, tra il tocco e il luogo.
const WHERE_ROUNDS = 5;
const WHERE_ZOOMS = [360, 90, 24];   // larghezza della vista in gradi: mondo, regione, zona
const WHERE_RATIO = 0.625;           // altezza / larghezza del riquadro della mappa
const WHERE_EXACT_KM = 25;           // entro questa distanza è un centro pieno
const WHERE_SCALE_KM = 1200;         // a questa distanza (oltre il centro) i punti scendono a un terzo circa
// parole dei nomi di luogo troppo comuni per coprirle nel testo
const WHERE_COMMON = new Set(['mare', 'monte', 'lago', 'isola', 'golfo', 'fiume', 'capo', 'porto', 'valle', 'baia', 'stretto',
  'santo', 'santa', 'saint', 'città', 'nuova', 'north', 'south', 'house', 'mill', 'creek', 'polo', 'pack', 'circolo',
  // e i nomi dei luoghi in inglese
  'island', 'islands', 'mount', 'lake', 'river', 'valley', 'cape', 'port', 'city', 'channel', 'pole', 'circle', 'great',
  'gulf', 'strait', 'coast', 'kings', 'wall', 'north', 'west', 'east', 'ocean', 'atlantic', 'arctic', 'antarctic', 'sea']);

function whereDailyDone(){
  return !!(quizStats.whereDaily && quizStats.whereDaily.date === dateKey(new Date()));
}
// le curiosità con un luogo che sta dentro la cartina
function wherePool(){
  return (ALL_SEEDS.length ? ALL_SEEDS : FACTS).filter(f => f.place && ERA_LABELS[f.era] &&
    f.place.lat < 74 && f.place.lat > -58 && Number.isFinite(f.place.lon));
}
function pickWhereFacts(rand){
  const pool = wherePool().sort((a, b) => (a.id < b.id ? -1 : 1));
  const eras = Object.keys(ERA_LABELS);
  for (let i = eras.length - 1; i > 0; i--){
    const j = Math.floor(rand() * (i + 1));
    [eras[i], eras[j]] = [eras[j], eras[i]];
  }
  const places = new Set();
  const picked = [];
  for (let i = 0; i < WHERE_ROUNDS; i++){
    // un luogo diverso a ogni manche, una per epoca quando si può
    let list = pool.filter(f => f.era === eras[i % eras.length] && !places.has(f.place.name));
    if (!list.length) list = pool.filter(f => !places.has(f.place.name));
    if (!list.length) break;
    const f = list[Math.floor(rand() * list.length)];
    places.add(f.place.name);
    picked.push(f);
  }
  return picked;
}
// il testo con il nome del luogo coperto («Venezia», ma anche «veneziani»)
function placeMaskRe(place){
  const words = place.name.split(/[\s,()'’.\-]+/).filter(w => w.length >= 4 && !WHERE_COMMON.has(w.toLowerCase()));
  if (!words.length) return null;
  const parts = words.map(w => {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return /[aeiou]$/i.test(w) && w.length >= 4 ? esc.slice(0, -1) + '\\p{L}{0,4}' : esc + '\\p{L}{0,3}';
  });
  return new RegExp(`(?<!\\p{L})(?:${parts.join('|')})(?!\\p{L})`, 'giu');
}
function maskedPlaceText(text, place){
  const re = placeMaskRe(place);
  if (!re) return escapeHtml(text);
  let html = '', at = 0, m;
  while ((m = re.exec(text))){
    html += escapeHtml(text.slice(at, m.index)) +
      `<span class="q-mask"><span aria-hidden="true">••••</span><span class="sr-only">luogo nascosto</span></span>`;
    at = m.index + m[0].length;
  }
  return html + escapeHtml(text.slice(at));
}
// distanza sulla sfera terrestre, in chilometri
function geoKm(a, b){
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function wherePoints(km){
  return km <= WHERE_EXACT_KM ? 1000 : Math.round(1000 * Math.exp(-(km - WHERE_EXACT_KM) / WHERE_SCALE_KM));
}
function kmText(km){
  return km < 1 ? 'meno di un chilometro' : Math.round(km).toLocaleString(LOCALE) + ' km';
}
function geoLabel(p){
  const lat = Math.round(Math.abs(p.lat)), lon = Math.round(Math.abs(p.lon));
  return `${lat}° ${p.lat >= 0 ? 'nord' : 'sud'}, ${lon}° ${p.lon >= 0 ? 'est' : 'ovest'}`;
}
// la vista della mappa per un livello di ingrandimento, centrata su (x, y) e tenuta dentro la cartina
function whereBox(level, cx, cy){
  if (!level) return [0, 15, 360, 133];
  const w = WHERE_ZOOMS[level], h = w * WHERE_RATIO;
  return [Math.max(0, Math.min(360 - w, cx - w / 2)), Math.max(15, Math.min(148 - h, cy - h / 2)), w, h];
}
function whereMapSvg(box, inner){
  return `<svg class="w-svg" viewBox="${box.map(n => +n.toFixed(3)).join(' ')}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <path class="land" d="${mapLandD || ''}"/>${inner}</svg>`;
}
function wherePinSvg(x, y, w, cls){
  const u = w / 360;  // le dimensioni restano uguali sullo schermo a ogni ingrandimento
  return `<g class="${cls}"><circle cx="${x}" cy="${y}" r="${(9 * u).toFixed(3)}" class="w-ring" style="stroke-width:${(2 * u).toFixed(3)}"/>` +
    `<circle cx="${x}" cy="${y}" r="${(3.5 * u).toFixed(3)}" class="w-dot"/></g>`;
}

function renderWhereGuess(round){
  const fact = round.fact;
  const themes = (fact.themes || []).map(t => THEME_SHORT[t] || t).join(' · ');
  qStage.innerHTML = `<div class="j-step w-step">
    <p class="j-kicker">Curiosità ${quiz.index + 1} di ${quiz.rounds.length} · ${escapeHtml(String(fact.year))}${themes ? ' · ' + escapeHtml(themes) : ''}</p>
    <h2 class="j-title">${maskedPlaceText(fact.title, fact.place)}</h2>
    <p class="q-text q-text-guess w-text">${maskedPlaceText(fact.text, fact.place)}</p>
  </div>`;
  qDock.innerHTML = `
    <p class="q-ask w-ask" id="wAsk">Dove è successo? Tocca il punto sulla mappa.</p>
    <div class="w-map" id="wMap" tabindex="0" role="group" aria-roledescription="mappa" aria-describedby="wAsk wHelp"
      aria-label="Mappa per scegliere il luogo"></div>
    <p class="sr-only" id="wHelp">Con le frecce sposti il punto, con più e meno ingrandisci, con Invio confermi.</p>
    <p class="sr-only" id="wSpot" aria-live="polite"></p>
    <div class="q-row">
      <button type="button" class="j-prev w-zoom" data-q="wout" aria-label="Allontana la mappa"><span aria-hidden="true">−</span></button>
      <button type="button" class="j-next q-main" data-q="wcheck" id="wCheck">Conferma</button>
      <button type="button" class="j-prev w-zoom" data-q="win" aria-label="Avvicina la mappa"><span aria-hidden="true">+</span></button>
    </div>`;
  if (!mapLandD) loadMapLand().then(d => { if (d && quiz && quiz.phase === 'guess') updateWhereMap(); });
  updateWhereMap();
  document.getElementById('wMap').focus({ preventScroll: true });
}
function updateWhereMap(){
  const round = quiz.rounds[quiz.index];
  const g = round.spot;   // { x, y } in gradi della cartina, oppure null
  const box = whereBox(quiz.wZoom, quiz.wCx, quiz.wCy);
  document.getElementById('wMap').innerHTML = whereMapSvg(box, g ? wherePinSvg(g.x, g.y, box[2], 'w-pin w-guess') : '');
  const check = document.getElementById('wCheck');
  check.disabled = !g;
  check.textContent = g ? 'Conferma il punto' : 'Tocca la mappa';
  qDock.querySelector('[data-q="wout"]').disabled = quiz.wZoom === 0;
  qDock.querySelector('[data-q="win"]').disabled = quiz.wZoom === WHERE_ZOOMS.length - 1;
}
function setWhereSpot(x, y, zoomIn){
  const round = quiz.rounds[quiz.index];
  round.spot = { x: Math.max(0, Math.min(360, x)), y: Math.max(16, Math.min(147, y)) };
  // dal mondo intero il primo tocco avvicina la zona, così il punto si sistema meglio
  if (zoomIn && quiz.wZoom === 0){ quiz.wZoom = 1; quiz.wCx = round.spot.x; quiz.wCy = round.spot.y; }
  else {
    // il punto resta sempre dentro la vista
    const [bx, by, bw, bh] = whereBox(quiz.wZoom, quiz.wCx, quiz.wCy);
    if (!inBox([bx, by, bw, bh], round.spot.x, round.spot.y)){ quiz.wCx = round.spot.x; quiz.wCy = round.spot.y; }
  }
  updateWhereMap();
  document.getElementById('wSpot').textContent = 'Punto scelto: ' + geoLabel({ lat: 90 - round.spot.y, lon: round.spot.x - 180 });
}
function zoomWhere(d){
  const round = quiz.rounds[quiz.index];
  const level = Math.max(0, Math.min(WHERE_ZOOMS.length - 1, quiz.wZoom + d));
  if (level === quiz.wZoom) return;
  if (d > 0 && round.spot){ quiz.wCx = round.spot.x; quiz.wCy = round.spot.y; }
  else if (d > 0 && !quiz.wZoom){ quiz.wCx = 180; quiz.wCy = 50; }
  quiz.wZoom = level;
  updateWhereMap();
}
function whereTap(e){
  const svg = e.currentTarget.querySelector('svg');
  if (!svg || !quiz || quiz.phase !== 'guess') return;
  const ctm = svg.getScreenCTM();
  if (!ctm) return;
  const pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const p = pt.matrixTransform(ctm.inverse());
  setWhereSpot(p.x, p.y, true);
}
function whereKey(e){
  if (!quiz || quiz.phase !== 'guess') return;
  const round = quiz.rounds[quiz.index];
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (move){
    e.preventDefault();
    const box = whereBox(quiz.wZoom, quiz.wCx, quiz.wCy);
    const step = box[2] / (e.shiftKey ? 6 : 30);
    const s = round.spot || { x: box[0] + box[2] / 2, y: box[1] + box[3] / 2 };
    setWhereSpot(s.x + move[0] * (round.spot ? step : 0), s.y + move[1] * (round.spot ? step : 0), false);
  } else if (e.key === '+' || e.key === '='){ e.preventDefault(); zoomWhere(1); }
  else if (e.key === '-'){ e.preventDefault(); zoomWhere(-1); }
  else if (e.key === 'Enter' && round.spot){ e.preventDefault(); checkWhere(); }
}
qDock.addEventListener('click', (e) => { const m = e.target.closest('#wMap'); if (m) whereTap({ currentTarget: m, clientX: e.clientX, clientY: e.clientY }); });
qDock.addEventListener('keydown', (e) => { if (e.target.id === 'wMap') whereKey(e); });

function checkWhere(){
  const round = quiz.rounds[quiz.index];
  if (!round.spot) return;
  round.guess = { lat: 90 - round.spot.y, lon: round.spot.x - 180 };
  round.km = geoKm(round.guess, round.fact.place);
  round.points = wherePoints(round.km);
  markRead(round.fact.id);
  quiz.phase = 'reveal';
  renderQuiz();
}
function renderWhereReveal(round){
  const fact = round.fact;
  const last = quiz.index === quiz.rounds.length - 1;
  const [tx, ty] = mapXY(fact.place);
  const g = round.spot;
  // la vista che contiene i due punti, con un po' di margine
  const pad = 6;
  let w = Math.max(16, Math.abs(tx - g.x) + 2 * pad), h = Math.max(w * WHERE_RATIO, Math.abs(ty - g.y) + 2 * pad);
  w = Math.min(360, Math.max(w, h / WHERE_RATIO)); h = w * WHERE_RATIO;
  const cx = (tx + g.x) / 2, cy = (ty + g.y) / 2;
  const box = w >= 360 ? [0, 15, 360, 133] : [Math.max(0, Math.min(360 - w, cx - w / 2)), Math.max(15, Math.min(148 - h, cy - h / 2)), w, h];
  const u = box[2] / 360;
  const line = `<line class="w-line" x1="${g.x}" y1="${g.y}" x2="${tx}" y2="${ty}" style="stroke-width:${(2 * u).toFixed(3)};stroke-dasharray:${(5 * u).toFixed(3)} ${(4 * u).toFixed(3)}"/>`;
  const verdict = quizVerdict(round.km <= WHERE_EXACT_KM ? 0 : 1, round.points);
  qStage.innerHTML = `<div class="j-step w-step w-done">
    <p class="j-kicker">${verdict} · +${round.points.toLocaleString(LOCALE)} punti</p>
    <p class="j-year w-place${fact.place.name.length > 14 ? ' long' : ''}">${escapeHtml(fact.place.name)}</p>
    <p class="q-diff">${round.km <= WHERE_EXACT_KM ? `Proprio lì: a ${kmText(round.km)}.` : `Il tuo punto era a ${kmText(round.km)}.`}</p>
    <h2 class="j-title">${escapeHtml(fact.title)}</h2>
    <p class="q-text">${escapeHtml(fact.text)}</p>
  </div>`;
  qDock.innerHTML = `
    <div class="w-map w-reveal" aria-hidden="true">${whereMapSvg(box, line + wherePinSvg(g.x, g.y, box[2], 'w-pin w-guess') + wherePinSvg(tx, ty, box[2], 'w-pin w-truth'))}</div>
    <div class="q-row">
      <button type="button" class="j-prev q-travel" data-q="travel" aria-label="Viaggia in questa curiosità">${travelIcon}</button>
      <button type="button" class="j-next q-main" data-q="next">${last ? 'Vedi il risultato' : 'Avanti'}${nextIcon}</button>
    </div>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}
function renderWhereEnd(){
  const total = quiz.total;
  qStage.innerHTML = `<div class="j-step">
    <p class="j-kicker">${quiz.whereDaily ? 'Dove è successo? · sfida di oggi' : quiz.challenge ? 'Dove è successo? · sfida di un amico' : 'Dove è successo?'}${quiz.record ? ' · nuovo record!' : ''}</p>
    <p class="j-year q-total">${total.toLocaleString(LOCALE)}</p>
    <p class="q-of">punti su ${(quiz.rounds.length * 1000).toLocaleString(LOCALE)} · ${scoreVerdict(total)}</p>
    ${challengeResultHtml()}
    <ol class="q-recap">${quiz.rounds.map(r => `<li>
      <span class="q-recap-mark" aria-hidden="true">${quizMark(r.points)}</span>
      <span class="q-recap-title">${escapeHtml(r.fact.title)}<small>${escapeHtml(r.fact.place.name)} · a ${kmText(r.km)}</small></span>
      <span class="q-recap-pts">${r.points.toLocaleString(LOCALE)}</span>
    </li>`).join('')}</ol>
    ${quiz.whereDaily ? '<p class="q-note">Domani arriva una sfida nuova.</p>' : ''}
  </div>`;
  qDock.innerHTML = `<div class="q-row">
      <button type="button" class="j-prev q-share" data-q="share" aria-label="Condividi il risultato">${shareIcon}</button>
      <button type="button" class="j-next q-main" data-q="where">${quiz.whereDaily ? 'Gioca una partita libera' : 'Gioca ancora'}</button>
    </div>
    <button type="button" class="q-link" data-q="free">oppure gioca a Indovina l'anno</button>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}

// ---------- «Vero o falso?» ----------
// Dieci affermazioni su dieci curiosità: il secolo, il luogo, oppure se è successa prima o dopo
// un'altra curiosità famosa. Metà sono vere e metà no, ma non si sa quali. L'affermazione di ogni
// curiosità dipende solo dal suo id (così il link «sfida un amico» porta le stesse domande):
// il secolo falso è uno o due secoli più in là, il luogo falso è lontano almeno 800 km.
const TF_ROUNDS = 10;
const TF_POINTS = 500;      // punti per risposta giusta: 5000 in tutto, come gli altri giochi
const TF_PLACE_KM = 800;
const TF_GAP = 40;          // anni minimi tra una curiosità e quella di confronto
function tfDailyDone(){
  return !!(quizStats.tfDaily && quizStats.tfDaily.date === dateKey(new Date()));
}
// curiosità con una data entro un secolo (per secolo e prima/dopo) o con un luogo (per il luogo)
function tfPool(){
  const ids = new Set();
  return quizPool().concat(wherePool()).filter(f => !ids.has(f.id) && ids.add(f.id));
}
function centuryOf(y){ return y < 0 ? -Math.ceil(-y / 100) : Math.ceil(y / 100); }
function centuryLabel(c){
  if (EN) return `the ${ordinalEn(Math.abs(c))} century${c < 0 ? ' BC' : ''}`;
  return c < 0 ? `${toRoman(-c)} secolo a.C.` : `${toRoman(c)} secolo`;
}
// curiosità di confronto: quelle con un anno preciso
function tfAnchors(){
  const pool = quizPool().filter(f => { const s = yearSpan(f.year); return s && s[0] === s[1]; });
  return pool.sort((a, b) => (a.id < b.id ? -1 : 1));
}
function tfClaim(fact){
  const rand = seededRandom(hashString('vf-' + fact.id));
  const span = yearSpan(fact.year);
  const kinds = [];
  // il secolo solo se la data sta tutta in un secolo
  if (span && span[1] - span[0] <= 100 && centuryOf(span[0]) === centuryOf(span[1]) && quizPool().some(f => f.id === fact.id)) kinds.push('century', 'when');
  if (fact.place && wherePool().some(f => f.id === fact.id)) kinds.push('place');
  if (!kinds.length) return null;
  const kind = kinds[Math.floor(rand() * kinds.length)];
  const truth = rand() < 0.5;
  if (kind === 'century'){
    const c = centuryOf(span[0]);
    let shown = c;
    if (!truth){
      const d = (rand() < 0.5 ? -1 : 1) * (rand() < 0.6 ? 1 : 2);
      shown = c + d;
      if (shown === 0 || (c > 0) !== (shown > 0)) shown = c - d; // niente secolo zero, e si resta dalla stessa parte di Cristo
      if (shown === 0) shown = c + 2 * Math.sign(c);
      if (shown > centuryOf(NOW_YEAR)) shown = c - Math.abs(d);
    }
    return { kind, truth: shown === c, text: EN ? `It happened in ${centuryLabel(shown)}.` : `È successo nel ${centuryLabel(shown)}.`, mask: 'date' };
  }
  if (kind === 'place'){
    if (truth) return { kind, truth: true, place: fact.place.name, text: (EN ? `It happened here: ` : `È successo qui: `) + fact.place.name + '.', mask: 'place' };
    const others = wherePool().filter(f => f.place.name !== fact.place.name && geoKm(f.place, fact.place) >= TF_PLACE_KM)
      .map(f => f.place.name).filter((n, i, a) => a.indexOf(n) === i).sort();
    if (!others.length) return { kind, truth: true, place: fact.place.name, text: (EN ? `It happened here: ` : `È successo qui: `) + fact.place.name + '.', mask: 'place' };
    const name = others[Math.floor(rand() * others.length)];
    return { kind, truth: false, place: name, text: (EN ? `It happened here: ` : `È successo qui: `) + name + '.', mask: 'place' };
  }
  // prima o dopo un'altra curiosità, lontana nel tempo almeno TF_GAP anni
  const anchors = tfAnchors().filter(a => a.id !== fact.id &&
    (yearSpan(a.year)[0] > span[1] + TF_GAP || yearSpan(a.year)[1] < span[0] - TF_GAP));
  if (!anchors.length) return { kind: 'century', truth: true, text: EN ? `It happened in ${centuryLabel(centuryOf(span[0]))}.` : `È successo nel ${centuryLabel(centuryOf(span[0]))}.`, mask: 'date' };
  const anchor = anchors[Math.floor(rand() * anchors.length)];
  const before = factYear(fact) < factYear(anchor);
  const sayBefore = truth ? before : !before;
  return { kind, truth, anchor: anchor.id,
    text: EN ? `It happened ${sayBefore ? 'before' : 'after'} “${anchor.title}” (${anchor.year}).`
      : `È successo ${sayBefore ? 'prima' : 'dopo'} di «${anchor.title}» (${anchor.year}).`, mask: 'date' };
}
function pickTfFacts(rand){
  const pool = tfPool().sort((a, b) => (a.id < b.id ? -1 : 1));
  const eras = Object.keys(ERA_LABELS);
  for (let i = eras.length - 1; i > 0; i--){
    const j = Math.floor(rand() * (i + 1));
    [eras[i], eras[j]] = [eras[j], eras[i]];
  }
  const used = new Set();
  const picked = [];
  for (let i = 0; i < TF_ROUNDS * 4 && picked.length < TF_ROUNDS; i++){
    let list = pool.filter(f => f.era === eras[picked.length % eras.length] && !used.has(f.id));
    if (!list.length) list = pool.filter(f => !used.has(f.id));
    if (!list.length) break;
    const f = list[Math.floor(rand() * list.length)];
    used.add(f.id);
    if (tfClaim(f)) picked.push(f);
  }
  return picked;
}
function tfRound(fact){ return { fact, claim: tfClaim(fact), answer: null, points: 0 }; }
function tfMaskedTitle(round){
  return round.claim.mask === 'place' ? maskedPlaceText(round.fact.title, round.fact.place) : escapeHtml(round.fact.title);
}
function tfMaskedText(round){
  return round.claim.mask === 'place' ? maskedPlaceText(round.fact.text, round.fact.place) : maskedQuizText(round.fact.text);
}
function renderTfGuess(round){
  const fact = round.fact;
  const themes = (fact.themes || []).map(t => THEME_SHORT[t] || t).join(' · ');
  qStage.innerHTML = `<div class="j-step tf-step">
    <p class="j-kicker">Affermazione ${quiz.index + 1} di ${quiz.rounds.length} · ${escapeHtml(ERA_LABELS[fact.era])}${themes ? ' · ' + escapeHtml(themes) : ''}</p>
    <h2 class="j-title">${tfMaskedTitle(round)}</h2>
    <p class="q-text q-text-guess">${tfMaskedText(round)}</p>
    <p class="tf-claim">${escapeHtml(round.claim.text)}</p>
  </div>`;
  qDock.innerHTML = `<div class="q-row tf-row">
      <button type="button" class="j-next tf-btn tf-false" data-q="tffalse">Falso</button>
      <button type="button" class="j-next tf-btn tf-true" data-q="tftrue">Vero</button>
    </div>`;
  qDock.querySelector('.tf-true').focus({ preventScroll: true });
}
function answerTf(answer){
  const round = quiz.rounds[quiz.index];
  if (!round || round.answer !== null) return;
  round.answer = answer;
  round.points = answer === round.claim.truth ? TF_POINTS : 0;
  markRead(round.fact.id);
  quiz.phase = 'reveal';
  renderQuiz();
}
function tfTruthText(round){
  const f = round.fact, c = round.claim;
  const a = c.kind === 'when' ? findFact(c.anchor) : null;
  if (EN){
    if (c.kind === 'place') return c.truth ? `Yes: ${f.place.name}.` : `No: it happened here, ${f.place.name}, not in ${c.place}.`;
    if (c.kind === 'century') return `The date is ${f.year}: ${c.truth ? 'exactly' : 'it was another century'}.`;
    return `${f.year} versus ${a ? a.year : ''}: ${c.truth ? 'exactly' : 'it was the other way round'}.`;
  }
  if (c.kind === 'place') return c.truth ? `Sì: ${f.place.name}.` : `No: è successo qui, ${f.place.name}, non a ${c.place}.`;
  if (c.kind === 'century') return `La data è ${f.year}: ${c.truth ? 'proprio così' : 'era un altro secolo'}.`;
  return `${f.year} contro ${a ? a.year : ''}: ${c.truth ? 'proprio così' : 'era il contrario'}.`;
}
function renderTfReveal(round){
  const fact = round.fact;
  const ok = round.points > 0;
  const last = quiz.index === quiz.rounds.length - 1;
  qStage.innerHTML = `<div class="j-step tf-step">
    <p class="j-kicker">${ok ? 'Giusto!' : 'Sbagliato'} · ${round.claim.truth ? 'era vero' : 'era falso'} · +${round.points.toLocaleString(LOCALE)} punti</p>
    <p class="tf-claim tf-${ok ? 'ok' : 'ko'}"><span aria-hidden="true">${ok ? '✓' : '✗'}</span> ${escapeHtml(round.claim.text)}</p>
    <p class="q-diff">${escapeHtml(tfTruthText(round))}</p>
    <h2 class="j-title">${escapeHtml(fact.title)}</h2>
    <p class="q-text">${escapeHtml(fact.text)}</p>
  </div>`;
  qDock.innerHTML = `<div class="q-row">
      <button type="button" class="j-prev q-travel" data-q="travel" aria-label="Viaggia in questa curiosità">${travelIcon}</button>
      <button type="button" class="j-next q-main" data-q="next">${last ? 'Vedi il risultato' : 'Avanti'}${nextIcon}</button>
    </div>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}
function tfMark(points){ return points > 0 ? '🟩' : '🟥'; }
function renderTfEnd(){
  const total = quiz.total;
  const right = quiz.rounds.filter(r => r.points > 0).length;
  qStage.innerHTML = `<div class="j-step">
    <p class="j-kicker">${quiz.tfDaily ? 'Vero o falso? · sfida di oggi' : quiz.challenge ? 'Vero o falso? · sfida di un amico' : 'Vero o falso?'}${quiz.record ? ' · nuovo record!' : ''}</p>
    <p class="j-year q-total">${total.toLocaleString(LOCALE)}</p>
    <p class="q-of">punti su ${(quiz.rounds.length * TF_POINTS).toLocaleString(LOCALE)} · ${right} ${right === 1 ? 'risposta giusta' : 'risposte giuste'} su ${quiz.rounds.length}</p>
    ${challengeResultHtml()}
    <ol class="q-recap">${quiz.rounds.map(r => `<li>
      <span class="q-recap-mark" aria-hidden="true">${tfMark(r.points)}</span>
      <span class="q-recap-title">${escapeHtml(r.fact.title)}<small>${escapeHtml(r.claim.text)} ${r.claim.truth ? tr('Vero') : tr('Falso')}</small></span>
      <span class="q-recap-pts">${r.points.toLocaleString(LOCALE)}</span>
    </li>`).join('')}</ol>
    ${quiz.tfDaily ? '<p class="q-note">Domani arriva una sfida nuova.</p>' : ''}
  </div>`;
  qDock.innerHTML = `<div class="q-row">
      <button type="button" class="j-prev q-share" data-q="share" aria-label="Condividi il risultato">${shareIcon}</button>
      <button type="button" class="j-next q-main" data-q="tf">${quiz.tfDaily ? 'Gioca una partita libera' : 'Gioca ancora'}</button>
    </div>
    <button type="button" class="q-link" data-q="free">oppure gioca a Indovina l'anno</button>`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}

function addAverage(game, total){
  const v = quizStats.avg[game] || [0, 0];
  quizStats.avg[game] = [v[0] + total, v[1] + 1];
}
// punti per epoca, per le statistiche (Metti in ordine no: ogni manche mescola le epoche)
function addEraPoints(rounds, max){
  rounds.forEach(r => {
    const era = r.fact && r.fact.era;
    if (!ERA_LABELS[era]) return;
    const v = quizStats.eraPts[era] || [0, 0];
    quizStats.eraPts[era] = [v[0] + Math.round(r.points * 1000 / max), v[1] + 1];
  });
}
function finishQuiz(){
  const total = quiz.rounds.reduce((s, r) => s + r.points, 0);
  quiz.total = total;
  if (quiz.mode !== 'review') logGameDay(quiz);
  if (quiz.mode === 'tf'){
    quizStats.tfGames++;
    addAverage('tf', total);
    addEraPoints(quiz.rounds, TF_POINTS);
    quiz.record = total > quizStats.tfBest && quizStats.tfGames > 1;
    quizStats.tfBest = Math.max(quizStats.tfBest, total);
    if (quiz.tfDaily && !tfDailyDone()) quizStats.tfDaily = { date: quiz.date, score: total, marks: quiz.rounds.map(r => (r.points ? 1000 : 0)) };
    persistQuizStats();
    checkAchievements();
    persistPassport();
    flushPassportNews(600);
    quiz.phase = 'end';
    renderQuiz();
    return;
  }
  if (quiz.mode === 'order'){
    quizStats.orderGames++;
    addAverage('order', total);
    quiz.record = total > quizStats.orderBest && quizStats.orderGames > 1;
    quizStats.orderBest = Math.max(quizStats.orderBest, total);
    if (quiz.orderDaily && !orderDailyDone()) quizStats.orderDaily = { date: quiz.date, score: total, marks: quiz.rounds.map(r => r.points) };
    persistQuizStats();
    checkAchievements();
    persistPassport();
    flushPassportNews(600);
    quiz.phase = 'end';
    renderQuiz();
    return;
  }
  if (quiz.mode === 'where'){
    quizStats.whereGames++;
    addAverage('where', total);
    addEraPoints(quiz.rounds, 1000);
    quiz.record = total > quizStats.whereBest && quizStats.whereGames > 1;
    quizStats.whereBest = Math.max(quizStats.whereBest, total);
    if (quiz.whereDaily && !whereDailyDone()) quizStats.whereDaily = { date: quiz.date, score: total, marks: quiz.rounds.map(r => r.points) };
    persistQuizStats();
    checkAchievements();
    persistPassport();
    flushPassportNews(600);
    quiz.phase = 'end';
    renderQuiz();
    return;
  }
  if (quiz.mode === 'review'){
    // il ripasso non conta per record, partite e giorni di fila
    persistQuizStats();
    quiz.phase = 'end';
    renderQuiz();
    return;
  }
  quizStats.games++;
  addAverage('year', total);
  addEraPoints(quiz.rounds, 1000);
  quiz.record = total > quizStats.best && quizStats.games > 1;
  quizStats.best = Math.max(quizStats.best, total);
  if (quiz.mode === 'daily' && !(quizStats.daily && quizStats.daily.date === quiz.date)){
    quizStats.daily = { date: quiz.date, score: total, marks: quiz.rounds.map(r => r.points) };
    quizStats.streak = quizStats.lastDaily === dayBefore(quiz.date) ? quizStats.streak + 1 : 1;
    quizStats.lastDaily = quiz.date;
    quizStats.bestStreak = Math.max(quizStats.bestStreak, quizStats.streak);
  }
  persistQuizStats();
  checkAchievements();
  persistPassport();
  flushPassportNews(600);
  quiz.phase = 'end';
  renderQuiz();
}

function renderQuizEnd(){
  if (quiz.mode === 'order') return renderOrderEnd();
  if (quiz.mode === 'where') return renderWhereEnd();
  if (quiz.mode === 'tf') return renderTfEnd();
  const total = quiz.total;
  const daily = quiz.mode === 'daily';
  const reviewing = quiz.mode === 'review';
  const learned = quiz.rounds.filter(r => r.review === 'learned').length;
  const left = reviewFacts().length;
  const reviewNote = reviewing
    ? `<p class="q-note">${learned ? (learned === 1 ? 'Una imparata' : `${learned} imparate`) : 'Nessuna imparata stavolta'} · ${left ? (left === 1 ? 'ne resta una da ripassare' : `ne restano ${left} da ripassare`) : 'non resta niente da ripassare'}.</p>`
    : '';
  qStage.innerHTML = `<div class="j-step">
    <p class="j-kicker">${daily ? 'Sfida di oggi' : reviewing ? 'Ripasso' : quiz.challenge ? 'Sfida di un amico' : 'Partita libera'}${quiz.record ? ' · nuovo record!' : ''}</p>
    <p class="j-year q-total">${total.toLocaleString(LOCALE)}</p>
    <p class="q-of">punti su ${(quiz.rounds.length * 1000).toLocaleString(LOCALE)} · ${scoreVerdict(total)}</p>
    ${challengeResultHtml()}
    <ol class="q-recap">${quiz.rounds.map(r => `<li>
      <span class="q-recap-mark" aria-hidden="true">${quizMark(r.points)}</span>
      <span class="q-recap-title">${escapeHtml(r.fact.title)}<small>${escapeHtml(r.fact.year)} · hai detto ${escapeHtml(formatYearNum(r.guess))}${r.review === 'learned' ? ' · imparata' : r.review ? ' · da ripassare' : ''}</small></span>
      <span class="q-recap-pts">${r.points.toLocaleString(LOCALE)}</span>
    </li>`).join('')}</ol>
    ${daily ? '<p class="q-note">Domani arriva una sfida nuova.</p>' : ''}
    ${reviewNote}
  </div>`;
  const review = reviewLabel();
  qDock.innerHTML = reviewing
    ? `<div class="q-row">
      <button type="button" class="j-next q-main" data-q="${left ? 'review' : 'free'}">${left ? 'Continua il ripasso' : 'Gioca una partita libera'}</button>
    </div>${left ? '<button type="button" class="q-link" data-q="free">oppure gioca una partita libera</button>' : ''}`
    : `<div class="q-row">
      <button type="button" class="j-prev q-share" data-q="share" aria-label="Condividi il risultato">${shareIcon}</button>
      <button type="button" class="j-next q-main" data-q="free">${daily ? 'Gioca una partita libera' : 'Gioca ancora'}</button>
    </div>${review ? `<button type="button" class="q-link q-review-link" data-q="review">${review}</button>` : ''}`;
  qDock.querySelector('.q-main').focus({ preventScroll: true });
}

async function shareQuizResult(){
  const when = quiz.mode === 'daily' || (quiz.mode === 'order' && quiz.orderDaily) || (quiz.mode === 'where' && quiz.whereDaily) || (quiz.mode === 'tf' && quiz.tfDaily)
    ? 'Sfida del ' + new Date(quiz.date + 'T12:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })
    : quiz.challenge ? 'Sfida di un amico' + (quiz.challenge.score !== null ? ` (da battere: ${quiz.challenge.score.toLocaleString(LOCALE)})` : '')
    : quiz.mode === 'order' || quiz.mode === 'where' || quiz.mode === 'tf' ? 'Partita' : 'Partita libera' + (quiz.topic ? ' · ' + topicLabel(quiz.topic) : '');
  const tf = quiz.mode === 'tf';
  const game = quiz.mode === 'order' ? 'Metti in ordine' : quiz.mode === 'where' ? 'Dove è successo?' : tf ? 'Vero o falso?' : 'Indovina l\'anno';
  const marks = quiz.rounds.map(r => (tf ? tfMark(r.points) : quizMark(r.points))).join('');
  const max = (quiz.rounds.length * (tf ? TF_POINTS : 1000)).toLocaleString(LOCALE);
  const text = EN
    ? `Cronoteca · ${tr(game)}\n${tr(when)}: ${quiz.total.toLocaleString(LOCALE)} points out of ${max}\n${marks}\nCan you do better? Same curiosities, same game:`
    : `Cronoteca · ${game}\n${when}: ${quiz.total.toLocaleString(LOCALE)} punti su ${max}\n${marks}\nRiesci a fare meglio? Stesse curiosità, stesso gioco:`;
  const url = challengeUrl() || location.origin + location.pathname + '?gioco';
  if (navigator.share){
    try { await navigator.share({ text, url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text + '\n' + url);
    showToast('Risultato copiato: incollalo dove vuoi');
  } catch (e) {
    showToast('Non riesco a copiare il risultato');
  }
}

qDock.addEventListener('click', (e) => {
  if (!quiz) return;
  if (e.target.closest('#qConfirm')){ confirmGuess(); return; }
  const btn = e.target.closest('[data-q]');
  if (!btn) return;
  const action = btn.dataset.q;
  if (['daily', 'free', 'review', 'order', 'orderDaily', 'where', 'whereDaily', 'tf', 'tfDaily'].includes(action)) startQuiz(action);
  else if (action === 'tftrue' || action === 'tffalse') answerTf(action === 'tftrue');
  else if (action === 'check') checkOrder();
  else if (action === 'wcheck') checkWhere();
  else if (action === 'challenge') startChallenge();
  else if (action === 'win' || action === 'wout') zoomWhere(action === 'win' ? 1 : -1);
  else if (action === 'reset'){ quiz.rounds[quiz.index].pick = []; updateOrderPicks(); }
  else if (action === 'next'){
    if (quiz.index < quiz.rounds.length - 1){
      quiz.index++;
      quiz.phase = 'guess';
      quiz.guess = yearAtPos(50);
      quiz.wZoom = 0;
      renderQuiz();
    } else finishQuiz();
  }
  else if (action === 'travel') openJourney(quiz.rounds[quiz.index].fact.id, btn);
  else if (action === 'share') shareQuizResult();
});
qClose.addEventListener('click', () => closeQuiz(false));
quizEl.addEventListener('keydown', (e) => {
  if (!quiz) return;
  if (e.key === 'Enter' && e.target.id === 'qRange'){ e.preventDefault(); confirmGuess(); }
  else if (e.key === 'Tab'){
    // il fuoco resta dentro il gioco
    const items = Array.from(quizEl.querySelectorAll('button:not(:disabled), input, [tabindex="0"]'));
    const i = items.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0){ e.preventDefault(); items[items.length - 1].focus(); }
    else if (!e.shiftKey && i === items.length - 1){ e.preventDefault(); items[0].focus(); }
  }
});
openQuizBtn.addEventListener('click', () => openQuiz(openQuizBtn));
loadQuizStats();

// ---------- esplora: linea del tempo e percorsi a tema ----------
// La linea del tempo mette in fila tutte le curiosità di facts.json, dalla più antica a oggi,
// raggruppate per millennio, secolo o decennio; in alto una barra con un puntino per
// curiosità si trascina per saltare a un anno. I percorsi sono viaggi già tracciati,
// in ordine di tempo, che seguono un filo: si completano visitando tutte le tappe.

const exploreEl = document.getElementById('explore');
const exploreBody = document.getElementById('exploreBody');
const openExploreBtn = document.getElementById('openExplore');
const closeExploreBtn = document.getElementById('closeExplore');
const tlPanel = document.getElementById('tlPanel');
const pathsPanel = document.getElementById('pathsPanel');
const mapPanel = document.getElementById('mapPanel');
let exploreOpen = false;
let exploreTab = 'tl';
let tlRows = [];       // righe della linea del tempo, in ordine di anno
let tlRaf = 0;
let tlSkipSync = false; // lo scorrimento causato da un salto non deve muovere il cursore

function tlGroup(y){
  // millenni prima del 1000 a.C., secoli fino al 1900, decenni nel Novecento e oltre
  if (y <= -1000){ const m = Math.ceil(-y / 1000); return { key: 'm' + m, label: EN ? `${ordinalEn(m)} millennium BC` : `${toRoman(m)} millennio a.C.` }; }
  if (y < 0){ const c = Math.ceil(-y / 100); return { key: 'b' + c, label: EN ? `${ordinalEn(c)} century BC` : `${toRoman(c)} secolo a.C.` }; }
  if (y >= 1900){ const d = Math.floor(y / 10) * 10; return { key: 'd' + d, label: EN ? `${d}s` : `Anni ${d}` }; }
  const c = Math.ceil(y / 100);
  return { key: 'c' + c, label: EN ? `${ordinalEn(c)} century` : `${toRoman(c)} secolo` };
}
function toRoman(n){
  const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of map){ while (n >= v){ out += s; n -= v; } }
  return out;
}

function renderTimeline(){
  const pool = (ALL_SEEDS.length ? ALL_SEEDS : FACTS).slice()
    .map(f => ({ f, y: factYear(f) }))
    .sort((a, b) => a.y - b.y || (a.f.id < b.f.id ? -1 : 1));
  const onlyNew = document.getElementById('tlUnvisited').checked;
  const shown = onlyNew ? pool.filter(x => !passportVisited.has(x.f.id)) : pool;
  // puntini sulla barra: uno per curiosità, su qualche riga per non sovrapporsi troppo
  document.getElementById('tlDots').innerHTML = pool.map(({ f, y }) =>
    `<i class="${passportVisited.has(f.id) ? 'v' : ''}" style="left:${timelinePos(y).toFixed(2)}%;top:${2 + (hashString(f.id) % 5) * 5}px;--c:${ERA_COLORS[f.era]}"></i>`).join('');
  let html = '';
  let group = null;
  shown.forEach(({ f, y }) => {
    const g = tlGroup(y);
    if (!group || g.key !== group){
      if (group) html += '</ul></section>';
      group = g.key;
      html += `<section class="tl-group"><h3 class="tl-group-h">${g.label}</h3><ul class="tl-rows">`;
    }
    const visited = passportVisited.has(f.id);
    html += `<li><button type="button" class="tl-row${visited ? ' v' : ''}" data-id="${escapeHtml(f.id)}" data-y="${y}" style="--c:${ERA_COLORS[f.era]}">
      <span class="tl-y">${escapeHtml(f.year)}</span><span class="tl-t">${escapeHtml(f.title)}</span>
      <span class="tl-check" aria-hidden="true">${visited ? '✓' : ''}</span><span class="sr-only">${visited ? ' (visitata)' : ''}</span></button></li>`;
  });
  if (group) html += '</ul></section>';
  const list = document.getElementById('tlList');
  list.innerHTML = html || '<p class="favs-empty">Le hai visitate tutte: complimenti, viaggiatore!</p>';
  tlRows = Array.from(list.querySelectorAll('.tl-row'));
  const visitedCount = pool.filter(x => passportVisited.has(x.f.id)).length;
  document.getElementById('tlCount').textContent = `${visitedCount} visitate su ${pool.length}`;
  syncTimelineCursor();
}

// la riga in cima alla lista dice dove si è sulla barra
function topRow(){
  const list = document.getElementById('tlList');
  const top = list.scrollTop + 48;
  let lo = 0, hi = tlRows.length - 1, best = 0;
  while (lo <= hi){
    const mid = (lo + hi) >> 1;
    if (tlRows[mid].offsetTop <= top){ best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return tlRows[best];
}
function syncTimelineCursor(){
  const list = document.getElementById('tlList');
  // in fondo alla lista il cursore va all'ultima curiosità
  const atEnd = list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 2;
  const row = !tlRows.length ? null : atEnd ? tlRows[tlRows.length - 1] : topRow();
  const y = row ? Number(row.dataset.y) : NOW_YEAR;
  setTimelineCursor(y, true);
}
function setTimelineCursor(y, syncRange){
  const marker = document.getElementById('tlMarker');
  marker.style.setProperty('--pos', timelinePos(y).toFixed(2) + '%');
  marker.querySelector('b').textContent = formatYearNum(y);
  const range = document.getElementById('tlRange');
  if (syncRange) range.value = String(Math.round(timelinePos(y) * 10));
  range.setAttribute('aria-valuetext', y < 0 ? `${-y} avanti Cristo` : `anno ${y}`);
}
function jumpToYear(y){
  if (!tlRows.length) return;
  const row = tlRows.find(r => Number(r.dataset.y) >= y) || tlRows[tlRows.length - 1];
  const list = document.getElementById('tlList');
  const group = row.closest('.tl-group');
  // se è la prima della sua sezione si mostra anche il titolo della sezione
  const head = group ? group.querySelector('.tl-group-h').offsetHeight : 0;
  const target = group && group.querySelector('.tl-row') === row ? group.offsetTop : row.offsetTop - head - 4;
  if (list.scrollTop !== Math.max(0, target)) tlSkipSync = true;
  list.scrollTop = Math.max(0, target);
  setTimelineCursor(y, true);
}

function pathCardHtml(p){
  const done = pathProgress(p);
  const complete = passport.paths.includes(p.id) || done === p.ids.length;
  const strip = p.ids.map(id => {
    const f = findFact(id);
    return `<i class="${passportVisited.has(id) ? 'v' : ''}" style="--c:${f ? ERA_COLORS[f.era] : 'var(--gold)'}"></i>`;
  }).join('');
  const first = findFact(p.ids[0]);
  const last = findFact(p.ids[p.ids.length - 1]);
  const span = first && last ? `${first.year} → ${last.year}` : '';
  const label = complete ? 'Rifai il percorso' : done ? 'Continua' : 'Parti';
  return `<li class="path-card${complete ? ' done' : ''}">
    <div class="path-strip" aria-hidden="true">${strip}</div>
    <h3 class="path-title">${escapeHtml(p.title)}${complete ? ' <span class="path-badge">completato</span>' : ''}</h3>
    <p class="path-desc">${escapeHtml(p.desc)}</p>
    <p class="path-meta">${p.ids.length} tappe · ${escapeHtml(span)}${done && !complete ? ` · ${done} visitate` : ''}</p>
    <button type="button" class="tool-btn path-go" data-path="${p.id}">${travelIcon}${label}</button>
  </li>`;
}
function renderPaths(){
  const complete = PATHS.filter(p => passport.paths.includes(p.id)).length;
  pathsPanel.innerHTML = `<p class="paths-intro">Viaggi già tracciati, in ordine di tempo, che seguono un filo. Alla fine di ogni tappa trovi la prossima; completali tutti per il passaporto.<span class="paths-count">${complete} completati su ${PATHS.length}</span></p>
    <ul class="paths">${PATHS.map(pathCardHtml).join('')}</ul>`;
}
function startPath(id, opener){
  const p = findPath(id);
  if (!p) return;
  const done = pathProgress(p) === p.ids.length;
  let index = done ? 0 : p.ids.findIndex(x => !passportVisited.has(x));
  if (index < 0) index = 0;
  openJourney(p.ids[index], opener, { path: { id: p.id, index } });
}

function setExploreTab(tab){
  exploreTab = tab;
  exploreEl.querySelectorAll('[role="tab"]').forEach(b => {
    const on = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  tlPanel.hidden = tab !== 'tl';
  mapPanel.hidden = tab !== 'map';
  pathsPanel.hidden = tab !== 'paths';
  if (tab === 'tl') renderTimeline(); else if (tab === 'map') renderMap(); else renderPaths();
}
function refreshExplore(){
  if (!exploreOpen) return;
  if (exploreTab === 'paths'){ renderPaths(); return; }
  if (exploreTab === 'map'){ renderMapList(); return; }
  // dopo un viaggio la lista resta dov'era, aggiornando solo i segni di visita
  const list = document.getElementById('tlList');
  const top = list.scrollTop;
  renderTimeline();
  list.scrollTop = top;
  syncTimelineCursor();
}

function openExplore(tab){
  if (exploreOpen) return;
  exploreOpen = true;
  exploreEl.classList.add('open');
  exploreEl.setAttribute('aria-hidden', 'false');
  feed.inert = true;
  progressTrackEl.inert = true;
  pushPanelState({ explore: true });
  setExploreTab(tab || exploreTab);
  if (exploreTab === 'tl'){
    // si parte dalla curiosità in vista nel feed, se c'è
    const current = document.querySelector('#feed .slide.in-view[data-id]');
    const f = current && findFact(current.dataset.id);
    jumpToYear(f ? factYear(f) : TL_START);
  }
  closeExploreBtn.focus({ preventScroll: true });
}
function closeExplore(fromPopState){
  if (!exploreOpen) return;
  exploreOpen = false;
  exploreEl.classList.remove('open');
  exploreEl.setAttribute('aria-hidden', 'true');
  feed.inert = false;
  progressTrackEl.inert = false;
  if (!fromPopState && history.state && history.state.explore) popOwnState();
  openExploreBtn.focus({ preventScroll: true });
}

(function setupExplore(){
  document.getElementById('tlBar').innerHTML = quizTimelineHtml();
  openExploreBtn.addEventListener('click', () => openExplore());
  closeExploreBtn.addEventListener('click', () => closeExplore(false));
  const tabs = Array.from(exploreEl.querySelectorAll('[role="tab"]'));
  tabs.forEach(b => b.addEventListener('click', () => setExploreTab(b.dataset.tab)));
  exploreEl.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : tabs.length - 1;
    const next = tabs[(tabs.findIndex(b => b.dataset.tab === exploreTab) + step) % tabs.length];
    setExploreTab(next.dataset.tab);
    next.focus();
  });
  const range = document.getElementById('tlRange');
  range.addEventListener('input', () => jumpToYear(yearAtPos(Number(range.value) / 10)));
  document.getElementById('tlList').addEventListener('scroll', () => {
    if (tlSkipSync){ tlSkipSync = false; return; }
    cancelAnimationFrame(tlRaf);
    tlRaf = requestAnimationFrame(syncTimelineCursor);
  }, { passive: true });
  document.getElementById('tlUnvisited').addEventListener('change', () => {
    const y = tlRows.length ? Number(topRow().dataset.y) : TL_START;
    renderTimeline();
    jumpToYear(y);
  });
  tlPanel.addEventListener('click', (e) => {
    const row = e.target.closest('.tl-row');
    if (row) openJourney(row.dataset.id, row);
  });
  pathsPanel.addEventListener('click', (e) => {
    const go = e.target.closest('.path-go');
    if (go) startPath(go.dataset.path, go);
  });
})();

// ---------- mappa: dove è successo ----------
// map/world.svg è un planisfero equirettangolare: x = lon + 180, y = 90 - lat (in gradi).
// I luoghi arrivano dal campo "place" di facts.json; i punti sono raggruppati per nome.
const MAP_VIEWS = {
  mondo: { label: 'Mondo', box: [0, 15, 360, 133] },
  europa: { label: 'Europa', box: [163, 25, 64, 40] },
  italia: { label: 'Italia', box: [184, 41, 19.2, 12] },
};
localizeTable(MAP_VIEWS, ['label']);
const mapState = { view: 'mondo', selected: null, near: null, era: '' }; // era: '' = tutte le epoche
let mapLandD = null;      // il disegno delle terre, letto una volta sola
let mapLandLoad = null;
function loadMapLand(){
  if (!mapLandLoad){
    mapLandLoad = fetch('map/world.svg')
      .then(r => { if (!r.ok) throw new Error('mappa ' + r.status); return r.text(); })
      .then(t => { const m = t.match(/ d="([^"]+)"/); mapLandD = m ? m[1] : ''; return mapLandD; })
      .catch(() => { mapLandLoad = null; return ''; });
  }
  return mapLandLoad;
}
// i poli stanno fuori dal disegno (tra 75° N e 58° S): li si appoggia al bordo
function mapXY(place){ return [place.lon + 180, Math.max(16, Math.min(147, 90 - place.lat))]; }
function inBox(box, x, y){ return x >= box[0] && x <= box[0] + box[2] && y >= box[1] && y <= box[1] + box[3]; }

// i luoghi, con le curiosità di ciascuno in ordine di tempo
function mapPlaces(era = mapState.era){
  const pool = ALL_SEEDS.length ? ALL_SEEDS : FACTS;
  const byName = new Map();
  pool.forEach(f => {
    if (!f.place || (era && f.era !== era)) return;
    let p = byName.get(f.place.name);
    if (!p){ p = { name: f.place.name, x: mapXY(f.place)[0], y: mapXY(f.place)[1], facts: [] }; byName.set(p.name, p); }
    p.facts.push(f);
  });
  const eras = Object.keys(ERA_COLORS);
  return Array.from(byName.values()).map(p => {
    p.facts.sort((a, b) => factYear(a) - factYear(b));
    // colore dell'epoca più rappresentata in quel luogo
    const count = {};
    p.facts.forEach(f => { count[f.era] = (count[f.era] || 0) + 1; });
    p.era = eras.reduce((best, e) => (count[e] || 0) > (count[best] || 0) ? e : best, p.facts[0].era);
    return p;
  }).sort((a, b) => b.facts.length - a.facts.length || a.name.localeCompare(b.name, 'it'));
}

// la zona più stretta che contiene il luogo
function viewFor(place){
  for (const v of ['italia', 'europa']){ if (inBox(MAP_VIEWS[v].box, place.x, place.y)) return v; }
  return 'mondo';
}

function renderMap(){
  const views = document.getElementById('mapViews');
  views.innerHTML = Object.entries(MAP_VIEWS).map(([k, v]) =>
    `<button type="button" data-view="${k}" aria-pressed="${k === mapState.view}">${v.label}</button>`).join('');
  // la mappa nel tempo: solo i luoghi di un'epoca
  document.getElementById('mapEras').innerHTML = [['', 'Tutte le epoche'], ...Object.entries(ERA_LABELS)].map(([k, label]) =>
    `<button type="button" data-era="${k}" aria-pressed="${k === mapState.era}"${k ? ` style="--c:${ERA_COLORS[k]}"` : ''}>${escapeHtml(label)}</button>`).join('');
  const box = document.getElementById('mapBox');
  const [x, y, w, h] = MAP_VIEWS[mapState.view].box;
  if (!box.querySelector('svg')){
    box.innerHTML = '<svg class="map-svg" preserveAspectRatio="xMidYMid meet"><path class="land"/><g class="map-dots"></g></svg>';
  }
  const svg = box.querySelector('svg');
  svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  if (mapLandD) svg.querySelector('.land').setAttribute('d', mapLandD);
  else loadMapLand().then(d => { if (d) svg.querySelector('.land').setAttribute('d', d); });
  renderMapDots();
  renderMapList();
}

function renderMapDots(){
  const svg = document.querySelector('#mapBox svg');
  if (!svg) return;
  const w = MAP_VIEWS[mapState.view].box[2];
  const unit = w / Math.max(1, svg.clientWidth || 360); // gradi per pixel
  const places = mapPlaces();
  // i più grandi sotto, così i luoghi piccoli restano toccabili
  svg.querySelector('.map-dots').innerHTML = places.map(p => {
    const r = Math.min(12, 3 + 1.3 * Math.sqrt(p.facts.length)) * unit;
    const sel = p.name === mapState.selected || (mapState.near || []).includes(p.name);
    const visited = p.facts.some(f => passportVisited.has(f.id));
    return `<circle class="map-dot${sel ? ' sel' : ''}${visited ? ' v' : ''}" cx="${p.x}" cy="${p.y}" r="${r.toFixed(3)}" style="--c:${ERA_COLORS[p.era]};stroke-width:${(sel ? 2.5 : 1) * unit}"/>`;
  }).join('') + (mapState.selected ? (() => {
    const p = places.find(q => q.name === mapState.selected);
    return p ? `<circle class="map-ring" cx="${p.x}" cy="${p.y}" r="${(Math.min(12, 3 + 1.3 * Math.sqrt(p.facts.length)) + 5) * unit}" style="stroke-width:${2 * unit}"/>` : '';
  })() : '');
}

function mapRowsHtml(facts){
  return `<ul class="tl-rows">${facts.map(f => {
    const visited = passportVisited.has(f.id);
    return `<li><button type="button" class="tl-row${visited ? ' v' : ''}" data-id="${escapeHtml(f.id)}" style="--c:${ERA_COLORS[f.era]}">
      <span class="tl-y">${escapeHtml(f.year)}</span><span class="tl-t">${escapeHtml(f.title)}</span>
      <span class="tl-check" aria-hidden="true">${visited ? '✓' : ''}</span><span class="sr-only">${visited ? ' (visitata)' : ''}</span></button></li>`;
  }).join('')}</ul>`;
}

function renderMapList(){
  const list = document.getElementById('mapList');
  const places = mapPlaces();
  const sel = mapState.selected && places.find(p => p.name === mapState.selected);
  if (sel){
    const n = sel.facts.length;
    list.innerHTML = `<div class="map-place-h">
        <button type="button" class="tool-btn map-back">← Tutti i luoghi</button>
        <h3 class="map-place-name">${escapeHtml(sel.name)}</h3>
        <span class="map-place-n">${n} curiosità</span>
      </div>${mapRowsHtml(sel.facts)}`;
    return;
  }
  const box = MAP_VIEWS[mapState.view].box;
  if (mapState.near){
    const near = mapState.near.map(n => places.find(p => p.name === n)).filter(Boolean);
    list.innerHTML = `<div class="map-place-h">
        <button type="button" class="tool-btn map-back">← Tutti i luoghi</button>
        <h3 class="map-place-name">Qui vicino</h3>
        <span class="map-place-n">${near.length} luoghi</span>
      </div>
      <ul class="map-places">${near.map(mapPlaceHtml).join('')}</ul>`;
    return;
  }
  const here = places.filter(p => inBox(box, p.x, p.y));
  const total = here.reduce((s, p) => s + p.facts.length, 0);
  list.innerHTML = `<p class="map-intro">Tocca un punto sulla mappa o scegli un luogo. <span class="map-count">${here.length} luoghi · ${total} curiosità${mapState.era ? ' · ' + escapeHtml(ERA_LABELS[mapState.era]) : ''}</span></p>
    <ul class="map-places">${here.map(mapPlaceHtml).join('')}</ul>`;
}
function mapPlaceHtml(p){
  return `<li><button type="button" class="map-place" data-place="${escapeHtml(p.name)}" style="--c:${ERA_COLORS[p.era]}"><span class="map-place-t">${escapeHtml(p.name)}</span><span class="map-place-c">${p.facts.length}</span></button></li>`;
}

function selectPlace(name, focusList){
  const p = name && mapPlaces().find(q => q.name === name);
  mapState.selected = p ? p.name : null;
  mapState.near = null;
  if (p && !inBox(MAP_VIEWS[mapState.view].box, p.x, p.y)) mapState.view = viewFor(p);
  renderMap();
  const list = document.getElementById('mapList');
  list.scrollTop = 0;
  if (focusList){
    const target = list.querySelector(p ? '.map-back' : '.map-place');
    if (target) target.focus({ preventScroll: true });
  }
}

function openMapAt(name){
  // se il luogo non ha curiosità nell'epoca scelta, si torna a tutte le epoche
  if (mapState.era && !mapPlaces().some(q => q.name === name)) mapState.era = '';
  const p = mapPlaces().find(q => q.name === name);
  mapState.selected = p ? p.name : null;
  mapState.near = null;
  if (p) mapState.view = viewFor(p);
  if (exploreOpen) setExploreTab('map'); else openExplore('map');
}

// la cartina piccola del viaggio: la zona intorno al luogo, con lo spillo
function miniMapSvg(place){
  const [x, y] = mapXY(place);
  const w = 64, h = 36;
  const bx = Math.max(0, Math.min(360 - w, x - w / 2));
  const by = Math.max(15, Math.min(148 - h, y - h / 2));
  const svg = `<svg class="j-mini" viewBox="${bx} ${by} ${w} ${h}" aria-hidden="true"><path class="land" d="${mapLandD || ''}"/>` +
    `<circle class="j-mini-ring" cx="${x}" cy="${y}" r="3.2"/><circle class="j-mini-pin" cx="${x}" cy="${y}" r="1.4"/></svg>`;
  if (!mapLandD) loadMapLand().then(d => { document.querySelectorAll('.j-mini .land').forEach(el => el.setAttribute('d', d)); });
  return svg;
}

(function setupMap(){
  document.getElementById('mapEras').addEventListener('click', (e) => {
    const b = e.target.closest('[data-era]');
    if (!b) return;
    mapState.era = b.dataset.era;
    const places = mapPlaces();
    if (mapState.selected && !places.some(p => p.name === mapState.selected)) mapState.selected = null;
    if (mapState.near) mapState.near = mapState.near.filter(n => places.some(p => p.name === n));
    if (mapState.near && !mapState.near.length) mapState.near = null;
    renderMap();
    document.querySelector(`#mapEras [data-era="${mapState.era}"]`).focus({ preventScroll: true });
  });
  document.getElementById('mapViews').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    mapState.view = b.dataset.view;
    const sel = mapState.selected && mapPlaces().find(p => p.name === mapState.selected);
    if (sel && !inBox(MAP_VIEWS[mapState.view].box, sel.x, sel.y)) mapState.selected = null;
    mapState.near = null;
    renderMap();
    document.querySelector(`#mapViews [data-view="${mapState.view}"]`).focus({ preventScroll: true });
  });
  // un tocco sulla mappa sceglie il luogo più vicino, se è abbastanza vicino
  document.getElementById('mapBox').addEventListener('click', (e) => {
    const svg = e.currentTarget.querySelector('svg');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const [vx, vy, vw, vh] = MAP_VIEWS[mapState.view].box;
    const scale = Math.min(rect.width / vw, rect.height / vh);
    const ox = rect.left + (rect.width - vw * scale) / 2, oy = rect.top + (rect.height - vh * scale) / 2;
    // i luoghi sotto il dito (entro 18 pixel), dal più vicino
    const hits = mapPlaces()
      .map(p => ({ p, d: Math.hypot(ox + (p.x - vx) * scale - e.clientX, oy + (p.y - vy) * scale - e.clientY) }))
      .filter(h => h.d < 18).sort((a, b) => a.d - b.d);
    if (!hits.length) return;
    if (hits.length === 1){ selectPlace(hits[0].p.name === mapState.selected ? null : hits[0].p.name); return; }
    // più luoghi uno sopra l'altro: si sceglie dall'elenco
    mapState.selected = null;
    mapState.near = hits.slice(0, 12).map(h => h.p.name);
    renderMap();
    document.getElementById('mapList').scrollTop = 0;
  });
  mapPanel.addEventListener('click', (e) => {
    const row = e.target.closest('.tl-row');
    if (row){ openJourney(row.dataset.id, row); return; }
    const place = e.target.closest('.map-place');
    if (place){ selectPlace(place.dataset.place, true); return; }
    if (e.target.closest('.map-back')) selectPlace(null, true);
  });
  window.addEventListener('resize', () => { if (exploreOpen && exploreTab === 'map') renderMapDots(); });
})();

// ---------- backup della raccolta ----------
// Un file JSON con le schede salvate e gli id delle curiosità lette. Importandolo si
// aggiunge a quello che c'è già: non cancella niente.
const BACKUP_APP = 'cronoteca';
const importFile = document.getElementById('importFile');

function exportBackup(){
  if (!saved.size && !readIds.size && !passport.journeys && !quizStats.games && !quizStats.orderGames){ showToast('Niente da esportare per ora'); return; }
  const json = JSON.stringify(backupData(), null, 1);
  // dentro un'altra pagina (come l'anteprima su claude.ai) il browser può non permettere di scaricare file
  if (EMBEDDED){ openBackupDialog('export', json); return; }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cronoteca-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  showToast(`Backup scaricato: ${saved.size === 1 ? '1 scheda salvata' : saved.size + ' schede salvate'}`);
}

function importBackupData(data){
  if (!data || data.app !== BACKUP_APP || !Array.isArray(data.saved)) throw new Error('formato');
  let added = 0;
  data.saved.forEach(f => {
    if (!(f && typeof f.id === 'string' && typeof f.title === 'string' && typeof f.text === 'string')) return;
    if (!ERA_LABELS[f.era] || saved.has(f.id)) return;
    const fact = { id: f.id, era: f.era, year: String(f.year || ''), title: f.title, text: f.text };
    if (f.source === 'wikipedia') fact.source = 'wikipedia';
    if (typeof f.wiki === 'string' && f.wiki) fact.wiki = f.wiki;
    saved.set(f.id, fact);
    added++;
  });
  let readAdded = 0;
  if (Array.isArray(data.read)){
    data.read.forEach(id => { if (typeof id === 'string' && !readIds.has(id)){ readIds.add(id); readAdded++; } });
  }
  const tripsAdded = mergeQuizStats(data.quiz) + mergePassport(data.passport);
  if (ALL_SEEDS.length) refreshSavedFromSeeds(ALL_SEEDS);
  persistSaved();
  persistRead();
  return { added, readAdded, tripsAdded };
}

async function importBackup(file){
  return importBackupText(await file.text());
}
function importBackupText(text){
  try {
    const { added, readAdded, tripsAdded } = importBackupData(JSON.parse(text));
    refreshAfterData();
    if (!added && !readAdded && !tripsAdded) showToast('Il backup non contiene niente di nuovo');
    else if (!added && !readAdded) showToast('Passaporto aggiornato dal backup');
    else showToast(`Importate ${added === 1 ? '1 scheda salvata' : added + ' schede salvate'}` +
      (readAdded ? ` e ${readAdded} lette` : ''));
    return true;
  } catch (e) {
    console.warn('Backup non importato', e);
    showToast('Backup non valido: serve quello esportato da Cronoteca');
    return false;
  }
}

// ---------- backup come testo, quando i file non si possono scaricare ----------
const EMBEDDED = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
const backupDialog = document.getElementById('backupDialog');
const backupText = document.getElementById('backupText');
const backupMain = document.getElementById('backupMain');
let backupMode = 'export';
function openBackupDialog(mode, json){
  backupMode = mode;
  const exporting = mode === 'export';
  document.getElementById('backupTitle').textContent = exporting ? 'Backup come testo' : 'Importa un backup';
  document.getElementById('backupNote').textContent = exporting
    ? 'Qui il browser non permette di scaricare file. Copia questo testo e conservalo (per esempio in una nota o in un file .json): con «Importa backup» lo rimetti al suo posto.'
    : 'Incolla qui il testo di un backup di Cronoteca, oppure scegli il file.';
  backupText.value = exporting ? json : '';
  backupText.readOnly = exporting;
  backupMain.textContent = exporting ? 'Copia' : 'Importa';
  document.getElementById('backupFile').hidden = exporting;
  backupDialog.showModal();
  if (exporting){ backupText.focus(); backupText.select(); backupText.scrollTop = 0; } else backupText.focus();
}
backupMain.addEventListener('click', async () => {
  if (backupMode === 'export'){
    try {
      await navigator.clipboard.writeText(backupText.value);
      showToast('Backup copiato');
      backupDialog.close();
    } catch (e) {
      // anche gli appunti possono essere bloccati: il testo resta selezionato da copiare a mano
      backupText.focus(); backupText.select();
      showToast('Non riesco a copiare: il testo è selezionato, copialo tu');
    }
  } else if (backupText.value.trim()){
    if (importBackupText(backupText.value)) backupDialog.close();
  }
});
document.getElementById('backupClose').addEventListener('click', () => backupDialog.close());
document.getElementById('backupFile').addEventListener('click', () => { backupDialog.close(); importFile.click(); });

document.getElementById('exportBackup').addEventListener('click', exportBackup);
document.getElementById('importBackup').addEventListener('click', () => {
  if (EMBEDDED) openBackupDialog('import'); else importFile.click();
});
importFile.addEventListener('change', () => {
  const file = importFile.files && importFile.files[0];
  importFile.value = ''; // così si può reimportare lo stesso file
  if (file) importBackup(file);
});

// ---------- ricerca ----------
const searchEl = document.getElementById('search');
const searchInput = document.getElementById('searchInput');
const searchList = document.getElementById('searchList');
const searchStatus = document.getElementById('searchStatus');
const openSearchBtn = document.getElementById('openSearch');
const closeSearchBtn = document.getElementById('closeSearch');
const SEARCH_LIMIT = 60;
let searchOpen = false;
let searchTimer = null;

// minuscole e senza accenti: "citta" trova "città", "Cesare" trova "cesare"
function normalizeText(str){
  return String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function searchPool(){
  // l'archivio completo più le schede di Wikipedia già arrivate in questa visita
  const seen = new Set();
  return ALL_SEEDS.concat(FACTS, todayFacts, sharedFact ? [sharedFact] : []).filter(f => !seen.has(f.id) && seen.add(f.id));
}
// filtri: epoca, tema e «solo da leggere»; con la ricerca vuota e senza filtri si vedono
// le curiosità aperte di recente
const searchEra = document.getElementById('searchEra');
const searchTheme = document.getElementById('searchTheme');
const searchUnread = document.getElementById('searchUnread');
const searchRecentHead = document.getElementById('searchRecentHead');
Object.entries(ERA_LABELS).forEach(([k, v]) => searchEra.add(new Option(v, k)));
Object.entries(THEME_LABELS).forEach(([k, v]) => searchTheme.add(new Option(v, k)));
function searchFiltersOn(){
  return !!(searchEra.value || searchTheme.value || searchUnread.checked);
}
function passesFilters(f){
  if (searchEra.value && f.era !== searchEra.value) return false;
  if (searchTheme.value && !(f.themes || []).includes(searchTheme.value)) return false;
  if (searchUnread.checked && readIds.has(f.id)) return false;
  return true;
}
[searchEra, searchTheme, searchUnread].forEach(el => el.addEventListener('change', () => {
  searchEra.classList.toggle('on', !!searchEra.value);
  searchTheme.classList.toggle('on', !!searchTheme.value);
  runSearch();
}));

// ---------- cronologia: le curiosità aperte di recente ----------
// Si segna una curiosità quando parte il suo viaggio (anche con un salto da un'altra). Resta sul
// telefono (cronoteca-history-v1), al massimo HISTORY_MAX, la più recente per prima.
const HISTORY_KEY = 'cronoteca-history-v1';
const HISTORY_MAX = 30;
function loadHistory(){
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list.filter(id => typeof id === 'string') : [];
  } catch (e) { return []; }
}
function rememberOpened(id){
  if (!id) return;
  const list = [id].concat(loadHistory().filter(x => x !== id)).slice(0, HISTORY_MAX);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); } catch (e) {}
}
document.getElementById('searchRecentClear').addEventListener('click', () => {
  try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
  runSearch();
  searchInput.focus({ preventScroll: true });
});

function runSearch(){
  const q = normalizeText(searchInput.value.trim());
  searchList.innerHTML = '';
  searchRecentHead.hidden = true;
  const pool = searchPool();
  if (!q && !searchFiltersOn()){
    const recent = loadHistory().map(id => findFact(id)).filter(Boolean);
    searchStatus.textContent = `Cerca tra ${pool.length} curiosità`;
    if (recent.length){
      searchRecentHead.hidden = false;
      recent.forEach(f => searchList.appendChild(buildFavItem(f, saved.has(f.id))));
    }
    return;
  }
  const terms = q ? q.split(/\s+/) : [];
  const results = [];
  pool.forEach(f => {
    if (!passesFilters(f)) return;
    const title = normalizeText(f.title);
    const hay = title + ' ' + normalizeText([f.text, f.year, ERA_LABELS[f.era] || '',
      (f.themes || []).map(t => THEME_LABELS[t]).join(' '), f.place ? f.place.name : ''].join(' '));
    if (!terms.every(t => hay.includes(t))) return;
    // prima le schede con le parole nel titolo, poi quelle dell'archivio locale
    const score = terms.filter(t => title.includes(t)).length * 2 + (f.source === 'wikipedia' ? 0 : 1);
    results.push([score, f]);
  });
  // senza parole (solo filtri) in ordine di tempo, dalla più antica
  if (!q) results.sort((a, b) => factYear(a[1]) - factYear(b[1]));
  else results.sort((a, b) => b[0] - a[0]);
  const shown = results.slice(0, SEARCH_LIMIT);
  shown.forEach(([, f]) => searchList.appendChild(buildFavItem(f, saved.has(f.id))));
  searchStatus.textContent = !results.length ? (q ? `Nessun risultato per «${searchInput.value.trim()}»` : 'Nessuna curiosità con questi filtri')
    : results.length > SEARCH_LIMIT ? `Primi ${SEARCH_LIMIT} di ${results.length} risultati: aggiungi una parola per restringere`
    : results.length === 1 ? '1 risultato' : `${results.length} risultati`;
  searchList.scrollTop = 0;
}

function openSearch(){
  if (searchOpen) return;
  searchOpen = true;
  runSearch();
  searchEl.classList.add('open');
  searchEl.setAttribute('aria-hidden', 'false');
  feed.inert = true;
  progressTrackEl.inert = true;
  pushPanelState({ search: true });
  searchInput.focus({ preventScroll: true });
}
function closeSearch(fromPopState){
  if (!searchOpen) return;
  searchOpen = false;
  searchEl.classList.remove('open');
  searchEl.setAttribute('aria-hidden', 'true');
  feed.inert = false;
  progressTrackEl.inert = false;
  if (!fromPopState && history.state && history.state.search) popOwnState();
  openSearchBtn.focus({ preventScroll: true });
}

openSearchBtn.addEventListener('click', openSearch);
closeSearchBtn.addEventListener('click', () => closeSearch(false));
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 120);
});
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter'){ e.preventDefault(); clearTimeout(searchTimer); runSearch(); searchInput.blur(); }
});
setupCardList(searchList);

function showLoadError(){
  const slide = document.createElement('section');
  slide.className = 'slide message-slide in-view';
  slide.innerHTML = `
    <div class="card">
      <h2 class="title">Archivio non disponibile</h2>
      <p class="body-text">Non riesco a caricare le curiosità. ${location.protocol === 'file:'
        ? "Aprendo la pagina come file locale il browser blocca la lettura di facts.json: aprila da un indirizzo web (per esempio GitHub Pages) o da un piccolo server locale."
        : "Controlla la connessione e riprova."}</p>
      <div class="foot-row"><span></span>
        <div class="actions"><button type="button" class="actionbtn" id="retryLoad">riprova</button></div>
      </div>
    </div>`;
  feed.appendChild(slide);
  slide.querySelector('#retryLoad').addEventListener('click', () => location.reload());
}

// ---------- avviso di nuova versione ----------
// L'app installata sul telefono può restare aperta per giorni. Ogni tanto (al ritorno
// sull'app e ogni mezz'ora) si scarica di nuovo la pagina e la si confronta con quella
// in uso: se è cambiata compare l'invito ad aggiornare.
const UPDATE_CHECK_EVERY = 30 * 60 * 1000;
const updateBar = document.getElementById('updateBar');
let pageFingerprint = null;
let lastUpdateCheck = 0;
let updateFound = false;

function fingerprint(text){
  let h = 2166136261; // FNV-1a: basta a capire se il file è cambiato
  for (let i = 0; i < text.length; i++){
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16) + ':' + text.length;
}
const PAGE_URL = location.pathname; // senza ?scheda=…

async function fetchPageFingerprint(){
  // Accept: text/html perché il service worker la tratti come pagina (prima la rete) e non
  // la serva dalla propria cache, dove c'è proprio la versione in uso
  const res = await fetch(PAGE_URL, { cache: 'no-store', headers: { Accept: 'text/html' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return fingerprint(await res.text());
}

// la versione in uso: quella appena scaricata dalla rete, oppure, se si è partiti senza
// rete, la copia nella cache del service worker da cui è stata caricata la pagina
async function initUpdateCheck(){
  if (!/^https?:$/.test(location.protocol)) return;
  try {
    pageFingerprint = await fetchPageFingerprint();
  } catch (e) {
    try {
      const cached = window.caches && await caches.match(PAGE_URL, { ignoreSearch: true });
      if (cached) pageFingerprint = fingerprint(await cached.text());
    } catch (err) { /* niente cache: si riprova più tardi */ }
  }
  lastUpdateCheck = Date.now();
  setInterval(() => { if (document.visibilityState === 'visible') checkForUpdate(); }, UPDATE_CHECK_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastUpdateCheck > 5 * 60 * 1000) checkForUpdate();
  });
}

async function checkForUpdate(){
  if (updateFound) return false;
  lastUpdateCheck = Date.now();
  let current;
  try {
    current = await fetchPageFingerprint();
  } catch (e) {
    return false; // offline: si riprova al prossimo giro
  }
  if (!pageFingerprint){ pageFingerprint = current; return false; }
  if (current === pageFingerprint) return false;
  updateFound = true;
  updateBar.hidden = false;
  return true;
}

document.getElementById('updateNow').addEventListener('click', () => location.reload());
document.getElementById('updateLater').addEventListener('click', () => {
  updateBar.hidden = true; // ricompare solo alla prossima apertura dell'app
});

// ---------- init ----------
// ---------- account: accesso, sincronizzazione e classifica con gli amici ----------
// (lo stato dell'account è dichiarato in cima al file)
// Funziona solo se firebase-config.js contiene un progetto Firebase; senza, tutto resta come
// prima e l'app si usa da ospite. Da ospite i dati restano sul telefono; con l'accesso si
// copiano nell'account (lo stesso contenuto del backup) e si ritrovano sugli altri dispositivi.

function accountState(){
  try { return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null') || {}; } catch (e) { return {}; }
}
function setAccountState(patch){
  const s = Object.assign(accountState(), patch);
  try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(s)); } catch (e) {}
  return s;
}

function backupData(){
  return { app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(),
    saved: savedList(), read: Array.from(readIds), passport: passportForBackup(), quiz: quizStats };
}
// dopo un'importazione o una sincronizzazione: contatore, cuori, raccolta e pannelli aperti
function refreshAfterData(){
  updateCounter();
  document.querySelectorAll('.save[data-id]').forEach(btn => setSaveButtonState(btn, saved.has(btn.dataset.id)));
  if (favsOpen) renderFavs();
  if (passportOpen) renderPassport();
  if (quiz && quiz.phase === 'intro' && !quiz.challenge) renderQuizIntro();
}

// ogni salvataggio sul telefono segna i dati da mandare all'account, dopo un attimo
function cloudDirty(){
  if (!CLOUD_CONFIG || cloudApplying) return;
  if (!cloudUser){ return; }
  setAccountState({ dirty: true });
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(pushCloud, 2500);
}
function todayScores(){
  const days = {};
  [['year', quizStats.daily], ['order', quizStats.orderDaily], ['where', quizStats.whereDaily], ['tf', quizStats.tfDaily]].forEach(([k, d]) => {
    if (d && d.date){ (days[d.date] = days[d.date] || {})[k] = d.score; }
  });
  return days;
}
async function pushCloud(){
  clearTimeout(cloudTimer);
  if (!cloud || !cloudUser) return;
  if (cloudBusy){ cloudTimer = setTimeout(pushCloud, 1500); return; }
  cloudBusy = true;
  try {
    await cloud.saveData(backupData());
    // i punteggi delle sfide si uniscono a quelli già nell'account (altri giorni, altri telefoni)
    const prev = cloudProfile && cloudProfile.days || {};
    const days = Object.assign({}, prev);
    Object.entries(todayScores()).forEach(([d, v]) => { days[d] = Object.assign({}, days[d] || {}, v); });
    if (cloudProfile) cloudProfile.days = days;
    await cloud.saveScores(cloudProfile ? cloudProfile.name : cloudUser.name, days);
    setAccountState({ dirty: false, syncedAt: Date.now() });
    cloudError = '';
  } catch (e) {
    console.warn('Sincronizzazione non riuscita', e);
    cloudError = 'Non sincronizzato: riprovo appena c\'è la rete';
  }
  cloudBusy = false;
  if (settingsOpen) renderAccount();
}

// all'accesso: i dati dell'account e quelli del telefono si uniscono. Le schede tolte dalla
// raccolta su un altro telefono restano tolte, se qui non c'era niente di nuovo da mandare.
async function pullCloud(){
  const st = accountState();
  const remote = await cloud.loadData();
  cloudApplying = true;
  try {
    if (remote.data){
      const sameUser = st.uid === cloudUser.uid;
      if (sameUser && !st.dirty && Array.isArray(remote.data.saved)) saved.clear();
      try { importBackupData(remote.data); } catch (e) { console.warn('Dati dell\'account non validi', e); }
    }
  } finally { cloudApplying = false; }
  setAccountState({ uid: cloudUser.uid, choice: 'account' });
  refreshAfterData();
  await pushCloud();
}

async function onCloudUser(u){
  cloudUser = u;
  if (!u){
    cloudProfile = null;
    if (settingsOpen) renderAccount();
    refreshBoard();
    // il link di un amico senza accesso: si chiede di entrare
    if (pendingFriend && !authDialog.open) openAuth('friend');
    return;
  }
  try {
    cloudProfile = await cloud.setupProfile(u.name);
    await pullCloud();
  } catch (e) {
    console.warn('Account non raggiungibile', e);
    cloudError = 'Non sincronizzato: riprovo appena c\'è la rete';
  }
  if (authDialog.open && authDialog.dataset.mode !== 'friend') authDialog.close();
  if (settingsOpen) renderAccount();
  refreshBoard();
  if (pendingFriend){ const c = pendingFriend; pendingFriend = null; addFriendCode(c); }
}

function initCloud(){
  if (!CLOUD_CONFIG) return;
  accountSec.hidden = false;
  cloudReady = import('./cloud.js').then(m => {
    cloud = m.createCloud(CLOUD_CONFIG);
    cloud.onUser(u => { onCloudUser(u); });
    return cloud;
  }).catch(e => { console.warn('Account non disponibile', e); cloudError = 'Accesso non disponibile senza rete'; return null; });
  // la prima volta: accedi o continua come ospite
  const st = accountState();
  const params = new URLSearchParams(location.search);
  if (!st.choice && !pendingFriend && !sharedId && !params.toString()) openAuth('welcome');
  // chiudendo l'app si manda subito quello che manca
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && accountState().dirty && cloudUser) pushCloud(); });
}

// ---------- finestra di accesso ----------
const AUTH_ERRORS = {
  'auth/invalid-email': 'L\'indirizzo email non è valido.',
  'auth/missing-password': 'Scrivi la password.',
  'auth/weak-password': 'La password deve avere almeno 6 caratteri.',
  'auth/email-already-in-use': 'C\'è già un account con questa email: accedi.',
  'auth/invalid-credential': 'Email o password sbagliate.',
  'auth/wrong-password': 'Email o password sbagliate.',
  'auth/user-not-found': 'Non c\'è un account con questa email.',
  'auth/too-many-requests': 'Troppi tentativi: riprova tra qualche minuto.',
  'auth/network-request-failed': 'Manca la rete: riprova quando sei connesso.',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/requires-recent-login': 'Per sicurezza esci, rientra e riprova subito.'
};
localizeTable(AUTH_ERRORS);
function authErrorText(e){
  const code = e && e.code;
  if (code in AUTH_ERRORS) return AUTH_ERRORS[code];
  return 'Qualcosa non ha funzionato: riprova.';
}
const googleIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.2-4.8 3.2-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.4V7H2.1a11 11 0 0 0 0 10l3.7-2.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>';

function openAuth(mode, opts = {}){
  authDialog.dataset.mode = mode;
  const head = (title, sub) => `<h2 class="auth-title" id="authTitle">${title}</h2>${sub ? `<p class="auth-sub">${sub}</p>` : ''}`;
  const msg = '<p class="auth-msg" id="authMsg" role="alert"></p>';
  let html = '';
  if (mode === 'welcome' || mode === 'friend'){
    html = `<div class="auth-logo" aria-hidden="true">⧗</div>` +
      head(mode === 'friend' ? 'Diventa amico di chi ti ha invitato' : 'Benvenuto in Cronoteca',
        mode === 'friend'
          ? 'Con un account confrontate ogni giorno i punteggi delle sfide.'
          : 'Con un account la raccolta, il passaporto e i punteggi ti seguono su ogni dispositivo, e sfidi gli amici nella classifica di oggi.') +
      `<div class="auth-actions">
        ${GOOGLE_LOGIN ? `<button type="button" class="auth-btn auth-google" data-auth="google">${googleIcon}<span>Continua con Google</span></button>
        <button type="button" class="auth-btn" data-auth="login">Accedi con email</button>`
          : `<button type="button" class="auth-btn auth-main" data-auth="login">Accedi con email</button>
        <button type="button" class="auth-btn" data-auth="signup">Crea un account</button>`}
        <button type="button" class="auth-guest" data-auth="guest">${mode === 'friend' ? 'Non ora' : 'Continua come ospite'}</button>
      </div>${msg}
      <p class="auth-fine">${mode === 'friend' ? '' : 'Da ospite tutto resta su questo telefono; puoi accedere quando vuoi dalle Impostazioni. '}<a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p>`;
  } else if (mode === 'login' || mode === 'signup'){
    const up = mode === 'signup';
    html = head(up ? 'Crea un account' : 'Accedi con email') +
      `<form class="auth-form" id="authForm" novalidate>
        ${up ? '<label class="auth-field"><span>Nome (lo vedono i tuoi amici)</span><input name="name" autocomplete="nickname" maxlength="40" required></label>' : ''}
        <label class="auth-field"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${escapeHtml(opts.email || '')}"></label>
        <label class="auth-field"><span>Password${up ? ' (almeno 6 caratteri)' : ''}</span><input name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="6" required></label>
        ${msg}
        <button type="submit" class="auth-btn auth-main">${up ? 'Crea l\'account' : 'Accedi'}</button>
      </form>
      <div class="auth-links">
        ${up ? '<button type="button" class="q-link" data-auth="login">Hai già un account? Accedi</button>'
             : '<button type="button" class="q-link" data-auth="signup">Non hai un account? Registrati</button><button type="button" class="q-link" data-auth="reset">Password dimenticata?</button>'}
        <button type="button" class="q-link" data-auth="back">Indietro</button>
      </div>`;
  } else if (mode === 'reset'){
    html = head('Nuova password', 'Ti mandiamo un\'email con il link per sceglierne una nuova.') +
      `<form class="auth-form" id="authForm" novalidate>
        <label class="auth-field"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${escapeHtml(opts.email || '')}"></label>
        ${msg}
        <button type="submit" class="auth-btn auth-main">Manda l'email</button>
      </form>
      <div class="auth-links"><button type="button" class="q-link" data-auth="login">Torna all'accesso</button></div>`;
  } else if (mode === 'logout'){
    html = head('Uscire dall\'account?', 'I dati restano nel tuo account. Su questo telefono puoi tenerli, per continuare da ospite, oppure toglierli.') +
      `<div class="auth-actions">
        <button type="button" class="auth-btn auth-main" data-auth="logout-keep">Esci e tieni i dati qui</button>
        <button type="button" class="auth-btn" data-auth="logout-clear">Esci e togli i dati da questo telefono</button>
        <button type="button" class="auth-guest" data-auth="close">Annulla</button>
      </div>${msg}`;
  } else if (mode === 'delete'){
    html = head('Eliminare l\'account?', 'Si cancellano per sempre i dati nell\'account, le amicizie e i punteggi nella classifica. Su questo telefono i dati restano, da ospite.') +
      `<div class="auth-actions">
        <button type="button" class="auth-btn auth-danger" data-auth="delete-yes">Elimina l'account</button>
        <button type="button" class="auth-guest" data-auth="close">Annulla</button>
      </div>${msg}`;
  }
  authBody.innerHTML = html;
  if (!authDialog.open) authDialog.showModal();
  const first = authBody.querySelector('input, .auth-main, .auth-btn');
  if (first) first.focus();
}
function authMessage(text, ok){
  const m = document.getElementById('authMsg');
  if (m){ m.textContent = text; m.classList.toggle('ok', !!ok); }
}
async function withCloud(){
  const c = cloud || (cloudReady && await cloudReady);
  if (!c) throw Object.assign(new Error('no cloud'), { code: 'auth/network-request-failed' });
  return c;
}
async function runAuth(btn, job){
  const buttons = authBody.querySelectorAll('button');
  buttons.forEach(b => { b.disabled = true; });
  authMessage('');
  try { await job(); }
  catch (e) { console.warn('Accesso non riuscito', e); authMessage(authErrorText(e)); }
  buttons.forEach(b => { b.disabled = false; });
}
authBody.addEventListener('click', (e) => {
  const b = e.target.closest('[data-auth]');
  if (!b) return;
  const what = b.dataset.auth;
  const email = (authBody.querySelector('input[name="email"]') || {}).value || '';
  if (what === 'guest'){
    if (authDialog.dataset.mode === 'welcome') setAccountState({ choice: 'guest' });
    pendingFriend = null;
    authDialog.close();
  } else if (what === 'close') authDialog.close();
  else if (what === 'back') openAuth(cloudUser ? 'welcome' : (accountState().choice ? 'welcome' : 'welcome'));
  else if (what === 'login' || what === 'signup' || what === 'reset') openAuth(what, { email });
  else if (what === 'google' && GOOGLE_LOGIN) runAuth(b, async () => { const c = await withCloud(); await c.signInGoogle(); });
  else if (what === 'logout-keep' || what === 'logout-clear') runAuth(b, async () => {
    if (accountState().dirty) await pushCloud();
    await cloud.signOut();
    setAccountState({ choice: 'guest', uid: null, dirty: false });
    if (what === 'logout-clear') clearLocalData();
    authDialog.close();
    showToast(what === 'logout-clear' ? 'Sei uscito: i dati sono nel tuo account' : 'Sei uscito dall\'account');
  });
  else if (what === 'delete-yes') runAuth(b, async () => {
    await cloud.deleteAccount();
    setAccountState({ choice: 'guest', uid: null, dirty: false });
    authDialog.close();
    showToast('Account eliminato');
  });
});
authBody.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const v = k => (form.elements[k] ? form.elements[k].value.trim() : '');
  const mode = authDialog.dataset.mode;
  const btn = form.querySelector('[type="submit"]');
  if (mode === 'signup' && !v('name')){ authMessage('Scrivi un nome.'); return; }
  if (!v('email')){ authMessage('Scrivi l\'email.'); return; }
  if (mode === 'reset') runAuth(btn, async () => {
    const c = await withCloud();
    await c.resetPassword(v('email'));
    authMessage('Fatto: controlla la posta (anche lo spam).', true);
  });
  else runAuth(btn, async () => {
    const c = await withCloud();
    if (mode === 'signup') await c.signUpEmail(v('name'), v('email'), form.elements.password.value);
    else await c.signInEmail(v('email'), form.elements.password.value);
  });
});

// uscendo si possono togliere i dati dal telefono: restano nell'account
function clearLocalData(){
  cloudApplying = true;
  saved.clear(); readIds.clear();
  passport = emptyPassport(); passportVisited.clear();
  quizStats = emptyQuizStats();
  persistSaved(); persistRead(); persistPassport(); persistQuizStats();
  cloudApplying = false;
  refreshAfterData();
}

// ---------- account nelle Impostazioni ----------
function renderAccount(){
  if (!CLOUD_CONFIG) return;
  if (!cloudUser){
    accountBody.innerHTML = `<p class="set-p">Stai usando Cronoteca da ospite: i dati restano su questo telefono. Con un account ti seguono su ogni dispositivo e puoi sfidare gli amici.</p>
      <div class="set-row"><button type="button" class="tool-btn" data-acc="login">Accedi o registrati</button></div>`;
    return;
  }
  const st = accountState();
  const when = st.syncedAt ? new Date(st.syncedAt).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) : '';
  const status = cloudError || (st.dirty ? 'Sincronizzazione in corso…' : when ? `Sincronizzato alle ${when}` : 'Sincronizzato');
  const name = cloudProfile ? cloudProfile.name : cloudUser.name;
  accountBody.innerHTML = `<div class="acc-who">
      <span class="acc-avatar" aria-hidden="true">${escapeHtml(name.slice(0, 1).toUpperCase())}</span>
      <div><p class="acc-name">${escapeHtml(name)}</p><p class="acc-mail">${escapeHtml(cloudUser.email)}</p></div>
    </div>
    <p class="set-p acc-sync" aria-live="polite">${escapeHtml(status)}</p>
    ${cloudProfile && cloudProfile.code ? `<p class="set-p">Il tuo codice amico: <b class="acc-code">${cloudProfile.code}</b></p>` : ''}
    <div class="set-row">
      <button type="button" class="tool-btn" data-acc="rename">Cambia nome</button>
      <button type="button" class="tool-btn" data-acc="logout">Esci</button>
    </div>
    <button type="button" class="q-link acc-delete" data-acc="delete">Elimina l'account</button>`;
}
accountBody.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acc]');
  if (!b) return;
  const what = b.dataset.acc;
  if (what === 'login') openAuth('welcome');
  else if (what === 'logout') openAuth('logout');
  else if (what === 'delete') openAuth('delete');
  else if (what === 'rename'){
    const now = cloudProfile ? cloudProfile.name : cloudUser.name;
    const name = (prompt(tr('Il nome che vedono i tuoi amici'), now) || '').trim().slice(0, 40);
    if (!name || name === now) return;
    try {
      await cloud.rename(name);
      if (cloudProfile) cloudProfile.name = name;
      renderAccount();
      pushCloud();
    } catch (err) { showToast('Nome non cambiato: riprova con la rete'); }
  }
});

// ---------- classifica di oggi, nella schermata dei giochi ----------
function boardHtmlShell(){
  return CLOUD_CONFIG ? '<section class="g-board" id="gBoard" aria-labelledby="gBoardH"></section>' : '';
}
async function refreshBoard(){
  const box = document.getElementById('gBoard');
  if (!box) return;
  const head = '<h3 class="g-board-h" id="gBoardH">Classifica di oggi con gli amici</h3>';
  if (!cloudUser){
    box.innerHTML = `${head}<p class="g-board-p">Accedi per confrontare ogni giorno i punteggi delle sfide con i tuoi amici.</p>
      <button type="button" class="tool-btn" data-board="login">Accedi o registrati</button>`;
    return;
  }
  const today = dateKey(new Date());
  box.innerHTML = `${head}<p class="g-board-p">Carico…</p>`;
  let rows;
  try { rows = await cloud.leaderboard(today); }
  catch (e) { box.innerHTML = `${head}<p class="g-board-p">La classifica non si carica: serve la rete.</p>`; return; }
  if (!document.getElementById('gBoard')) return;
  // i miei punteggi di oggi si vedono subito, anche prima che arrivino all'account
  const mine = todayScores()[today] || {};
  rows.forEach(r => { if (r.me) r.scores = Object.assign({}, r.scores, mine); });
  rows.forEach(r => { r.total = ['year', 'order', 'where', 'tf'].reduce((t, k) => t + (Number(r.scores[k]) || 0), 0); });
  rows.sort((a, b) => b.total - a.total || (a.me ? -1 : 1));
  const cell = v => Number.isFinite(Number(v)) && v !== undefined ? Number(v).toLocaleString(LOCALE) : '–';
  const friends = rows.length - 1;
  box.innerHTML = `${head}
    <table class="g-table">
      <thead><tr><th scope="col"><span class="sr-only">Posizione</span></th><th scope="col">Nome</th><th scope="col" title="Indovina l'anno">Anno</th><th scope="col" title="Metti in ordine">Ordine</th><th scope="col" title="Dove è successo?">Dove</th><th scope="col" title="Vero o falso?">V/F</th><th scope="col">Totale</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr${r.me ? ' class="me"' : ''}><td>${r.total ? i + 1 : ''}</td><th scope="row">${escapeHtml(r.name)}${r.me ? ' <small>(tu)</small>' : ''}</th><td>${cell(r.scores.year)}</td><td>${cell(r.scores.order)}</td><td>${cell(r.scores.where)}</td><td>${cell(r.scores.tf)}</td><td><b>${r.total.toLocaleString(LOCALE)}</b></td></tr>`).join('')}</tbody>
    </table>
    ${friends ? '' : '<p class="g-board-p">Ancora nessun amico: invita qualcuno con il link o il tuo codice.</p>'}
    <div class="g-row">
      <button type="button" class="tool-btn" data-board="invite">Invita un amico</button>
      <button type="button" class="q-link" data-board="code">Aggiungi con un codice</button>
    </div>
    ${cloudProfile && cloudProfile.code ? `<p class="g-board-p g-code">Il tuo codice: <b>${cloudProfile.code}</b></p>` : ''}`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-board]');
  if (!b) return;
  const what = b.dataset.board;
  if (what === 'login') openAuth('welcome');
  else if (what === 'code'){
    const code = (prompt(tr('Il codice del tuo amico (6 lettere e numeri)')) || '').trim();
    if (code) addFriendCode(code);
  } else if (what === 'invite' && cloudProfile && cloudProfile.code){
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('amico', cloudProfile.code);
    const text = EN ? `Let's challenge each other every day on Cronoteca: this link makes us friends (code ${cloudProfile.code})`
      : `Sfidiamoci ogni giorno su Cronoteca: con questo link diventiamo amici (codice ${cloudProfile.code})`;
    try {
      if (navigator.share) await navigator.share({ title: 'Cronoteca', text, url: url.href });
      else { await navigator.clipboard.writeText(text + '\n' + url.href); showToast('Invito copiato: mandalo al tuo amico'); }
    } catch (err) { if (err && err.name !== 'AbortError') showToast(`Il tuo codice è ${cloudProfile.code}`, 4000); }
  }
});
async function addFriendCode(code){
  if (!CLOUD_CONFIG) return;
  if (!cloudUser){ pendingFriend = code; openAuth('friend'); return; }
  try {
    const r = await cloud.addFriend(code);
    const msg = { added: `Ora tu e ${r.name} siete amici`, already: `Tu e ${r.name} siete già amici`, self: 'Questo è il tuo codice', unknown: 'Codice amico non trovato', full: 'Hai già il numero massimo di amici' }[r.status];
    showToast(msg, 3000);
    refreshBoard();
  } catch (e) { console.warn('Amico non aggiunto', e); showToast('Amico non aggiunto: serve la rete'); }
}

(async function init(){
  wikiQueue = buildWikiQueue();

  if (location.protocol === 'file:'){
    // da file:// molti browser bloccano le richieste verso altri domini per motivi di sicurezza:
    // niente tentativi falliti silenziosi, meglio dirlo chiaramente da subito.
    wikiEnabled = false;
    setTimeout(() => showToast('Wikipedia extra richiede di aprire la pagina da un indirizzo web (non da file locale)'), 900);
  }

  loadSaved();
  loadRead();
  updateCounter();
  const todayReady = loadToday(); // in parallelo con facts.json

  try {
    const seeds = await loadSeedFacts();
    ALL_SEEDS = seeds;
    refreshSavedFromSeeds(seeds);
    const fresh = seeds.filter(f => !readIds.has(f.id));
    const seen = seeds.filter(f => readIds.has(f.id));
    seen.forEach(f => { f.seen = true; });
    FACTS = interleaveByEra(fresh);
    setTodayFacts();
    if (!wikiEnabled || fresh.length < BATCH_SIZE){
      // senza Wikipedia, o con quasi tutto già letto, le già lette seguono subito le nuove
      // (altrimenti si resterebbe con lo schermo vuoto ad aspettare Wikipedia)
      FACTS = FACTS.concat(interleaveByEra(seen));
    } else {
      SEEN_FACTS = interleaveByEra(seen);
    }
  } catch (e) {
    console.error('Impossibile caricare facts.json', e);
    // senza l'archivio locale si prova comunque con Wikipedia
    if (wikiEnabled){
      wikiFetchInFlight = true;
      await topUpFromWikipedia(BATCH_SIZE * 4, null);
      wikiFetchInFlight = false;
    }
    if (!FACTS.length){
      showLoadError();
      return;
    }
  }
  renderNextBatch();
  await showSharedFact();
  openFromAddress();
  showTodaySlide(); // le curiosità dell'archivio con la data di oggi non aspettano Wikipedia
  todayReady.then(showTodaySlide);
  requestAnimationFrame(() => { firstSlideShown = true; });
  // l'account (Firebase, circa 120 KB) dopo il primo disegno, per non rubare rete alla prima scheda
  requestAnimationFrame(() => setTimeout(initCloud, 0));
  initUpdateCheck();

  if ('serviceWorker' in navigator){
    navigator.serviceWorker.register('sw.js').catch(() => {
      // non blocca l'app: continua a funzionare, solo senza le funzionalità offline avanzate
    });
  }
  // promemoria e widget (nel service worker) parlano la stessa lingua dell'app
  if (window.caches) caches.open('cronoteca-stato').then(c => c.put('./lingua', new Response(LANG))).catch(() => {});
})();
