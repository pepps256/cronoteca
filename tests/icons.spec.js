const { test, expect } = require('./fixtures');

test('le icone del manifest e della pagina si caricano nelle dimensioni dichiarate', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const manifest = await (await fetch('manifest.json')).json();
    const icons = manifest.icons.map(i => ({ src: i.src, size: Number(i.sizes.split('x')[0]) }))
      .concat([{ src: 'icons/apple-touch-icon.png', size: 180 }, { src: 'icons/icon.svg', size: 0 }]);
    const out = [];
    for (const icon of icons){
      const img = new Image();
      img.src = icon.src;
      try { await img.decode(); } catch (e) { out.push(`${icon.src}: non si carica`); continue; }
      if (icon.size && (img.naturalWidth !== icon.size || img.naturalHeight !== icon.size)){
        out.push(`${icon.src}: ${img.naturalWidth}×${img.naturalHeight} invece di ${icon.size}`);
      }
    }
    return out;
  });
  expect(result).toEqual([]);
});

test('le schermate del manifest esistono nelle dimensioni dichiarate e l\'id resta quello di sempre', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const manifest = await (await fetch('manifest.json')).json();
    const out = [];
    // l'id identifica l'app installata: cambiarlo farebbe sembrare l'app un'altra a chi l'ha già installata
    if (manifest.id !== manifest.start_url) out.push(`id ${manifest.id} diverso da start_url ${manifest.start_url}`);
    if (!manifest.screenshots || manifest.screenshots.length < 3) out.push('servono almeno 3 schermate');
    for (const s of manifest.screenshots || []){
      const [w, h] = s.sizes.split('x').map(Number);
      const img = new Image();
      img.src = s.src;
      try { await img.decode(); } catch (e) { out.push(`${s.src}: non si carica`); continue; }
      if (img.naturalWidth !== w || img.naturalHeight !== h) out.push(`${s.src}: ${img.naturalWidth}×${img.naturalHeight} invece di ${s.sizes}`);
      if (!s.label) out.push(`${s.src}: manca la descrizione`);
    }
    return out;
  });
  expect(result).toEqual([]);
});
