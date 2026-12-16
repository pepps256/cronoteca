const { test, expect } = require('./fixtures');

test('i link condivisi hanno un\'anteprima: titolo, descrizione e immagine 1200×630', async ({ page }) => {
  await page.goto('/');
  const meta = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"], meta[name="description"]')]
    .map(m => [m.getAttribute('property') || m.getAttribute('name'), m.content])));
  expect(meta['og:title']).toBeTruthy();
  expect(meta['og:description']).toBeTruthy();
  expect(meta['description']).toBeTruthy();
  expect(meta['twitter:card']).toBe('summary_large_image');
  // l'indirizzo è completo, e il file c'è davvero nell'app
  const url = new URL(meta['og:image']);
  expect(url.protocol).toBe('https:');
  const file = url.pathname.split('/').slice(-2).join('/');
  expect(file).toBe('icons/og-image.png');
  const res = await page.request.get('/' + file);
  expect(res.ok()).toBe(true);
  const size = await page.evaluate(async src => { const img = new Image(); img.src = src; await img.decode(); return [img.naturalWidth, img.naturalHeight]; }, '/' + file);
  expect(size).toEqual([Number(meta['og:image:width']), Number(meta['og:image:height'])]);
  expect(size).toEqual([1200, 630]);
});
