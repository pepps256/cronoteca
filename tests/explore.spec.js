const { test, expect, openApp } = require('./fixtures');
const FACTS = require('../facts.json');

test('la linea del tempo mette in fila tutte le curiosità, dalla più antica a oggi', async ({ page }) => {
  await openApp(page);
  await page.click('#openExplore');
  const panel = page.locator('#explore');
  await expect(panel).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#tabTl')).toHaveAttribute('aria-selected', 'true');
  const rows = panel.locator('.tl-row');
  await expect(rows).toHaveCount(FACTS.length);
  await expect(panel.locator('#tlDots i')).toHaveCount(FACTS.length);
  const years = await rows.evaluateAll(els => els.map(e => Number(e.dataset.y)));
  expect(years).toEqual([...years].sort((a, b) => a - b));
  // gruppi: millenni, secoli e decenni
  const heads = await panel.locator('.tl-group-h').allTextContents();
  expect(heads).toContain('I secolo a.C.');
  expect(heads).toContain('XV secolo');
  expect(heads).toContain('Anni 1910');
  await expect(page.locator('#tlCount')).toHaveText(`0 visitate su ${FACTS.length}`);
});

test('trascinando sulla barra si salta a un anno, e scorrendo la barra segue', async ({ page }) => {
  await openApp(page);
  await page.click('#openExplore');
  const list = page.locator('#tlList');
  const dialEl = page.locator('.tl-dial');
  // aspetta che il pannello abbia finito di entrare, poi misura
  await expect.poll(async () => { const a = await dialEl.boundingBox(); await page.waitForTimeout(100); const b = await dialEl.boundingBox(); return a && b && a.y === b.y; }).toBe(true);
  const dial = await dialEl.boundingBox();
  // tutto a sinistra: le più antiche
  await page.mouse.click(dial.x + 2, dial.y + 40);
  await expect.poll(() => page.evaluate(() => Number(topRow().dataset.y))).toBeLessThan(-2000);
  // verso destra: il Novecento
  await page.mouse.click(dial.x + dial.width * 0.75, dial.y + 40);
  const year = await page.evaluate(() => yearAtPos(Number(document.getElementById('tlRange').value) / 10));
  await expect.poll(() => page.evaluate(() => Number(topRow().dataset.y))).toBeGreaterThanOrEqual(year - 1);
  // in cima si legge una riga di quell'anno, non coperta dal titolo della sezione
  const covered = await page.evaluate(() => {
    const row = topRow();
    const head = row.closest('.tl-group').querySelector('.tl-group-h').getBoundingClientRect();
    return row.getBoundingClientRect().top < head.bottom - 2;
  });
  expect(covered).toBe(false);
  // scorrendo la lista fino in fondo il cursore arriva a oggi
  await list.evaluate(l => { l.scrollTop = l.scrollHeight; });
  await expect.poll(() => page.locator('#tlMarker b').textContent()).toMatch(/^20\d\d$/);
});

test('dalla linea del tempo si parte per il viaggio e tornando la curiosità risulta visitata', async ({ page }) => {
  await openApp(page);
  await page.click('#openExplore');
  const row = page.locator('#tlList .tl-row').nth(10);
  const id = await row.getAttribute('data-id');
  await row.click();
  await expect(page.locator('#journey')).toBeVisible();
  await page.click('#jClose');
  await expect(page.locator('#journey')).toBeHidden();
  await expect(page.locator('#explore')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator(`#tlList .tl-row[data-id="${id}"]`)).toHaveClass(/\bv\b/);
  await expect(page.locator('#tlCount')).toHaveText(`1 visitate su ${FACTS.length}`);
  // «solo da visitare» la toglie dall'elenco
  await page.check('#tlUnvisited');
  await expect(page.locator('#tlList .tl-row')).toHaveCount(FACTS.length - 1);
  await expect(page.locator(`#tlList .tl-row[data-id="${id}"]`)).toHaveCount(0);
  // il tasto indietro chiude il pannello
  await page.goBack();
  await expect(page.locator('#explore')).toHaveAttribute('aria-hidden', 'true');
});

