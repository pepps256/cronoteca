const { test, expect, openApp } = require('./fixtures');
const FACTS = require('../facts.json');

async function search(page, q){
  await page.fill('#searchInput', q);
  await page.press('#searchInput', 'Enter');
}

test('cerca senza badare ad accenti e maiuscole', async ({ page }) => {
  await openApp(page);
  await page.click('#openSearch');
  await expect(page.locator('#searchStatus')).toHaveText(`Cerca tra ${FACTS.length} curiosità`);
  await search(page, 'CITTA');
  await expect(page.locator('#searchList .fav').first()).toBeVisible();
  const titles = await page.$$eval('#searchList .fav-title', l => l.map(x => x.textContent.toLowerCase()));
  expect(titles[0]).toContain('città'); // prima chi ha la parola nel titolo
});

test('più parole restringono, nessun risultato lo dice', async ({ page }) => {
  await openApp(page);
  await page.click('#openSearch');
  await search(page, 'leonardo');
  const many = await page.locator('#searchList .fav').count();
  await search(page, 'leonardo cena');
  const few = await page.locator('#searchList .fav').count();
  expect(few).toBeGreaterThan(0);
  expect(few).toBeLessThan(many);
  await search(page, 'zzqqxx');
  await expect(page.locator('#searchStatus')).toHaveText('Nessun risultato per «zzqqxx»');
});

test('si salva dai risultati e si chiude con Esc o indietro', async ({ page }) => {
  await openApp(page);
  await page.click('#openSearch');
  await search(page, 'piramide');
  await page.locator('#searchList .fav .save').first().click();
  await expect(page.locator('#counterText')).toHaveText('1 salvata');
  await page.keyboard.press('Escape');
  await expect(page.locator('#search')).not.toHaveClass(/open/);
  await page.click('#openSearch');
  await page.goBack();
  await expect(page.locator('#search')).not.toHaveClass(/open/);
});
