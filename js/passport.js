// js/passport.js — Passaporto del viaggiatore, giorni di viaggio, statistiche dei giochi, il tuo mese nella storia.
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

// ---------- passaporto del viaggiatore ----------
// Ogni curiosità visitata (aprendone la scheda) lascia un timbro: uno per epoca e uno per tema,
// che sale di livello a 10 e 25 curiosità visitate. Si contano anche i passaggi da una scheda a
// un'altra collegata e qualche traguardo. Tutto resta sul telefono (o nell'account).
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
// ---------- i giorni nella storia ----------
// Per i traguardi a tempo e il riepilogo del mese: per ogni giorno in cui si è usata l'app,
// t = schede aperte, n = curiosità nuove, e = epoche visitate, g = partite,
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
  // p.journeys conta le schede aperte; maxChain e maxLeap i passaggi da una scheda a una collegata
  { id: 'primo', name: 'Prima scheda', desc: 'Apri la scheda della tua prima curiosità', goal: 1, value: p => p.journeys },
  { id: 'abituale', name: 'Lettore abituale', desc: 'Apri 10 schede', goal: 10, value: p => p.journeys },
  { id: 'catena', name: 'Di curiosità in curiosità', desc: 'Passa 5 volte di fila da una scheda a una curiosità collegata', goal: 5, value: p => p.maxChain },
  { id: 'mille', name: 'Un salto di mille anni', desc: 'Da una scheda passa a una curiosità lontana almeno 1.000 anni', goal: 1000, value: p => p.maxLeap, unit: 'anni' },
  { id: 'tremila', name: 'Tremila anni in un balzo', desc: 'Da una scheda passa a una curiosità lontana almeno 3.000 anni', goal: 3000, value: p => p.maxLeap, unit: 'anni' },
  { id: 'remoto', name: 'Prima del ferro', desc: 'Visita una curiosità più antica del 1000 a.C.', goal: 1, value: p => (p.oldest !== null && p.oldest <= -1000 ? 1 : 0) },
  { id: 'epoche', name: 'Tutte le epoche', desc: 'Visita almeno una curiosità di ognuna delle 5 epoche', goal: 5, value: p => Object.keys(p.eras).length },
  { id: 'temi', name: 'Mille interessi', desc: 'Visita almeno una curiosità di ognuno degli 11 temi', goal: Object.keys(THEME_LABELS).length, value: p => Object.keys(p.themes).length },
  { id: 'cinquanta', name: 'Cinquanta tappe', desc: 'Visita 50 curiosità diverse', goal: 50, value: () => passportVisited.size },
  { id: 'occhio', name: 'Occhio per le date', desc: 'Centra l\'anno giusto in «Indovina l\'anno»', goal: 1, value: () => quizStats.exact },
  { id: 'provetto', name: 'Storico provetto', desc: 'Fai almeno 4000 punti in una partita di «Indovina l\'anno»', goal: 4000, value: () => quizStats.best, unit: 'punti' },
  { id: 'costante', name: 'Tre giorni di fila', desc: 'Completa la sfida di oggi per tre giorni di seguito', goal: 3, value: () => quizStats.bestStreak },
  { id: 'percorso', name: 'Sulla strada giusta', desc: 'Completa un percorso a tema', goal: 1, value: p => p.paths.length },
  { id: 'percorsi', name: 'Tutti i percorsi', desc: `Completa tutti i ${PATHS.length} percorsi a tema`, goal: PATHS.length, value: p => p.paths.length },
  // traguardi a tempo: vengono dai giorni nella storia (passport.days)
  { id: 'settimana', name: 'Sette giorni di fila', desc: 'Visita una curiosità o gioca per 7 giorni di seguito', goal: 7, value: () => dayStreaks().best, unit: 'giorni' },
  { id: 'mese', name: 'Un mese nella storia', desc: 'Visita una curiosità o gioca per 30 giorni di seguito', goal: 30, value: () => dayStreaks().best, unit: 'giorni' },
  { id: 'giro', name: 'Il giro del tempo', desc: 'Visita curiosità di tutte e 5 le epoche nell\'arco di una settimana', goal: 5, value: () => erasInAWeek() },
  { id: 'poker', name: 'Poker di sfide', desc: 'Completa le quattro sfide di oggi nello stesso giorno', goal: 4, value: () => dailiesInADay() },
  { id: 'infallibile', name: 'Infallibile', desc: 'Rispondi giusto a tutte e dieci le affermazioni di «Vero o falso?»', goal: 1, value: () => (quizStats.tfBest >= 5000 ? 1 : 0) }
];
localizeTable(ACHIEVEMENTS, ['name', 'desc']);
function achievementDone(a){ return a.value(passport) >= a.goal; }

function stampLevel(n){ return STAMP_LEVELS.filter(t => n >= t).length; }

