const { test, expect, openApp, feedIds } = require('./fixtures');
const FACTS = require('../facts.json');

test('carica tutte le curiosità di facts.json', async ({ page }) => {
  await openApp(page);
  const info = await page.evaluate(() => ({ seeds: ALL_SEEDS.length, next: window.NEXT_FACT_ID }));
  expect(info.seeds).toBe(FACTS.length);
  expect(info.next).toBe('f-' + (Math.max(...FACTS.map(f => Number(f.id.slice(2)))) + 1));
  const ids = await feedIds(page);
  expect(ids).toHaveLength(15); // un blocco alla volta
  expect(new Set(ids).size).toBe(15);
});

test('le epoche si alternano invece di raggrupparsi', async ({ page }) => {
  await openApp(page);
  const eras = await page.$$eval('#feed .slide .tab', tabs => tabs.map(t => t.dataset.era));
  for (let i = 1; i < eras.length; i++) expect(eras[i]).not.toBe(eras[i - 1]);
});

test('ogni scheda ha temi, link a Wikipedia e niente numero', async ({ page }) => {
  await openApp(page);
  const cards = await page.$$eval('#feed .slide[data-id]', slides => slides.map(s => ({
    tags: s.querySelectorAll('.theme-tag').length,
    href: s.querySelector('a.wiki-source')?.href || '',
    target: s.querySelector('a.wiki-source')?.target,
    source: s.querySelector('a.wiki-source')?.textContent.trim(),
    wiki: (FACTS.find(f => f.id === s.dataset.id) || {}).wiki,
    text: s.textContent,
  })));
  for (const c of cards){
    expect(c.tags).toBeGreaterThan(0);
    expect(c.href).toMatch(/^https:\/\/it\.wikipedia\.org\/w\/index\.php\?search=.+&go=Vai$/);
    expect(c.target).toBe('_blank');
    // la fonte dice chiaramente da quale voce viene
    expect(c.source).toBe(`Fonte Wikipedia · ${c.wiki}`);
    expect(c.text).not.toMatch(/N\.\s*\d{4}/);
  }
});

test('scorrendo arrivano altre schede', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { feed.scrollTop = feed.scrollHeight; });
  await expect(page.locator('#feed .slide[data-id]')).toHaveCount(30);
});

test('se facts.json non si carica e Wikipedia non risponde lo dice', async ({ page, consoleErrors }) => {
  await page.route('**/facts.json', route => route.fulfill({ status: 500, body: '' }));
  // l'app scrive in console che l'archivio manca: è proprio il caso provato
  consoleErrors.push(/Impossibile caricare facts\.json/, /status of 500/);
  await page.goto('/');
  await expect(page.locator('.card .title')).toHaveText('Archivio non disponibile');
});

test('«Leggi tutto» apre il testo tagliato sulla scheda, e «Riduci» lo richiude', async ({ page }) => {
  await openApp(page);
  // una curiosità lunga in cima, per essere sicuri che il testo sia tagliato
  const slide = page.locator('#feed .slide.in-view').first();
  await expect(slide).toBeVisible();
  await page.evaluate(() => {
    const s = document.querySelector('#feed .slide.in-view');
    s.querySelector('.body-text').textContent = 'Un testo molto lungo. '.repeat(30);
    checkClamp(s);
  });
  const more = slide.locator('.more-text');
  await expect(more).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  const closed = await slide.locator('.body-text').evaluate(el => el.clientHeight);
  await more.click();
  await expect(more).toHaveText('Riduci');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  expect(await slide.locator('.body-text').evaluate(el => el.clientHeight)).toBeGreaterThan(closed);
  await more.click();
  await expect(more).toHaveText('Leggi tutto');
});
