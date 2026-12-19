// La versione inglese: lingua scelta dal browser o dalle Impostazioni, interfaccia tradotta,
// curiosità di facts.en.json, giochi con date e secoli all'inglese.
const { test, expect } = require('./fixtures');
const FACTS_EN = require('../facts.en.json');

async function openEnglish(page){
  await page.goto('/?lang=en');
  await page.locator('#feed .slide .save').first().waitFor();
}

test('con ?lang=en interfaccia e curiosità sono in inglese, e la scelta resta', async ({ page }) => {
  await openEnglish(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#openQuiz')).toContainText('Games');
  await expect(page.locator('#eraFilterLabel')).toHaveText('All eras');
  await expect(page.locator('#openSearch')).toHaveAttribute('aria-label', 'Search the curiosities');
  const id = await page.locator('#feed .slide[data-id^="f-"]').first().getAttribute('data-id');
  const fact = FACTS_EN.find(f => f.id === id);
  await expect(page.locator(`#feed .slide[data-id="${id}"] .title`)).toHaveText(fact.title);
  await expect(page.locator(`#feed .slide[data-id="${id}"] .travel`)).toContainText('Open the card');
  // la lingua scelta vale anche alle visite successive, senza parametro
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#openPassport')).toContainText('Passport');
});

test('dalle Impostazioni si passa all\'inglese e si torna all\'italiano', async ({ page }) => {
  await page.goto('/');
  await page.locator('#feed .slide .save').first().waitFor();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await page.click('#openSettings');
  await page.locator('.lang-pick label', { hasText: 'English' }).click();
  await page.waitForURL(/\/$/);
  await page.locator('#feed .slide .save').first().waitFor();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.click('#openSettings');
  await expect(page.locator('#settingsTitle')).toHaveText('Settings');
  await expect(page.locator('.lang-pick input[value="en"]')).toBeChecked();
  await page.locator('.lang-pick label', { hasText: 'Italiano' }).click();
  await page.locator('#feed .slide .save').first().waitFor();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.locator('#openQuiz')).toContainText('Giochi');
});

test.describe('con il browser in inglese', () => {
  test.use({ locale: 'en-US' });

  test('la prima volta l\'app parte in inglese', async ({ page }) => {
    await page.goto('/');
    await page.locator('#feed .slide .save').first().waitFor();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test.describe('ma i motori di ricerca', () => {
    test.use({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
    test('vedono sempre l\'italiano', async ({ page }) => {
      await page.goto('/');
      await page.locator('#feed .slide .save').first().waitFor();
      await expect(page.locator('html')).toHaveAttribute('lang', 'it');
      await expect(page.locator('#openQuiz')).toContainText('Giochi');
    });
  });
});

test('il traduttore traduce le frasi con numeri e nomi, ma non tocca i titoli delle curiosità', async ({ page }) => {
  await openEnglish(page);
  const out = await page.evaluate(() => [
    I18N.tr('Tappa 2 di 8 · 1492'),
    I18N.tr('Record: 3.500 punti'),
    I18N.tr('Mostra solo il tema Scienza e medicina'),
    I18N.tr('Antichità · 44 BC'),
    I18N.tr('Un impero caduto in due anni', true),
    I18N.tr('Manche 2', true),
  ]);
  expect(out).toEqual([
    'Stop 2 of 8 · 1492',
    'Best: 3.500 points',
    'Show only the theme Science and medicine',
    'Antiquity · 44 BC',
    'Un impero caduto in due anni',
    'Round 2',
  ]);
});

test('i giochi parlano inglese: «Vero o falso?» con i secoli in inglese e le date nascoste', async ({ page }) => {
  await openEnglish(page);
  await page.click('#openQuiz');
  await expect(page.locator('#quiz')).toContainText('Four games, a new challenge every day');
  await page.click('#quiz [data-q="tf"]');
  const claim = page.locator('.tf-claim');
  await expect(claim).toHaveText(/^It happened (in the \d+(st|nd|rd|th) century( BC)?|here: .+|(before|after) “.+” \(.+\))\.$/);
  await expect(page.locator('.tf-btn.tf-true')).toHaveText('True');
  // nel testo non resta nessun anno a quattro cifre (sono coperti); se l'affermazione
  // riguarda il luogo, si copre il luogo e l'anno resta visibile, come in italiano
  const text = await page.locator('.q-text').textContent();
  if (!/^It happened here:/.test(await claim.textContent())) expect(text).not.toMatch(/\b1\d{3}\b/);
});

test('le curiosità inglesi hanno gli stessi anni delle italiane', async ({ page }) => {
  await openEnglish(page);
  const bad = await page.evaluate(async () => {
    const it = await (await fetch('facts.json')).json();
    const en = await (await fetch('facts.en.json')).json();
    return it.filter((f, i) => JSON.stringify(yearSpan(f.year)) !== JSON.stringify(yearSpan(en[i].year)) ||
      factYear(f) !== factYear(en[i])).map(f => f.id);
  });
  expect(bad).toEqual([]);
});
