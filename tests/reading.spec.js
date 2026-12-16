const { test, expect, openApp } = require('./fixtures');

const fontSize = (page, sel) => page.locator(sel).first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));

test('dimensione del testo e carattere più leggibile restano anche riaprendo l\'app', async ({ page }) => {
  await openApp(page);
  const normal = await fontSize(page, '#feed .slide .body-text');
  expect(normal).toBeCloseTo(15.5, 1);
  await page.click('#openSettings');
  await expect(page.locator('.text-size-pick input[value="normale"]')).toBeChecked();
  await page.locator('.text-size-pick label', { hasText: 'Molto grande' }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.textSize)).toBe('enorme');
  expect(await fontSize(page, '#feed .slide .body-text')).toBeCloseTo(15.5 * 1.3, 1);
  expect(await fontSize(page, '#textPreview')).toBeCloseTo(15.5 * 1.3, 1);
  await page.locator('label', { hasText: 'Carattere più leggibile' }).click();
  const family = () => page.locator('#feed .slide .body-text').first().evaluate(el => getComputedStyle(el).fontFamily);
  expect(await family()).toContain('system-ui');

  // riaprendo, la scelta c'è già prima del codice dell'app
  await page.reload();
  await page.waitForSelector('#feed .slide');
  expect(await page.evaluate(() => [document.documentElement.dataset.textSize, document.documentElement.dataset.font])).toEqual(['enorme', 'leggibile']);
  await page.click('#openSettings');
  await expect(page.locator('.text-size-pick input[value="enorme"]')).toBeChecked();
  await expect(page.locator('#readableFont')).toBeChecked();

  // si torna a com'era
  await page.locator('.text-size-pick label', { hasText: 'Normale' }).click();
  await page.locator('label', { hasText: 'Carattere più leggibile' }).click();
  expect(await fontSize(page, '#feed .slide .body-text')).toBeCloseTo(15.5, 1);
  expect(await family()).toContain('Lora');
  expect(await page.evaluate(() => [localStorage.getItem('cronoteca-text-size'), localStorage.getItem('cronoteca-font')])).toEqual([null, null]);
});
