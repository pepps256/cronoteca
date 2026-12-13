// Rigenera le icone PNG da icons/icon.svg: node scripts/make_icons.js
// - icon-192 e icon-512: angoli arrotondati e trasparenti (computer, schede del browser)
// - icon-maskable-512: a tutto campo, con il disegno nella zona sicura centrale, perché
//   Android ritaglia l'icona a cerchio, goccia o quadrato a seconda del telefono
// - apple-touch-icon: a tutto campo e senza trasparenza (gli angoli li arrotonda iOS)
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const dir = path.join(__dirname, '..', 'icons');
const source = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');

function variant(kind){
  let svg = source;
  if (kind !== 'rounded'){
    svg = svg.replace('<rect width="512" height="512" rx="112"/>', '<rect width="512" height="512"/>');
  }
  if (kind === 'maskable'){
    // il disegno rimpicciolito nell'80% centrale; lo sfondo resta a tutto campo
    svg = svg.replace('<g id="art">', '<g id="art" transform="translate(256 256) scale(0.78) translate(-256 -256)">');
  }
  if (kind === 'apple'){
    svg = svg.replace('<g id="art">', '<g id="art" transform="translate(256 256) scale(0.9) translate(-256 -256)">');
  }
  return svg;
}

const OUTPUTS = [
  ['icon-192.png', 192, 'rounded'],
  ['icon-512.png', 512, 'rounded'],
  ['icon-maskable-512.png', 512, 'maskable'],
  ['apple-touch-icon.png', 180, 'apple'],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, size, kind] of OUTPUTS){
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">
      <img src="data:image/svg+xml;base64,${Buffer.from(variant(kind)).toString('base64')}" width="${size}" height="${size}" style="display:block">
    </body></html>`);
    await page.locator('img').evaluate(img => img.decode());
    await page.screenshot({ path: path.join(dir, name), omitBackground: kind === 'rounded' });
    console.log('scritta', name);
  }
  await browser.close();
})();
