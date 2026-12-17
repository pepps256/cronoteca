// js/core.js — Lingua, dati delle curiosità, curiosità già lette, Wikipedia «accadde oggi», anni come numeri.
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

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

// stato dell'account (vedi js/account.js): qui perché i salvataggi lo usano subito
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
// del tempo e le curiosità collegate serve un numero (negativo prima di Cristo). Stessa logica di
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
