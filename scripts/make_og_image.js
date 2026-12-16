// Rigenera icons/og-image.png, l'anteprima che compare quando si condivide un link
// all'app (WhatsApp, Telegram, social): node scripts/make_og_image.js (dopo `npm ci`)
// Tre scene disegnate dall'app stessa, di tre epoche, con il nome e una frase.
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
// le scene da mostrare, da sinistra a destra (id di facts.json)
const SCENES = ['f-1', 'f-36', 'f-99'];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'dark' });
  // i file dell'app serviti dal disco, senza server e senza rete
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'cronoteca.local') return route.abort();
    const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
  await page.goto('http://cronoteca.local/index.html');
  await page.locator('#feed .slide .save').first().waitFor();
  await page.evaluate(async ids => {
    const facts = ids.map(id => ALL_SEEDS.find(f => f.id === id));
    const TIMES = ['tramonto', 'giorno', 'notte'];
    const box = document.createElement('div');
    box.id = 'og';
    box.innerHTML = `
      <div class="og-scenes">${facts.map((f, i) => `<div class="og-scene">${sceneSvg(f, { time: TIMES[i] })}</div>`).join('')}</div>
      <div class="og-shade"></div>
      <div class="og-text">
        <p class="og-brand">${document.querySelector('.brand svg').outerHTML}Cronoteca</p>
        <p class="og-line">Curiosità storiche illustrate.<br>Ogni scheda è un viaggio nel tempo.</p>
      </div>`;
    const style = document.createElement('style');
    style.textContent = `
      #og{ position:fixed; inset:0; z-index:9999; background:#0D0B12; overflow:hidden; }
      .og-scenes{ position:absolute; inset:0; display:flex; gap:6px; background:#0D0B12; }
      .og-scene{ flex:1; position:relative; overflow:hidden; }
      .og-scene svg{ position:absolute; inset:0; width:100%; height:100%; }
      .og-scene *{ animation:none !important; }
      .og-shade{ position:absolute; inset:0; background:linear-gradient(to bottom, rgba(13,11,18,0) 30%, rgba(13,11,18,0.88) 72%, #0D0B12); }
      .og-text{ position:absolute; left:64px; right:64px; bottom:52px; color:#F4ECDD; }
      .og-brand{ margin:0; display:flex; align-items:center; gap:18px; font-family:'Fraunces', serif; font-weight:700; font-size:92px; line-height:1; letter-spacing:-0.01em; }
      .og-brand svg{ width:64px; height:64px; color:#E9B95B; }
      .og-line{ margin:18px 0 0; font-family:'Lora', serif; font-size:34px; line-height:1.35; color:rgba(244,236,221,0.82); }`;
    document.head.appendChild(style);
    document.body.appendChild(box);
    await document.fonts.ready;
  }, SCENES);
  await page.waitForTimeout(300);
  const out = path.join(root, 'icons', 'og-image.png');
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  await browser.close();
  console.log('scritto', path.relative(root, out));
})();
