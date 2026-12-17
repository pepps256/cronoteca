// js/feed.js — Il feed delle schede: carta antica dietro ogni curiosità, disegno delle schede, filtri, scheda condivisa, «Oggi nella storia», barra laterale.
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

// ---------- scene: la carta antica del luogo ----------
// Dietro ogni curiosità c'è una carta nautica d'epoca centrata sul luogo dove è successa
// (il campo "place" di facts.json): coste vere da map/world.svg con le linee d'acqua, reticolo,
// rosa dei venti con le sue lossodromie e un cartiglio col nome. Le curiosità senza luogo
// hanno un planisfero. I dettagli (dove sta la rosa, la navicella) vengono da un numero
// casuale ricavato dall'id, così la stessa scheda ha sempre la stessa carta.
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

// colori della carta: mare, terra, inchiostro, rosso delle rubriche, cartiglio, ombra ai bordi
const SCENE_INKS = {
  light: { sea: '#DCD1B2', land: '#EBDCB6', ink: '#4A3424', red: '#8E2F25', label: '#F4EAD0', edge: '#5A3A1A' },
  dark:  { sea: '#1C2230', land: '#3B3428', ink: '#D9C9A3', red: '#D07A5E', label: '#2A2419', edge: '#000000' }
};
// il luogo sta qui, nella parte di scena che il testo della scheda non copre
const SCENE_PIN = [200, 190];

let sceneCounter = 0;
let sceneLand = null; // le terre di world.svg, spezzate in isole col loro riquadro
function sceneLandParts(){
  if (sceneLand || !mapLandD) return sceneLand;
  sceneLand = mapLandD.split(/(?=M)/).map(d => {
    const n = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < n.length; i += 2){
      if (n[i] < x0) x0 = n[i]; if (n[i] > x1) x1 = n[i];
      if (n[i + 1] < y0) y0 = n[i + 1]; if (n[i + 1] > y1) y1 = n[i + 1];
    }
    return { d, x0, x1, y0, y1 };
  });
  return sceneLand;
}
// finché world.svg non è arrivato le carte restano senza coste: appena c'è si ridisegnano
let sceneLandWaiting = false;
function sceneWaitLand(){
  if (sceneLandWaiting) return;
  sceneLandWaiting = true;
  loadMapLand().then(d => {
    sceneLandWaiting = false;
    if (!d) return;
    document.querySelectorAll('.slide .scene').forEach(box => {
      const svg = box.firstElementChild;
      const fact = svg && svg.dataset.land === '0' && findFact(box.dataset.id);
      if (fact) box.innerHTML = sceneSvg(fact);
    });
  });
}

const f1 = n => Math.round(n * 10) / 10;

