// js/games.js — I giochi: indovina l'anno, «Metti in ordine», sfida un amico, «Dove è successo?», «Vero o falso?».
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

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
  // «'68» sì, ma non le percentuali come «l'88%»
  "['’]\\d{2}\\b(?!\\s?%)"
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
  "['’]\\d{2}s?\\b(?!\\s?%)",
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
// gli aggettivi che non somigliano al nome del luogo («fiorentino» per Firenze)
const PLACE_ADJ = { Firenze: 'fiorentin', Florence: 'florentin', Londra: 'londines', Napoli: 'napoletan',
  Naples: 'neapolitan', Venice: 'venetian' };
// il testo con il nome del luogo coperto («Venezia», ma anche «veneziani»)
function placeMaskRe(place){
  const words = place.name.split(/[\s,()'’.\-]+/).filter(w => w.length >= 4 && !WHERE_COMMON.has(w.toLowerCase()));
  if (!words.length) return null;
  const parts = words.map(w => {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return /[aeiou]$/i.test(w) && w.length >= 4 ? esc.slice(0, -1) + '\\p{L}{0,4}' : esc + '\\p{L}{0,3}';
  });
  words.forEach(w => { if (PLACE_ADJ[w]) parts.push(PLACE_ADJ[w] + '\\p{L}{0,3}'); });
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
