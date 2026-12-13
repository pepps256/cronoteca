const { test, expect, openApp } = require('./fixtures');

test('«Oggi nella storia» in cima al feed', async ({ page, wiki }) => {
  wiki.mode = 'ok';
  await openApp(page);
  const first = page.locator('#feed > .slide').first();
  await expect(first).toHaveClass(/today-slide/);
  await expect(first.locator('.today-badge')).toContainText('Oggi nella storia');
  await expect(first.locator('.body-text')).toHaveText('Primo fatto di oggi, scelto per la prova.');
  expect(await page.evaluate(() => feed.scrollTop)).toBe(0);
  // il giorno di oggi non torna nei rifornimenti casuali
  expect(await page.evaluate(() => wikiQueue.some(([m, d]) => m === TODAY.month && d === TODAY.day))).toBe(false);

  await first.locator('.today-other').click();
  await expect(page.locator('.today-slide .body-text')).toHaveText('Secondo fatto di oggi, scelto per la prova.');
  await expect(page.locator('.today-slide')).toHaveCount(1);
});

test('sparisce con un filtro e torna senza', async ({ page, wiki }) => {
  wiki.mode = 'ok';
  await openApp(page);
  await expect(page.locator('.today-slide')).toHaveCount(1);
  await page.evaluate(() => setThemeFilter('arte'));
  await expect(page.locator('.today-slide')).toHaveCount(0);
  await page.evaluate(() => setThemeFilter(null));
  await expect(page.locator('#feed > .slide').first()).toHaveClass(/today-slide/);
});

test('senza Wikipedia non compare', async ({ page }) => {
  await openApp(page);
  await page.waitForTimeout(500);
  await expect(page.locator('.today-slide')).toHaveCount(0);
});
