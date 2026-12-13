const { test, expect, openApp } = require('./fixtures');

const SAVED_KEY = 'cronoteca-saved-v1';

test('salvare, ritrovare nella raccolta e togliere', async ({ page }) => {
  await openApp(page);
  const ids = await page.$$eval('#feed .slide[data-id]', s => s.slice(0, 2).map(x => x.dataset.id));
  for (const id of ids) await page.click(`#feed .save[data-id="${id}"]`);
  await expect(page.locator('#counterText')).toHaveText('2 salvate');

  await page.click('#openFavs');
  await expect(page.locator('#favs')).toHaveClass(/open/);
  // le più recenti in cima
  expect(await page.$$eval('#favsList .fav', l => l.map(x => x.dataset.id))).toEqual([ids[1], ids[0]]);

  // tolta dalla raccolta: resta visibile sbiadita e si può risalvare
  const save = page.locator(`#favsList .fav[data-id="${ids[0]}"] .save`);
  await save.click();
  await expect(page.locator(`#favsList .fav[data-id="${ids[0]}"]`)).toHaveClass(/removed/);
  await expect(page.locator(`#feed .save[data-id="${ids[0]}"]`)).toHaveAttribute('aria-pressed', 'false');
  await save.click();
  await expect(page.locator('#counterText')).toHaveText('2 salvate');

  await page.reload();
  await page.locator('#feed .slide .save').first().waitFor();
  await expect(page.locator('#counterText')).toHaveText('2 salvate');
});

test('la raccolta si chiude con il tasto indietro e con Esc', async ({ page }) => {
  await openApp(page);
  await page.click('#openFavs');
  await expect(page.locator('#favsEmpty')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#favs')).not.toHaveClass(/open/);
  await page.click('#openFavs');
  await page.keyboard.press('Escape');
  await expect(page.locator('#favs')).not.toHaveClass(/open/);
});

test('un preferito vecchio prende le correzioni da facts.json', async ({ page }) => {
  await openApp(page, { [SAVED_KEY]: [
    { id: 'f-85', era: 'contemporanea', year: '1912', title: 'Titolo vecchio', text: 'testo vecchio' },
    { id: 'wiki-0101-1900-0', era: 'contemporanea', year: '1900', title: 'Da Wikipedia', text: 'resta così', source: 'wikipedia' },
  ] });
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), SAVED_KEY);
  expect(saved[0].title).toBe('Scialuppe insufficienti');
  expect(saved[0].wiki).toBe('Titanic');
  expect(saved[1].title).toBe('Da Wikipedia');
});
