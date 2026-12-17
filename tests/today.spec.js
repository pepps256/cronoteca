const { test, expect, openApp, fixDate } = require('./fixtures');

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

test('senza Wikipedia e senza anniversari non compare', async ({ page }) => {
  await openApp(page);
  await page.waitForTimeout(500);
  await expect(page.locator('.today-slide')).toHaveCount(0);
});

test.describe('anniversari dell\'archivio', () => {
test.use({ keepDays: true });

test('archivio: le curiosità con la data di oggi vengono prima, anche senza Wikipedia', async ({ page, wiki }) => {
  await fixDate(page, wiki, '2026-07-14');
  await openApp(page);
  const first = page.locator('#feed > .slide').first();
  await expect(first).toHaveClass(/today-slide/);
  await expect(first).toHaveAttribute('data-id', 'f-65');
  await expect(first.locator('.today-badge')).toContainText('Oggi nella storia · 14 luglio');
  await expect(first.locator('.year-day')).toHaveText('14 luglio');
  // non ricompare più avanti nel feed
  await page.evaluate(() => { for (let i = 0; i < 40; i++) renderNextBatch(false); });
  await expect(page.locator('#feed .slide[data-id="f-65"]')).toHaveCount(1);
  // «un altro» passa agli anniversari dei giorni vicini
  await first.locator('.today-other').click();
  const next = page.locator('#feed > .slide').first();
  // a pari distanza viene prima il giorno precedente
  await expect(next).toHaveAttribute('data-id', 'f-739');
  await expect(next.locator('.today-badge')).toContainText('In questi giorni · 13 luglio');
});

test('archivio: con Wikipedia, prima l\'archivio e poi Wikipedia', async ({ page, wiki }) => {
  wiki.mode = 'ok';
  await fixDate(page, wiki, '2026-07-14');
  await openApp(page);
  await expect(page.locator('#feed > .slide').first()).toHaveAttribute('data-id', 'f-65');
  await page.locator('.today-other').click();
  await expect(page.locator('.today-slide .body-text')).toHaveText('Primo fatto di oggi, scelto per la prova.');
});

test('archivio: senza anniversari oggi, quelli dei giorni vicini (anche a cavallo di capodanno)', async ({ page, wiki }) => {
  await fixDate(page, wiki, '2026-12-30');
  // l'archivio ha una curiosità per ogni giorno: qui si tolgono le date dal 29 al 31 dicembre
  await page.route(/facts\.json/, async route => {
    const res = await route.fetch();
    const facts = (await res.json()).map(f => /^12-(29|30|31)$/.test(f.day || '') ? { ...f, day: undefined } : f);
    await route.fulfill({ response: res, json: facts });
  });
  await openApp(page);
  const first = page.locator('#feed > .slide').first();
  await expect(first).toHaveClass(/today-slide/);
  // 1° gennaio, due giorni dopo
  await expect(first).toHaveAttribute('data-id', 'f-477');
  await expect(first.locator('.today-badge')).toContainText('In questi giorni · 1 gennaio');
});
});
