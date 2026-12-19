// js/explore.js — Esplora (linea del tempo, percorsi, mappa), backup, ricerca, cronologia, avviso di nuova versione.
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

// ---------- esplora: linea del tempo e percorsi a tema ----------
// La linea del tempo mette in fila tutte le curiosità di facts.json, dalla più antica a oggi,
// raggruppate per millennio, secolo o decennio; in alto una barra con un puntino per
// curiosità si trascina per saltare a un anno. I percorsi sono itinerari già tracciati,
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
    <button type="button" class="tool-btn path-go" data-path="${p.id}">${openIcon}${label}</button>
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
  // chiudendo una scheda la lista resta dov'era, aggiornando solo i segni di visita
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

// la cartina piccola della scheda: la zona intorno al luogo, con lo spillo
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
const searchIdeas = document.getElementById('searchIdeas');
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
// Si segna una curiosità quando se ne apre la scheda (anche passando da un'altra collegata). Resta sul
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

// ---------- idee per la ricerca vuota ----------
// Prima di scrivere: i luoghi con più curiosità, i temi e una curiosità a caso (tra quelle non
// ancora lette, se ce ne sono), così la pagina non è mai vuota.
const SEARCH_IDEA_PLACES = 10;
function topPlaces(pool){
  const by = new Map();
  pool.forEach(f => {
    if (!f.place) return;
    const p = by.get(f.place.name) || { name: f.place.name, n: 0, eras: {} };
    p.n++;
    p.eras[f.era] = (p.eras[f.era] || 0) + 1;
    by.set(f.place.name, p);
  });
  return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, SEARCH_IDEA_PLACES)
    .map(p => Object.assign(p, { era: Object.entries(p.eras).sort((a, b) => b[1] - a[1])[0][0] }));
}
function renderSearchIdeas(pool){
  const places = topPlaces(pool);
  searchIdeas.innerHTML = `
    <h2 class="search-recent-h">Qualche idea</h2>
    <button type="button" class="tool-btn si-random">${openIcon}Una curiosità a caso</button>
    ${places.length ? `<p class="si-k">Luoghi con più curiosità</p>
    <ul class="map-places si-list">${places.map(p => `<li><button type="button" class="map-place" data-q="${escapeHtml(p.name)}" style="--c:${ERA_COLORS[p.era]}">${escapeHtml(p.name)} <span class="map-place-c">${p.n}</span></button></li>`).join('')}</ul>` : ''}
    <p class="si-k">Temi</p>
    <ul class="map-places si-list">${Object.entries(THEME_LABELS).map(([k, v]) => `<li><button type="button" class="map-place si-theme" data-theme="${k}" style="--c:var(--gold)">${escapeHtml(v)}</button></li>`).join('')}</ul>`;
}
searchIdeas.addEventListener('click', (e) => {
  const place = e.target.closest('[data-q]');
  if (place){ searchInput.value = place.dataset.q; runSearch(); return; }
  const theme = e.target.closest('.si-theme');
  if (theme){
    searchTheme.value = theme.dataset.theme;
    searchTheme.classList.add('on');
    runSearch();
    return;
  }
  const random = e.target.closest('.si-random');
  if (random){
    const pool = searchPool().filter(f => f.source !== 'wikipedia');
    const fresh = pool.filter(f => !readIds.has(f.id));
    const list = fresh.length ? fresh : pool;
    if (list.length) openJourney(list[Math.floor(Math.random() * list.length)].id, random);
  }
});

function runSearch(){
  const q = normalizeText(searchInput.value.trim());
  searchList.innerHTML = '';
  searchRecentHead.hidden = true;
  searchIdeas.hidden = true;
  const pool = searchPool();
  if (!q && !searchFiltersOn()){
    const recent = loadHistory().map(id => findFact(id)).filter(Boolean);
    searchStatus.textContent = `Cerca tra ${pool.length} curiosità`;
    renderSearchIdeas(pool);
    searchIdeas.hidden = false;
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
