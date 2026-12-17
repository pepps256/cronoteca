// js/share.js — Condivisione come immagine e glossario.
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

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
  await loadMapLand(); // le coste della carta dietro alla curiosità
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