function sceneSvg(fact, opts = {}){
  const rnd = seededRandom(hashString(fact.id || fact.title || 'x'));
  const mode = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const C = SCENE_INKS[mode];
  const uid = 's' + (++sceneCounter);
  const accent = ERA_COLORS[fact.era] || C.red;
  const pl = fact.place && Number.isFinite(fact.place.lat) && Number.isFinite(fact.place.lon) ? fact.place : null;
  // senza luogo: un planisfero; col luogo: una carta regionale larga circa 44 gradi
  const lat0 = pl ? pl.lat : 28, lon0 = pl ? pl.lon : 15;
  const span = pl ? 44 : 150;
  const k = 400 / span, ky = k / Math.cos(Math.min(70, Math.abs(lat0)) * Math.PI / 180) * 0.82;
  const [px, py] = pl ? SCENE_PIN : [200, 230];
  const wx = lon0 + 180, wy = 90 - lat0;
  const tx = px - wx * k, ty = py - wy * ky;
  const vx0 = (0 - tx) / k - 1, vx1 = (400 - tx) / k + 1, vy0 = (0 - ty) / ky - 1, vy1 = (600 - ty) / ky + 1;
  const parts = sceneLandParts();
  if (!parts) sceneWaitLand();
  const land = parts ? parts.filter(p => p.x1 > vx0 && p.x0 < vx1 && p.y1 > vy0 && p.y0 < vy1).map(p => p.d).join('') : '';
  const T = `matrix(${k.toFixed(4)} 0 0 ${ky.toFixed(4)} ${tx.toFixed(2)} ${ty.toFixed(2)})`;

  // lossodromie: sedici rotte che partono dalla rosa dei venti
  const rx = rnd() < 0.5 ? 316 : 84, ry = 128 + rnd() * 24;
  let far = `<rect width="400" height="600" fill="${C.sea}"/>`;
  for (let i = 0; i < 16; i++){
    const a = i / 16 * Math.PI * 2;
    far += `<path d="M${f1(rx)} ${f1(ry)}L${f1(rx + Math.cos(a) * 720)} ${f1(ry + Math.sin(a) * 720)}" stroke="${i % 4 ? C.ink : C.red}" stroke-width="${i % 4 ? 0.5 : 0.8}" opacity="0.4"/>`;
  }

  // le coste con le linee d'acqua concentriche, come sulle carte antiche
  let mid = '', defs = '';
  if (land){
    defs = `<path id="${uid}l" d="${land}" transform="${T}" vector-effect="non-scaling-stroke"/>`;
    mid += `<g fill="none" stroke="${C.ink}" stroke-linejoin="round">` +
      [[14, 0.1], [9, 0.14], [5, 0.2]].map(([w, o]) => `<use href="#${uid}l" stroke-width="${w}" stroke-opacity="${o}"/>`).join('') +
      `</g><use href="#${uid}l" fill="${C.land}" stroke="${C.ink}" stroke-width="1.3" stroke-linejoin="round"/>`;
  }
  const labels = opts.labels !== false; // nelle miniature le scritte non si leggerebbero
  // reticolo di meridiani e paralleli ogni 5 gradi (ogni 30 sul planisfero)
  const step = pl ? 5 : 30;
  for (let lon = Math.ceil((vx0 - 180) / step) * step; lon < vx1 - 180; lon += step){
    const x = f1((lon + 180) * k + tx);
    mid += `<path d="M${x} 0V600" stroke="${C.ink}" stroke-width="0.5" stroke-dasharray="2 4" opacity="0.5"/>`;
  }
  for (let lat = Math.floor((90 - vy0) / step) * step; lat > 90 - vy1; lat -= step){
    const y = f1((90 - lat) * ky + ty);
    if (y < 0 || y > 600) continue;
    mid += `<path d="M0 ${y}H400" stroke="${C.ink}" stroke-width="0.5" stroke-dasharray="2 4" opacity="0.5"/>`;
    if (labels) mid += `<text aria-hidden="true" x="6" y="${f1(y - 3)}" font-family="IBM Plex Mono, monospace" font-size="8" fill="${C.ink}" opacity="0.7">${Math.abs(lat)}°${lat > 0 ? 'N' : lat < 0 ? 'S' : ''}</text>`;
  }
  // il luogo: punto, anello che pulsa e cartiglio col nome
  const name = !labels ? '' : pl ? pl.name.replace(/\s*\(.*\)/, '') : (ERA_LABELS[fact.era] || '');
  if (pl){
    mid += `<circle class="glow-win" cx="${px}" cy="${py}" r="16" fill="none" stroke="${accent}" stroke-width="1.8" stroke-dasharray="4 3"/>`;
    mid += `<circle cx="${px}" cy="${py}" r="4.5" fill="${accent}" stroke="${C.ink}" stroke-width="1.2"/>`;
  }
  let near = '';
  if (name){
    const tw = Math.min(360, name.length * 5.9 + 22), lx = Math.min(390 - tw, Math.max(10, px - tw / 2)), ly = pl ? py + 28 : 64;
    near += `<path d="M${f1(lx)} ${ly}h${f1(tw)}l-6 10l6 10h${f1(-tw)}l6 -10Z" fill="${C.label}" stroke="${C.ink}" stroke-width="1"/>`;
    near += `<text aria-hidden="true" x="${f1(lx + tw / 2)}" y="${ly + 14}" text-anchor="middle" font-family="Lora, Georgia, serif" font-style="italic" font-weight="500" font-size="10.5" fill="${C.ink}">${escapeHtml(name)}</text>`;
  }
  // rosa dei venti
  near += `<g transform="translate(${f1(rx)} ${f1(ry)}) scale(0.6)"><circle r="30" fill="${C.sea}" stroke="${C.ink}" stroke-width="1"/><circle r="24" fill="none" stroke="${C.ink}" stroke-width="0.6"/>`;
  for (let i = 0; i < 8; i++){
    const L = i % 2 ? 20 : 34, w = i % 2 ? 4 : 6;
    near += `<path d="M0 ${-L}L${w} 0L0 0Z" fill="${C.ink}" transform="rotate(${i * 45})"/><path d="M0 ${-L}L${-w} 0L0 0Z" fill="${i % 2 ? C.sea : C.red}" stroke="${C.ink}" stroke-width="0.6" transform="rotate(${i * 45})"/>`;
  }
  if (labels) near += `<text aria-hidden="true" y="-38" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="11" fill="${C.ink}">N</text>`;
  near += '</g>';
  // una navicella dalla parte opposta della rosa
  const sx = rx > 200 ? 60 + rnd() * 50 : 290 + rnd() * 50, sy = 120 + rnd() * 40;
  near += `<g class="bob"><g transform="translate(${f1(sx)} ${f1(sy)}) scale(0.62)" fill="${C.ink}" opacity="0.8"><path d="M-16 0h32l-6 8h-20z"/><path d="M0 0v-24" stroke="${C.ink}" stroke-width="1.5"/><path d="M-12 -22q12 4 24 0l-2 18q-10 3 -20 0z" fill="${C.label}" stroke="${C.ink}" stroke-width="1"/></g></g>`;

  return `<svg class="scene-svg" viewBox="0 0 400 600" preserveAspectRatio="${opts.align || 'xMidYMid slice'}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" data-theme="${mode}" data-land="${land ? 1 : 0}">
<defs>${defs}<radialGradient id="${uid}v" cx="0.5" cy="0.35" r="0.75"><stop offset="0.55" stop-color="${C.edge}" stop-opacity="0"/><stop offset="1" stop-color="${C.edge}" stop-opacity="${mode === 'light' ? 0.35 : 0.55}"/></radialGradient></defs>
<g class="l-far">${far}</g>
<g class="l-mid">${mid}</g>
<g class="l-near">${near}</g>
<rect width="400" height="600" fill="url(#${uid}v)"/>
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
    <div class="scene" data-id="${fact.id}"></div>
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
