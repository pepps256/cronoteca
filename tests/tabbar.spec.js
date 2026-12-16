const { test, expect, openApp } = require('./fixtures');

test('la barra in basso passa da un pannello all\'altro e il tasto indietro torna al feed', async ({ page }) => {
  await openApp(page);
  const current = () => page.locator('#tabbar [aria-current="page"]');
  await expect(current()).toHaveAttribute('id', 'navHome');
  await expect(page.locator('#tabbar .tab-l')).toHaveText(['Scopri', 'Esplora', 'Giochi', 'Passaporto', 'Raccolta']);

  await page.click('#openExplore');
  await expect(page.locator('#explore')).toHaveAttribute('aria-hidden', 'false');
  await expect(current()).toHaveAttribute('id', 'openExplore');
  const depth = await page.evaluate(() => history.length);

  // da Esplora al Passaporto senza passare dal feed, e senza un passo in più nella cronologia
  await page.click('#openPassport');
  await expect(page.locator('#passport')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#explore')).toHaveAttribute('aria-hidden', 'true');
  await expect(current()).toHaveAttribute('id', 'openPassport');
  expect(await page.evaluate(() => history.length)).toBe(depth);
  await page.click('#openFavs');
  await expect(page.locator('#favs')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#passport')).toHaveAttribute('aria-hidden', 'true');

  // indietro: si torna al feed
  await page.goBack();
  await expect(page.locator('#favs')).toHaveAttribute('aria-hidden', 'true');
  await expect(current()).toHaveAttribute('id', 'navHome');

  // «Scopri» chiude il pannello aperto
  await page.click('#openPassport');
  await page.click('#navHome');
  await expect(page.locator('#passport')).toHaveAttribute('aria-hidden', 'true');
  await expect(current()).toHaveAttribute('id', 'navHome');

  // i giochi si aprono sopra il pannello, e chiudendoli ci si ritorna
  await page.click('#openExplore');
  await page.click('#openQuiz');
  await expect(page.locator('#quiz')).toBeVisible();
  await page.click('#qClose');
  await expect(page.locator('#explore')).toHaveAttribute('aria-hidden', 'false');
});

test('il contatore della raccolta compare solo con schede salvate', async ({ page }) => {
  await openApp(page);
  const badge = page.locator('#counterText');
  await expect(badge).toBeHidden();
  await page.locator('#feed .slide.in-view .save').first().click();
  await expect(badge).toBeVisible();
  await expect(badge.locator('.cnt-n')).toHaveText('1');
  await expect(page.locator('#openFavs')).toHaveAccessibleName('Raccolta: 1 salvata');
});

test('la barra non copre la scheda: il feed finisce sopra la barra', async ({ page }) => {
  await openApp(page);
  const bar = await page.locator('#tabbar').boundingBox();
  const travel = await page.locator('#feed .slide.in-view .travel').first().boundingBox();
  expect(travel.y + travel.height).toBeLessThanOrEqual(bar.y);
});
