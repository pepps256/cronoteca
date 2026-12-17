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

test('filtri per epoca, tema e «solo da leggere», anche senza parole', async ({ page }) => {
  const medievalArt = FACTS.filter(f => f.era === 'medioevo' && f.themes.includes('arte'));
  const read = medievalArt.slice(0, 2).map(f => f.id);
  await openApp(page, { 'cronoteca-read-v1': read });
  await page.click('#openSearch');
  await page.selectOption('#searchEra', 'medioevo');
  await page.selectOption('#searchTheme', 'arte');
  const expected = Math.min(medievalArt.length, 60);
  await expect(page.locator('#searchList .fav')).toHaveCount(expected);
  await expect(page.locator('#searchStatus')).toHaveText(medievalArt.length === 1 ? '1 risultato' : `${medievalArt.length} risultati`);
  await page.check('#searchUnread');
  await expect(page.locator('#searchList .fav')).toHaveCount(Math.min(medievalArt.length - 2, 60));
  for (const id of read) await expect(page.locator(`#searchList .fav[data-id="${id}"]`)).toHaveCount(0);

  // con una parola i filtri restano
  const word = medievalArt[2].title.split(' ').filter(w => w.length > 4)[0];
  await search(page, word);
  const eras = await page.$$eval('#searchList .fav-era', l => [...new Set(l.map(x => x.textContent))]);
  expect(eras).toEqual(['Medioevo']);

  await search(page, 'zzqqxx');
  await expect(page.locator('#searchStatus')).toHaveText('Nessun risultato per «zzqqxx»');
  await search(page, '');
  await page.selectOption('#searchTheme', 'miti');
  await page.selectOption('#searchEra', 'contemporanea');
  if (!FACTS.some(f => f.era === 'contemporanea' && f.themes.includes('miti') && !read.includes(f.id))){
    await expect(page.locator('#searchStatus')).toHaveText('Nessuna curiosità con questi filtri');
  }
});

test('la ricerca vuota mostra le curiosità aperte di recente, che si possono cancellare', async ({ page }) => {
  await openApp(page);
  await page.click('#openSearch');
  await expect(page.locator('#searchRecentHead')).toBeHidden();
  await expect(page.locator('#searchList .fav')).toHaveCount(0);
  await page.keyboard.press('Escape');

  const ids = await page.locator('#feed .slide[data-id]').evaluateAll(els => els.slice(0, 2).map(e => e.dataset.id));
  for (const id of ids){
    await page.click(`#feed .travel[data-id="${id}"]`);
    await expect(page.locator('#journey .j-title')).toBeVisible({ timeout: 8000 });
    await page.click('#jClose');
    await expect(page.locator('#journey')).toBeHidden();
  }
  await page.click('#openSearch');
  await expect(page.locator('#searchRecentHead')).toBeVisible();
  // la più recente per prima
  expect(await page.$$eval('#searchList .fav', l => l.map(x => x.dataset.id))).toEqual(ids.slice().reverse());
  // con una parola la cronologia sparisce
  await search(page, 'piramide');
  await expect(page.locator('#searchRecentHead')).toBeHidden();
  await search(page, '');
  await expect(page.locator('#searchRecentHead')).toBeVisible();
  await page.click('#searchRecentClear');
  await expect(page.locator('#searchRecentHead')).toBeHidden();
  await expect(page.locator('#searchList .fav')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('cronoteca-history-v1'))).toBeNull();
});

test('la ricerca vuota propone luoghi, temi e una curiosità a caso', async ({ page }) => {
  await openApp(page);
  await page.click('#openSearch');
  const ideas = page.locator('#searchIdeas');
  await expect(ideas).toBeVisible();
  // il primo luogo è quello con più curiosità, e toccandolo lo si cerca
  const top = await page.evaluate(() => {
    const n = {};
    searchPool().forEach(f => { if (f.place) n[f.place.name] = (n[f.place.name] || 0) + 1; });
    return Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
  });
  const first = ideas.locator('[data-q]').first();
  await expect(first).toHaveAttribute('data-q', top);
  await first.click();
  await expect(page.locator('#searchInput')).toHaveValue(top);
  await expect(ideas).toBeHidden();
  await expect(page.locator('#searchList .fav').first()).toBeVisible();
  // svuotando il campo le idee tornano; un tema diventa il filtro
  await page.fill('#searchInput', '');
  await expect(ideas).toBeVisible();
  await ideas.locator('.si-theme[data-theme="cibo"]').click();
  await expect(page.locator('#searchTheme')).toHaveValue('cibo');
  await expect(ideas).toBeHidden();
  const themes = await page.locator('#searchList .fav').evaluateAll(els => els.map(e => findFact(e.dataset.id).themes));
  expect(themes.length).toBeGreaterThan(0);
  for (const t of themes) expect(t).toContain('cibo');
  // «Una curiosità a caso» apre una scheda
  await page.selectOption('#searchTheme', '');
  await ideas.locator('.si-random').click();
  await expect(page.locator('#journey .j-title')).toBeVisible();
});
