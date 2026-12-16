const { test, expect } = require('./fixtures');
const AxeBuilder = require('@axe-core/playwright').default;
const FACTS = require('../facts.json');

const fact = FACTS.find(f => f.id === 'f-1');

test('ogni curiosità ha la sua pagina, leggibile senza l\'app, con l\'anteprima della scheda', async ({ page }) => {
  await page.goto('/c/f-1/');
  await expect(page).toHaveTitle(`${fact.title} (${fact.year}) — Cronoteca`);
  await expect(page.locator('h1')).toHaveText(fact.title);
  await expect(page.locator('.text')).toHaveText(fact.text);
  await expect(page.locator('.when')).toContainText(fact.place.name);
  const meta = await page.evaluate(() => ({
    canonical: document.querySelector('link[rel="canonical"]').href,
    image: document.querySelector('meta[property="og:image"]').content,
    ld: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent),
  }));
  expect(meta.canonical).toMatch(/\/c\/f-1\/$/);
  expect(meta.image).toBe(meta.canonical + 'og.jpg');
  expect(meta.ld.headline).toBe(fact.title);
  // l'immagine c'è davvero ed è caricata
  const size = await page.locator('img.pic').evaluate(async img => { await img.decode(); return [img.naturalWidth, img.naturalHeight]; });
  expect(size).toEqual([800, 420]);
  // prima e dopo nel tempo, e l'archivio
  await expect(page.locator('.hop')).toHaveCount(2);
  await page.click('.all');
  await expect(page).toHaveURL(/\/c\/$/);
  await expect(page.locator('.archive li')).toHaveCount(FACTS.length);
});

test('dalla pagina si apre la scheda nell\'app', async ({ page }) => {
  await page.goto('/c/f-1/');
  await page.click('.go');
  await expect(page.locator('#feed > .slide').first()).toHaveAttribute('data-id', 'f-1');
});

test('le pagine sono accessibili, in tema chiaro e scuro', async ({ page }) => {
  for (const scheme of ['dark', 'light']){
    await page.emulateMedia({ colorScheme: scheme });
    for (const url of ['/c/f-1/', '/c/']){
      await page.goto(url);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
      expect(violations.map(v => `${scheme} ${url} ${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' ; ')}`)).toEqual([]);
    }
  }
});

test('sul sito pubblico il link condiviso porta alla pagina della curiosità', async ({ page }) => {
  await page.goto('/');
  const urls = await page.evaluate(() => {
    const local = factUrl('f-1');
    SITE_URL = location.origin + '/'; // come se l'app fosse aperta dal suo indirizzo pubblico
    return { local, site: factUrl('f-1'), wiki: factUrl('wiki-123') };
  });
  // altrove (anteprima, prove) resta il link all'app
  expect(new URL(urls.local).searchParams.get('scheda')).toBe('f-1');
  expect(urls.site).toMatch(/\/c\/f-1\/$/);
  expect(new URL(urls.wiki).searchParams.get('scheda')).toBe('wiki-123');
});