test('i percorsi: tappe esistenti, in ordine di tempo, senza ripetizioni', async ({ page }) => {
  await openApp(page);
  const paths = await page.evaluate(() => PATHS.map(p => ({
    id: p.id, ids: p.ids, years: p.ids.map(id => { const f = ALL_SEEDS.find(x => x.id === id); return f ? factYear(f) : null; }),
  })));
  expect(paths.length).toBeGreaterThanOrEqual(5);
  for (const p of paths){
    expect(p.years, `${p.id}: tappe inesistenti`).not.toContain(null);
    expect(p.ids.length).toBeGreaterThanOrEqual(6);
    expect(new Set(p.ids).size).toBe(p.ids.length);
    expect(p.years, `${p.id}: tappe fuori ordine`).toEqual([...p.years].sort((a, b) => a - b));
  }
});

test('un percorso porta di tappa in tappa e, completato, va nel passaporto', async ({ page }) => {
  await openApp(page);
  await page.click('#openExplore');
  await page.click('#tabPaths');
  const card = page.locator('.path-card').filter({ hasText: 'Storia a tavola' });
  await expect(card.locator('.path-go')).toHaveText('Parti');
  await card.locator('.path-go').click();
  const ids = await page.evaluate(() => findPath('tavola').ids);
  expect(await page.evaluate(() => journey.fact.id)).toBe(ids[0]);
  await page.click('#jNext'); // salta il viaggio negli anni
  await expect(page.locator('#jStage .j-kicker')).toHaveText('Percorso «Storia a tavola» · tappa 1 di 8');
  // all'ultima tappa la prossima fermata del percorso è in evidenza, e non si ripete sotto
  await page.evaluate(() => goToStep(journey.steps.length - 1));
  const next = page.locator('.j-path-next [data-hop]');
  await expect(next).toHaveAttribute('data-hop', ids[1]);
  await expect(page.locator(`#jStage [data-hop="${ids[1]}"]`)).toHaveCount(1);
  await next.click();
  expect(await page.evaluate(() => journey.path.index)).toBe(1);
  // tutte le altre tappe, poi si chiude
  await page.evaluate(ids => ids.slice(2).forEach(id => travelTo(id)), ids);
  await page.evaluate(() => goToStep(journey.steps.length - 1));
  await expect(page.locator('#jStage')).toContainText('Percorso «Storia a tavola» completato!');
  await expect(page.locator('#toast')).toContainText('Percorso «Storia a tavola» completato!');
  const passport = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-passport-v1')));
  expect(passport.paths).toEqual(['tavola']);
  expect(passport.done).toContain('percorso');
  await page.click('#jClose');
  await expect(card).toHaveClass(/done/);
  await expect(card.locator('.path-go')).toHaveText('Rifai il percorso');
});

test('andando altrove si esce dal percorso; «Continua» riparte dalla prima tappa non vista', async ({ page }) => {
  await openApp(page);
  const ids = await page.evaluate(() => findPath('tempo').ids);
  await page.evaluate(id => openJourney(id, null, { path: { id: 'tempo', index: 0 } }), ids[0]);
  await page.evaluate(() => travelTo('f-1'));
  expect(await page.evaluate(() => journey.path)).toBeNull();
  await page.evaluate(() => closeJourney(false));
  await page.click('#openExplore');
  await page.click('#tabPaths');
  const card = page.locator('.path-card').filter({ hasText: 'Misurare il tempo' });
  await expect(card.locator('.path-go')).toHaveText('Continua');
  await expect(card.locator('.path-strip i.v')).toHaveCount(1);
  await card.locator('.path-go').click();
  expect(await page.evaluate(() => [journey.fact.id, journey.path.index])).toEqual([ids[1], 1]);
});
