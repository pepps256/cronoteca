const { test, expect, openApp } = require('./fixtures');

// apre un viaggio e salta di curiosità in curiosità senza aspettare le animazioni
async function travel(page, ids){
  await page.evaluate(ids => {
    openJourney(ids[0]);
    ids.slice(1).forEach(id => travelTo(id));
    closeJourney(false);
  }, ids);
}
function readPassport(page){
  return page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-passport-v1')));
}

test('il passaporto vuoto invita a partire', async ({ page }) => {
  await openApp(page);
  await page.click('#openPassport');
  const panel = page.locator('#passport');
  await expect(panel).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#passportSub')).toHaveText('Ancora nessun viaggio');
  await expect(panel.locator('.pp-empty')).toBeVisible();
  await expect(panel.locator('.stamp')).toHaveCount(5 + 11);
  await expect(panel.locator('.stamp.locked')).toHaveCount(5 + 11);
  await expect(panel.locator('.goal.done')).toHaveCount(0);
  // il tasto indietro lo chiude
  await page.goBack();
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#openPassport')).toBeFocused();
});

test('ogni viaggio lascia timbri, contatori e traguardi', async ({ page }) => {
  await openApp(page);
  // una curiosità antichissima, poi un salto nell'età contemporanea e un altro indietro
  const ids = await page.evaluate(() => {
    const old = ALL_SEEDS.filter(f => factYear(f) <= -1500)[0];
    const recent = ALL_SEEDS.filter(f => f.era === 'contemporanea' && factYear(f) >= 1900)[0];
    const mid = ALL_SEEDS.filter(f => f.era === 'medioevo')[0];
    return [old.id, recent.id, mid.id];
  });
  await travel(page, ids);
  const p = await readPassport(page);
  expect(p.journeys).toBe(1);
  expect(p.hops).toBe(2);
  expect(p.maxChain).toBe(2);
  expect(p.maxLeap).toBeGreaterThanOrEqual(3000);
  expect(p.visited).toEqual(ids);
  expect(Object.keys(p.eras).sort()).toEqual(['antichita', 'contemporanea', 'medioevo']);
  expect(p.done).toEqual(expect.arrayContaining(['primo', 'mille', 'tremila', 'remoto']));
  expect(p.done).not.toContain('abituale');
  // l'avviso dice cosa si è guadagnato
  await expect(page.locator('#toast')).toContainText('Traguardi: Primo viaggio');
  await expect(page.locator('#toast')).toContainText('Nuovi timbri');

  await page.click('#openPassport');
  const panel = page.locator('#passport');
  await expect(page.locator('#passportSub')).toContainText('In viaggio dal');
  await expect(panel.locator('.pp-stats .pp-num').first()).toHaveText('1');
  await expect(panel.locator('.pp-stats .pp-num').nth(1)).toHaveText('3');
  await expect(panel.locator('.pp-stamps').first().locator('.stamp:not(.locked)')).toHaveCount(3);
  await expect(panel.locator('.goal.done')).toHaveCount(4);

  // rivisitare la stessa curiosità non aggiunge timbri ma conta il viaggio
  await page.click('#closePassport');
  await travel(page, [ids[0]]);
  const again = await readPassport(page);
  expect(again.journeys).toBe(2);
  expect(again.visited).toHaveLength(3);
  expect(again.eras.antichita).toBe(1);
});

test('il passaporto propone un\'epoca mai visitata e ci porta', async ({ page }) => {
  await openApp(page);
  const id = await page.evaluate(() => ALL_SEEDS.find(f => f.era === 'antichita').id);
  await travel(page, [id]);
  await page.click('#openPassport');
  const go = page.locator('#passport .pp-go');
  await expect(go).toContainText('Parti per un\'epoca mai visitata');
  await go.click();
  await expect(page.locator('#journey')).toBeVisible();
  const p = await readPassport(page);
  expect(p.journeys).toBe(2);
  const era = await page.evaluate(id => findFact(id).era, p.visited[1]);
  expect(era).not.toBe('antichita');
  // tornando al presente si ritrova il passaporto aggiornato
  await page.click('#jClose');
  await expect(page.locator('#journey')).toBeHidden();
  await expect(page.locator('#passport')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#passport .pp-stats .pp-num').first()).toHaveText('2');
  await expect(page.locator('#passport .pp-stamps').first().locator('.stamp:not(.locked)')).toHaveCount(2);
});

test('il passaporto viaggia nel backup e si unisce a quello che c\'è', async ({ page }) => {
  const fs = require('fs');
  await openApp(page, {
    'cronoteca-passport-v1': { journeys: 4, hops: 6, years: 9000, maxLeap: 1200, maxChain: 3, oldest: -2500,
      since: '2026-01-05', visited: ['f-1', 'f-2'], eras: { antichita: 2 }, themes: { miti: 1, bogus: 4 }, done: ['primo', 'mille'] },
  });
  await page.click('#openSettings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportBackup')]);
  const content = fs.readFileSync(await download.path());
  const data = JSON.parse(content.toString('utf8'));
  expect(data.passport.journeys).toBe(4);
  expect(data.passport.themes).toEqual({ miti: 1 });

  // su un altro telefono c'è già un viaggio: i dati si sommano senza perdere niente
  await openApp(page, {
    'cronoteca-passport-v1': { journeys: 1, visited: ['f-9'], eras: { medioevo: 1 }, since: '2026-11-01', done: ['primo'] },
  });
  await page.click('#openSettings');
  await page.setInputFiles('#importFile', { name: 'backup.json', mimeType: 'application/json', buffer: content });
  await expect(page.locator('#toast')).toHaveText('Passaporto aggiornato dal backup');
  const p = await readPassport(page);
  expect(p.journeys).toBe(4);
  expect(p.since).toBe('2026-01-05');
  expect(p.visited.sort()).toEqual(['f-1', 'f-2', 'f-9']);
  expect(p.eras).toEqual({ antichita: 2, medioevo: 1 });
  expect(p.done).toEqual(expect.arrayContaining(['primo', 'mille', 'remoto']));
  await page.setInputFiles('#importFile', { name: 'backup.json', mimeType: 'application/json', buffer: content });
  await expect(page.locator('#toast')).toHaveText('Il backup non contiene niente di nuovo');
});
