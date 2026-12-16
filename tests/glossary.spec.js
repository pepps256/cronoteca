const { test, expect, openApp } = require('./fixtures');
const GLOSSARY = require('../glossary.json');

test('il glossario: forme uniche, spiegazioni brevi', async () => {
  const seen = new Map();
  for (const e of GLOSSARY){
    expect(e.t && e.d && e.f.length, e.t).toBeTruthy();
    expect(e.d.length, e.t).toBeLessThan(260);
    for (const f of e.f){
      expect(seen.has(f.toLowerCase()), `${f} in ${e.t} e ${seen.get(f.toLowerCase())}`).toBe(false);
      seen.set(f.toLowerCase(), e.t);
    }
  }
});

test('nel racconto del viaggio una parola difficile si tocca e si spiega, senza andare avanti', async ({ page }) => {
  await openApp(page);
  await page.waitForFunction(() => glossary && glossary.re);
  // una curiosità con «visir» nel testo
  const id = await page.evaluate(() => ALL_SEEDS.find(f => /\bvisir\b/i.test(f.text)).id);
  await page.evaluate(id => openJourney(id), id);
  await expect(page.locator('#journey .j-year')).toBeVisible({ timeout: 8000 });
  const term = page.locator('#journey .gl', { hasText: /visir/i });
  while (!(await term.count())) await page.click('#jNext');
  const step = await page.evaluate(() => journey.index);
  await term.click();
  await expect(page.locator('#gloss')).toBeVisible();
  await expect(page.locator('#gloss .gloss-t')).toHaveText('Visir');
  await expect(term).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => journey.index)).toBe(step);
  // un tocco altrove chiude la spiegazione e basta
  await page.mouse.click(300, 400);
  await expect(page.locator('#gloss')).toBeHidden();
  expect(await page.evaluate(() => journey.index)).toBe(step);
  // Esc chiude la spiegazione, non il viaggio
  await term.click();
  await expect(page.locator('#gloss')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#gloss')).toBeHidden();
  await expect(page.locator('#journey')).toBeVisible();
});

test('nella raccolta la parola si spiega senza aprire o chiudere il testo', async ({ page }) => {
  const fact = require('../facts.json').find(f => /\bconciatori\b/i.test(f.text));
  await openApp(page, { 'cronoteca-saved-v1': [fact] });
  await page.waitForFunction(() => glossary && glossary.re);
  await page.click('#openFavs');
  const term = page.locator('#favs .gl', { hasText: 'conciatori' });
  await term.click();
  await expect(page.locator('#gloss .gloss-t')).toHaveText('Conciatori');
  await expect(page.locator('#favs .fav-text')).toHaveAttribute('aria-expanded', 'false');
});
