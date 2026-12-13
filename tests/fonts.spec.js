const { test, expect } = require('./fixtures');

test('i caratteri arrivano dall\'app, senza servizi esterni', async ({ page }) => {
  const external = [];
  await page.route(/fonts\.(googleapis|gstatic)\.com/, route => { external.push(route.request().url()); return route.abort(); });
  await page.goto('/');
  await page.locator('#feed .slide .save').first().waitFor();
  const faces = await page.evaluate(async () => {
    const all = [...document.fonts];
    await Promise.all(all.map(f => f.load().catch(() => null)));
    return all.map(f => ({ family: f.family.replace(/"/g, ''), style: f.style, weight: f.weight, status: f.status }));
  });
  expect(external).toEqual([]);
  expect(faces.length).toBeGreaterThanOrEqual(12);
  expect(faces.filter(f => f.status !== 'loaded')).toEqual([]);
  for (const family of ['Fraunces', 'Lora', 'IBM Plex Mono']){
    expect(faces.some(f => f.family === family)).toBe(true);
  }
  expect(await page.evaluate(() => document.fonts.check('700 20px Fraunces') && document.fonts.check('italic 16px Lora') && document.fonts.check('600 12px "IBM Plex Mono"'))).toBe(true);
});

test('il service worker salva tutti i file dei caratteri per l\'uso offline', async ({ page }) => {
  await page.goto('/');
  const { shell, used } = await page.evaluate(async () => {
    const sw = await (await fetch('sw.js')).text();
    const shell = [...sw.matchAll(/'\.\/(fonts\/[^']+)'/g)].map(m => m[1]).sort();
    const css = [...document.querySelectorAll('style')].map(s => s.textContent).join('\n');
    const used = [...new Set([...css.matchAll(/url\((fonts\/[^)]+)\)/g)].map(m => m[1]))].sort();
    return { shell, used };
  });
  expect(used.length).toBeGreaterThan(0);
  expect(shell).toEqual(used);
});
