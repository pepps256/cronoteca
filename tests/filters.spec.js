const { test, expect, openApp } = require('./fixtures');

const slideFacts = page => page.$$eval('#feed .slide[data-id]', slides =>
  slides.map(s => findFact(s.dataset.id)).map(f => ({ id: f.id, era: f.era, themes: f.themes || [] })));

test('filtro per epoca dal menu e dalla linguetta', async ({ page }) => {
  await openApp(page);
  await page.click('#eraFilter');
  await page.click('.era-option[data-era="antichita"]');
  await expect(page.locator('#eraFilterLabel')).toHaveText('Antichità');
  for (const f of await slideFacts(page)) expect(f.era).toBe('antichita');

  // la linguetta dell'epoca attiva toglie il filtro
  await page.locator('#feed .slide .tab').first().click();
  await expect(page.locator('#eraFilterLabel')).toHaveText('Tutte le epoche');
  const eras = new Set((await slideFacts(page)).map(f => f.era));
  expect(eras.size).toBeGreaterThan(1);
});

test('filtro per tema dal menu, con i conteggi', async ({ page, wiki }) => {
  wiki.mode = 'ok'; // anche con Wikipedia attiva compaiono solo schede con quel tema
  await openApp(page);
  await page.click('#themeFilter');
  const cibo = page.locator('#themeMenu .era-option[data-theme="cibo"]');
  const count = Number(await cibo.locator('.opt-count').textContent());
  expect(count).toBeGreaterThan(0);
  await cibo.click();
  await expect(page.locator('#themeFilterLabel')).toHaveText('Cibo e bevande');
  await page.evaluate(() => { feed.scrollTop = feed.scrollHeight; });
  await expect.poll(async () => (await slideFacts(page)).length).toBe(Math.min(count, 30));
  const facts = await slideFacts(page);
  for (const f of facts) expect(f.themes).toContain('cibo');
  expect(facts.some(f => f.id.startsWith('wiki-'))).toBe(false);
});

test('epoca e tema si combinano', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { setEraFilter('rinascimento'); setThemeFilter('arte'); });
  const facts = await slideFacts(page);
  expect(facts.length).toBeGreaterThan(0);
  for (const f of facts){
    expect(f.era).toBe('rinascimento');
    expect(f.themes).toContain('arte');
  }
});

test('le etichette sulle schede attivano e tolgono il tema', async ({ page }) => {
  await openApp(page);
  const tag = page.locator('#feed .slide .theme-tag').first();
  const theme = await tag.getAttribute('data-theme');
  await tag.click();
  expect(await page.evaluate(() => currentTheme)).toBe(theme);
  const active = page.locator(`#feed .slide .theme-tag.active[data-theme="${theme}"]`).first();
  await expect(active).toHaveAttribute('aria-pressed', 'true');
  await active.click();
  expect(await page.evaluate(() => currentTheme)).toBeNull();
});

test('una combinazione senza curiosità lo dice', async ({ page }) => {
  await page.route('**/facts.json', route => route.fulfill({ json: [
    { id: 'f-1', era: 'medioevo', year: '1200', title: 'Uno', text: 'Testo uno.', themes: ['arte'] },
    { id: 'f-2', era: 'moderna', year: '1700', title: 'Due', text: 'Testo due.', themes: ['cibo'] },
  ] }));
  await openApp(page);
  await page.evaluate(() => { setEraFilter('medioevo'); setThemeFilter('cibo'); });
  await expect(page.locator('#feed .title')).toHaveText('Nessuna curiosità');
  await page.click('.divider-reset');
  expect(await page.evaluate(() => currentTheme)).toBeNull();
  await expect(page.locator('#feed .slide[data-id]')).toHaveCount(1);
});
