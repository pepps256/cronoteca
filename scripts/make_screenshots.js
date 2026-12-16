// Rigenera le schermate di manifest.json (icons/screenshots/), quelle che Android e Chrome
// mostrano nella finestra di installazione: node scripts/make_screenshots.js (dopo `npm ci`)
// L'app gira dal disco, senza rete (Wikipedia spenta, nessun account), in tema scuro.
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'icons', 'screenshots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };

// nome del file e pulsanti da toccare in ordine (nessuno = il feed); dopo ogni schermata si torna indietro
const SHOTS = [
  ['feed', []],
  ['viaggio', ['#feed .slide .travel']],
  ['giochi', ['#openQuiz']],
  ['mappa', ['#openExplore', '#tabMap']],
];

async function serve(page){
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'cronoteca.local') return route.abort();
    if (url.pathname.endsWith('/firebase-config.js')){
      return route.fulfill({ contentType: 'text/javascript', body: 'window.CRONOTECA_FIREBASE = null;' });
    }
    const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2,
    colorScheme: 'dark', locale: 'it-IT', reducedMotion: 'reduce' });
  await serve(page);
  await page.goto('http://cronoteca.local/index.html');
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.locator('#feed .slide .save').first().waitFor();
  for (const [name, clicks] of SHOTS){
    for (const sel of clicks) await page.locator(sel).first().click();
    await page.waitForTimeout(1500);
    // niente avvisi («Traguardo: …») sopra la schermata
    await page.evaluate(() => { document.querySelectorAll('.toast').forEach(t => t.classList.remove('show')); return document.fonts.ready; });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, name + '.jpg'), type: 'jpeg', quality: 82 });
    if (clicks.length) await page.goBack();
    await page.waitForTimeout(400);
  }

  // l'anteprima del widget di Windows 11 (widgets/oggi-screenshot.png), con una curiosità vera
  const w = await browser.newPage({ viewport: { width: 600, height: 400 }, colorScheme: 'dark' });
  await serve(w);
  await w.goto('http://cronoteca.local/index.html');
  await w.locator('#feed .slide .save').first().waitFor();
  await w.evaluate(async () => {
    const f = ALL_SEEDS.find(x => x.id === 'f-1');
    const text = f.text.length > 230 ? f.text.slice(0, 229).replace(/\s+\S*$/, '') + '…' : f.text;
    document.body.innerHTML = `<div style="position:fixed;inset:0;background:#202020;padding:24px;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif;color:#fff">
      <p style="margin:0;color:#E9B95B;font-weight:700;font-size:15px">La curiosità di oggi · ${f.year}</p>
      <p style="margin:6px 0 0;font-family:Fraunces,serif;font-weight:700;font-size:30px">${f.title}</p>
      <p style="margin:10px 0 0;font-size:17px;line-height:1.4;color:#ddd">${text}</p>
      <div style="position:absolute;left:24px;right:24px;bottom:22px;display:flex;gap:10px">
        <span style="flex:1;text-align:center;padding:9px;border-radius:6px;background:#3a3a3a">Apri in Cronoteca</span>
        <span style="flex:1;text-align:center;padding:9px;border-radius:6px;background:#3a3a3a">Un'altra</span></div></div>`;
    await document.fonts.ready;
  });
  await w.screenshot({ path: path.join(root, 'widgets', 'oggi-screenshot.png') });
  await browser.close();
  console.log('scritte', SHOTS.length, 'schermate in', path.relative(root, outDir), 'e l\'anteprima del widget');
})();