// registra un arrivo: chain è il numero di passaggi già fatti da una scheda a una collegata (0 all'apertura)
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

// la prossima curiosità suggerita: un'epoca mai vista, poi un tema mai visto, poi qualcosa di nuovo
function passportSuggestion(){
  const pool = ALL_SEEDS.length ? ALL_SEEDS : FACTS;
  const fresh = pool.filter(f => !passportVisited.has(f.id));
  const eras = Object.keys(ERA_LABELS).filter(e => !passport.eras[e]);
  if (eras.length){
    const era = eras[Math.floor(Math.random() * eras.length)];
    const list = fresh.filter(f => f.era === era);
    if (list.length) return { fact: list[Math.floor(Math.random() * list.length)], label: `Scopri un'epoca mai visitata: ${ERA_LABELS[era]}` };
  }
  const themes = Object.keys(THEME_LABELS).filter(t => !passport.themes[t]);
  if (themes.length){
    const t = themes[Math.floor(Math.random() * themes.length)];
    const list = fresh.filter(f => (f.themes || []).includes(t));
    if (list.length) return { fact: list[Math.floor(Math.random() * list.length)], label: `Scopri un tema mai visitato: ${THEME_SHORT[t] || t}` };
  }
  const list = fresh.length ? fresh : pool;
  if (!list.length) return null;
  return { fact: list[Math.floor(Math.random() * list.length)], label: 'Scopri una curiosità mai vista' };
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
// Nel passaporto: schede aperte, curiosità nuove, giorni, partite e sfide del mese, con l'epoca più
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
  // i contatori a zero non si mostrano: il mese racconta quello che si è fatto
  const stat = (n, one, many) => n ? `<li><span class="pp-num">${formatCount(n)}</span><span class="pp-lbl">${n === 1 ? one : many}</span></li>` : '';
  return `<section class="pp-month">
    <h3 class="pp-h">Il tuo ${escapeHtml(m.month)} nella storia</h3>
    <ul class="pp-stats">
      ${stat(m.days, 'giorno con Cronoteca', 'giorni con Cronoteca')}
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
  const text = EN ? `My ${m.month} on Cronoteca: ${m.days} ${m.days === 1 ? 'day' : 'days'} in history, ` +
    `${m.fresh} new ${m.fresh === 1 ? 'curiosity' : 'curiosities'}, ${m.games} ${m.games === 1 ? 'game' : 'games'}` +
    `${m.era ? ` and a soft spot for the ${ERA_LABELS[m.era]}` : ''}.` :
    `Il mio ${m.month} su Cronoteca: ${m.days} ${m.days === 1 ? 'giorno' : 'giorni'} nella storia, ` +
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
  const fresh = passportVisited.size === 0;
  passportSub.textContent = p.since && !fresh
    ? 'Con Cronoteca dal ' + new Date(p.since + 'T12:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })
    : 'Ancora nessuna curiosità visitata';
  const stat = (n, lbl) => `<li><span class="pp-num">${n}</span><span class="pp-lbl">${lbl}</span></li>`;
  const sug = passportSuggestion();
  const eraKeys = Object.keys(ERA_LABELS);
  const themeKeys = Object.keys(THEME_LABELS);
  const goalsDone = ACHIEVEMENTS.filter(achievementDone).length;
  const stamps = eraKeys.filter(k => p.eras[k]).length + themeKeys.filter(k => p.themes[k]).length;
  const streak = dayStreaks().current;
  passportBody.innerHTML = `
    ${fresh
      // all'inizio niente numeri a zero: solo cosa si raccoglie e come
      ? `<section class="pp-start">
          <h3 class="pp-h">Il tuo passaporto è nuovo</h3>
          <p>Apri la scheda di una curiosità e leggila: ogni curiosità visitata lascia un timbro per la sua epoca e uno per ogni tema, e strada facendo si sbloccano i traguardi qui sotto.</p>
        </section>`
      : `<ul class="pp-stats">
      ${stat(formatCount(passportVisited.size), passportVisited.size === 1 ? 'curiosità visitata' : 'curiosità visitate')}
      ${stat(formatCount(stamps), stamps === 1 ? 'timbro' : 'timbri')}
      ${p.paths.length ? stat(formatCount(p.paths.length), p.paths.length === 1 ? 'percorso completato' : 'percorsi completati') : ''}
      ${streak ? stat(formatCount(streak), streak === 1 ? 'giorno di fila' : 'giorni di fila') : ''}
    </ul>`}
    ${sug ? `<button type="button" class="pp-go" data-id="${escapeHtml(sug.fact.id)}">${openIcon}<span>${escapeHtml(fresh ? 'Apri la tua prima curiosità' : sug.label)}</span></button>` : ''}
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
