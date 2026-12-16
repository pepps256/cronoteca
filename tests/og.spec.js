const { test, expect } = require('./fixtures');
const FACTS = require('../facts.json');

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

test('i motori di ricerca trovano l\'indirizzo ufficiale, la sitemap e robots.txt', async ({ page }) => {
  await page.goto('/');
  const { canonical, ogUrl, ogImage } = await page.evaluate(() => ({
    canonical: document.querySelector('link[rel="canonical"]').href,
    ogUrl: document.querySelector('meta[property="og:url"]').content,
    ogImage: document.querySelector('meta[property="og:image"]').content,
  }));
  expect(canonical).toMatch(/^https:\/\/.+\/$/);
  expect(ogUrl).toBe(canonical);
  expect(ogImage).toBe(canonical + 'icons/og-image.png');

  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  // prima l'app, poi l'archivio e una pagina per ogni curiosità (le genera scripts/make_pages.py)
  expect(locs[0]).toBe(canonical);
  expect(locs[1]).toBe(canonical + 'c/');
  expect(locs.length).toBe(2 + FACTS.length);
  expect(sitemap).toMatch(/<lastmod>\d{4}-\d\d-\d\d<\/lastmod>/);

  const robots = await (await page.request.get('/robots.txt')).text();
  expect(robots).toMatch(/^User-agent: \*$/m);
  expect(robots).not.toMatch(/^Disallow: \/\s*$/m);
  expect(robots).toContain(`Sitemap: ${canonical}sitemap.xml`);
});
