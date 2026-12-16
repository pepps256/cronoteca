const { test, expect, openApp } = require('./fixtures');

// tocca la mappa nel punto (lat, lon) dato, convertendolo in coordinate dello schermo
async function tapAt(page, lat, lon){
  const xy = await page.evaluate(([lat, lon]) => {
    const svg = document.querySelector('#wMap svg');
    const pt = svg.createSVGPoint();
    pt.x = lon + 180; pt.y = 90 - lat;
    const p = pt.matrixTransform(svg.getScreenCTM());
    return [p.x, p.y];
  }, [lat, lon]);
  await page.mouse.click(xy[0], xy[1]);
}

test('dove è successo: il luogo è coperto, il tocco avvicina, i punti seguono la distanza', async ({ page, context }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('.g-card [data-q="whereDaily"]');
  await expect(page.locator('#qWhere')).toHaveText('Dove è successo? · sfida di oggi');
  const rounds = await page.evaluate(() => quiz.rounds.map(r => ({ id: r.fact.id, place: r.fact.place })));
  expect(rounds).toHaveLength(5);
  // cinque luoghi diversi
  expect(new Set(rounds.map(r => r.place.name)).size).toBe(5);

  // la sfida è uguale su un altro telefono
  const other = await context.newPage();
  await openApp(other);
  await other.click('#openQuiz');
  await other.click('.g-card [data-q="whereDaily"]');
  expect(await other.evaluate(() => quiz.rounds.map(r => r.fact.id))).toEqual(rounds.map(r => r.id));
  await other.close();

  // prima del tocco non si conferma
  await expect(page.locator('#wCheck')).toBeDisabled();
  await expect(page.locator('[data-q="wout"]')).toBeDisabled();

  // prima manche: tocco sul luogo giusto (prima sul mondo, che avvicina, poi preciso)
  const p = rounds[0].place;
  await tapAt(page, p.lat, p.lon);
  expect(await page.evaluate(() => quiz.wZoom)).toBe(1);
  await page.click('[data-q="win"]');
  await tapAt(page, p.lat, p.lon);
  await page.click('#wCheck');
  await expect(page.locator('#quiz .w-place')).toHaveText(p.name);
  await expect(page.locator('#quiz .j-kicker')).toContainText('+1000 punti');
  await page.click('[data-q="next"]');

  // le altre: dall'altra parte del mondo
  for (let i = 1; i < 5; i++){
    const q = rounds[i].place;
    await expect(page.locator('#wCheck')).toBeDisabled();
    await expect(page.locator('[data-q="wout"]')).toBeDisabled(); // ogni manche riparte dal mondo
    await tapAt(page, -q.lat * 0.5, q.lon > 0 ? q.lon - 170 : q.lon + 170);
    await page.click('#wCheck');
    expect(await page.evaluate(() => quiz.rounds[quiz.index].km)).toBeGreaterThan(5000);
    await page.click('[data-q="next"]');
  }
  const total = await page.evaluate(() => quiz.total);
  expect(total).toBeGreaterThanOrEqual(1000);
  expect(total).toBeLessThan(1200);
  await expect(page.locator('#quiz .q-total')).toHaveText(total.toLocaleString('it-IT'));
  await expect(page.locator('#qDock .q-main')).toHaveText('Gioca una partita libera');
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
  expect(stats.whereDaily.score).toBe(total);
  expect(stats.whereDaily.marks[0]).toBe(1000);
  expect(stats.whereGames).toBe(1);

  // tornando all'inizio la sfida risulta fatta
  await page.click('#qClose');
  await page.click('#openQuiz');
  await expect(page.locator('.g-card[data-game="where"] .g-status')).toContainText(`Sfida di oggi completata: ${total.toLocaleString('it-IT')} punti`);
  await expect(page.locator('.g-card [data-q="whereDaily"]')).toHaveCount(0);
  await page.click('.g-card [data-q="where"]');
  await expect(page.locator('#qWhere')).toHaveText('Dove è successo? · partita libera');
});

test('dove è successo: si gioca anche con la tastiera', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('.g-card [data-q="where"]');
  const map = page.locator('#wMap');
  await expect(map).toBeFocused();
  await page.keyboard.press('ArrowRight'); // il primo tasto mette il punto al centro
  await expect(page.locator('#wCheck')).toBeEnabled();
  await expect(page.locator('#wSpot')).toContainText('Punto scelto:');
  const before = await page.evaluate(() => quiz.rounds[0].spot.x);
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => quiz.rounds[0].spot.x)).toBeGreaterThan(before);
  await page.keyboard.press('+');
  expect(await page.evaluate(() => quiz.wZoom)).toBe(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('#quiz .w-place')).toBeVisible();
});

test('il nome del luogo è coperto nel testo, anche come aggettivo', async ({ page }) => {
  await openApp(page);
  const out = await page.evaluate(() => [
    maskedPlaceText('I veneziani costruirono Venezia sulle isole.', { name: 'Venezia' }),
    maskedPlaceText('Gli spartani di Sparta.', { name: 'Sparta' }),
    maskedPlaceText('Una scienziata ad Alessandria, in Egitto.', { name: "Alessandria d'Egitto" }),
    maskedPlaceText('Un mare in tempesta.', { name: 'Mare di Weddell' }),
  ]);
  expect(out[0]).not.toMatch(/venez/i);
  expect(out[0].match(/q-mask"/g)).toHaveLength(2);
  expect(out[1]).not.toMatch(/spart/i);
  expect(out[2]).not.toMatch(/Alessandria|Egitto/);
  expect(out[3]).toBe('Un mare in tempesta.');
  // distanze: Roma–Parigi circa 1100 km
  const km = await page.evaluate(() => geoKm({ lat: 41.9, lon: 12.5 }, { lat: 48.86, lon: 2.35 }));
  expect(km).toBeGreaterThan(1080);
  expect(km).toBeLessThan(1120);
  expect(await page.evaluate(() => [wherePoints(10), wherePoints(25), wherePoints(30000)])).toEqual([1000, 1000, 0]);
});

test('il record di Dove è successo finisce nel backup e si unisce', async ({ page }) => {
  await openApp(page, { 'cronoteca-quiz-v1': { whereBest: 3000, whereDaily: { date: '2026-03-01', score: 2000, marks: [1000, 1000, 0, 0, 0] } } });
  const merged = await page.evaluate(() => {
    mergeQuizStats({ whereBest: 99999, whereDaily: { date: '2026-03-05', score: 99999, marks: [1, 2, 3, 4, 5, 6, 7] } });
    const s = JSON.parse(localStorage.getItem('cronoteca-quiz-v1'));
    return [s.whereBest, s.whereDaily];
  });
  expect(merged).toEqual([5000, { date: '2026-03-05', score: 5000, marks: [1, 2, 3, 4, 5] }]);
});
