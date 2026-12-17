// Disegna c/<id>/og.jpg, l'immagine di ogni pagina-curiosità (800×420): la scena della
// scheda come nell'app, con epoca, anno e titolo. Va lanciato dopo scripts/make_pages.py:
//   node scripts/make_page_images.js          rifà solo le immagini delle curiosità cambiate
//   node scripts/make_page_images.js --all    le rifà tutte
// Quale versione di ogni curiosità è già disegnata sta in c/images.json (id → hash, lo
// stesso del meta cronoteca:hash della pagina).
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
const W = 800, H = 420;
const doneFile = path.join(root, 'c', 'images.json');

(async () => {
  const all = process.argv.includes('--all');
  const done = !all && fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : {};
  // le pagine da illustrare, con il loro hash
  const todo = [];
  const hashes = {};
  for (const id of fs.readdirSync(path.join(root, 'c'))){
    const page = path.join(root, 'c', id, 'index.html');
    if (!fs.existsSync(page)) continue;
    const m = fs.readFileSync(page, 'utf8').match(/<meta name="cronoteca:hash" content="([^"]+)">/);
    if (!m) continue;
    hashes[id] = m[1];
    if (done[id] !== m[1] || !fs.existsSync(path.join(root, 'c', id, 'og.jpg'))) todo.push(id);
  }
  if (!todo.length){ console.log('immagini già aggiornate'); return; }

  const browser = await chromium.launch();
  // sempre in italiano, e da ospite: senza la finestra di benvenuto dell'account sopra la scena
  const page = await browser.newPage({ viewport: { width: W, height: H }, colorScheme: 'dark', locale: 'it-IT' });
  await page.addInitScript(() => localStorage.setItem('cronoteca-account-v1', JSON.stringify({ choice: 'guest' })));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'cronoteca.local') return route.abort();
    const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
  await page.goto('http://cronoteca.local/index.html');
  await page.locator('#feed .slide .save').first().waitFor();
  await page.addStyleTag({ content: `
    #og{ position:fixed; inset:0; z-index:9999; background:#0D0B12; overflow:hidden; }
    #og .og-scene{ position:absolute; inset:0; }
    #og .og-scene svg{ position:absolute; inset:0; width:100%; height:100%; }
    #og .og-scene *{ animation:none !important; }
    #og .og-shade{ position:absolute; inset:0; background:linear-gradient(to bottom, rgba(13,11,18,0.6), rgba(13,11,18,0) 26%, rgba(13,11,18,0) 30%, rgba(13,11,18,0.8) 62%, #0D0B12 96%); }
    #og .og-text{ position:absolute; left:44px; right:44px; bottom:34px; color:#F4ECDD; }
    #og .og-when{ margin:0 0 6px; font-family:'IBM Plex Mono', monospace; font-weight:600; font-size:20px; letter-spacing:0.05em; text-transform:uppercase; color:var(--c); }
    #og .og-title{ margin:0; font-family:'Fraunces', serif; font-weight:700; font-size:46px; line-height:1.08; letter-spacing:-0.01em; }
    #og .og-title.long{ font-size:38px; }
    #og .og-brand{ position:absolute; top:26px; left:44px; margin:0; display:flex; align-items:center; gap:10px;
      font-family:'Fraunces', serif; font-weight:700; font-size:26px; color:#F4ECDD; text-shadow:0 1px 8px rgba(0,0,0,0.6); }
    #og .og-brand svg{ width:24px; height:24px; color:#E9B95B; }` });

  let n = 0;
  for (const id of todo){
    await page.evaluate(id => {
      const f = ALL_SEEDS.find(x => x.id === id);
      let box = document.getElementById('og');
      if (!box){ box = document.createElement('div'); box.id = 'og'; document.body.appendChild(box); }
      box.style.setProperty('--c', ERA_COLORS[f.era]);
      const when = [ERA_LABELS[f.era], f.year].join(' · ');
      box.innerHTML = `<div class="og-scene">${sceneSvg(f)}</div><div class="og-shade"></div>
        <p class="og-brand">${document.querySelector('.brand svg').outerHTML}Cronoteca</p>
        <div class="og-text"><p class="og-when"></p><h1 class="og-title${f.title.length > 34 ? ' long' : ''}"></h1></div>`;
      box.querySelector('.og-when').textContent = when;
      box.querySelector('.og-title').textContent = f.title;
      return document.fonts.ready;
    }, id);
    await page.screenshot({ path: path.join(root, 'c', id, 'og.jpg'), type: 'jpeg', quality: 72, clip: { x: 0, y: 0, width: W, height: H } });
    done[id] = hashes[id];
    if (++n % 50 === 0) console.log(`${n}/${todo.length}`);
  }
  await browser.close();
  // tiene solo le curiosità che hanno ancora una pagina
  const out = {};
  for (const id of Object.keys(hashes).sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))) if (done[id]) out[id] = done[id];
  fs.writeFileSync(doneFile, JSON.stringify(out, null, 0).replace(/,"/g, ',\n"') + '\n');
  console.log(`${n} immagini disegnate`);
})();
