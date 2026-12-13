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
