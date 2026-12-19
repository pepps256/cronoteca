const { test, expect, openApp, fixDate } = require('./fixtures');

test('vero o falso: dieci affermazioni, uguali su ogni telefono, che si controllano con i dati', async ({ page, context }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await expect(page.locator('.g-card')).toHaveCount(4);
  await page.click('.g-card [data-q="tfDaily"]');
  await expect(page.locator('#qWhere')).toHaveText('Vero o falso? · sfida di oggi');
  const rounds = await page.evaluate(() => quiz.rounds.map(r => ({ id: r.fact.id, claim: r.claim })));
  expect(rounds).toHaveLength(10);
  expect(new Set(rounds.map(r => r.id)).size).toBe(10);

  // ogni affermazione è davvero vera o falsa secondo i dati della curiosità
  const checks = await page.evaluate(() => quiz.rounds.map(r => {
    const f = r.fact, c = r.claim;
    if (c.kind === 'place') return (c.place === f.place.name) === c.truth;
    if (c.kind === 'century'){
      const s = yearSpan(f.year);
      const label = centuryLabel(centuryOf(s[0]));
      return c.text.includes(`nel ${label}.`) === c.truth;
    }
    const a = findFact(c.anchor);
    const before = factYear(f) < factYear(a);
    return (c.text.includes('prima di') === before) === c.truth;
  }));
  expect(checks).toEqual(Array(10).fill(true));

  // la sfida è uguale su un altro telefono
  const other = await context.newPage();
  await openApp(other);
  await other.click('#openQuiz');
  await other.click('.g-card [data-q="tfDaily"]');
  expect(await other.evaluate(() => quiz.rounds.map(r => [r.fact.id, r.claim.text]))).toEqual(rounds.map(r => [r.id, r.claim.text]));
  await other.close();

  // il luogo è coperto quando si chiede del luogo, la data quando si chiede del tempo
  const first = rounds[0];
  const title = await page.locator('#qStage .j-title').innerHTML();
  if (first.claim.mask === 'date') expect(await page.locator('#qStage .q-text').innerHTML()).not.toMatch(/\b1[0-9]{3}\b(?![^<]*<\/span>)/);
  expect(title.length).toBeGreaterThan(0);

  // si risponde: giuste la metà, sbagliate le altre
  let expected = 0;
  for (let i = 0; i < 10; i++){
    const truth = rounds[i].claim.truth;
    const answer = i % 2 === 0 ? truth : !truth;
    if (answer === truth) expected += 500;
    await page.click(answer ? '.tf-true' : '.tf-false');
    await expect(page.locator('#qStage .j-kicker')).toContainText(answer === truth ? 'Giusto!' : 'Sbagliato');
    await page.click('[data-q="next"]');
  }
  await expect(page.locator('.q-total')).toHaveText(expected.toLocaleString('it-IT'));
  await expect(page.locator('.q-of')).toContainText('5 risposte giuste su 10');
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
  expect(stats.tfGames).toBe(1);
  expect(stats.tfBest).toBe(expected);
  expect(stats.tfDaily.score).toBe(expected);
  expect(stats.avg.tf).toEqual([expected, 1]);

  // la sfida di oggi fatta: sulla scheda c'è il risultato
  await page.click('#qClose');
  await page.click('#openQuiz');
  await expect(page.locator('.g-card[data-game="tf"] .g-status')).toContainText('Sfida di oggi completata');
});

test('vero o falso: il link della sfida porta le stesse affermazioni', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('.g-card [data-q="tf"]');
  const rounds = await page.evaluate(() => quiz.rounds.map(r => [r.fact.id, r.claim.text]));
  for (let i = 0; i < 10; i++){ await page.click('.tf-true'); await page.click('[data-q="next"]'); }
  const url = await page.evaluate(() => challengeUrl());
  expect(url).toMatch(/\?sfida=v[\d.]+&p=\d+/);
  await page.goto(url.replace(/^https?:\/\/[^/]+\//, '/'));
  await page.locator('[data-q="challenge"]').click();
  await expect(page.locator('#qWhere')).toHaveText('Vero o falso? · sfida di un amico');
  expect(await page.evaluate(() => quiz.rounds.map(r => [r.fact.id, r.claim.text]))).toEqual(rounds);
});

test('statistiche dei giochi: partite, media, record ed epoche', async ({ page }) => {
  await openApp(page, { 'cronoteca-quiz-v1': {
    games: 4, best: 4200, tfGames: 2, tfBest: 4500,
    avg: { year: [12000, 4], tf: [8000, 2] },
    eraPts: { antichita: [4000, 5], medioevo: [900, 3], moderna: [2000, 2] },
  } });
  await page.click('#openQuiz');
  await page.click('#gameStats summary');
  const row = name => page.locator('.gs-table tbody tr', { hasText: name });
  await expect(row("Indovina l'anno").locator('td')).toHaveText(['4', '3000', '4200 / 5000']);
  await expect(row('Vero o falso?').locator('td')).toHaveText(['2', '4000', '4500 / 5000']);
  await expect(row('Metti in ordine').locator('td')).toHaveText(['0', '–', '–']);
  // la migliore e la più debole tra le epoche con almeno tre curiosità giocate
  await expect(page.locator('.gs-eras li', { hasText: 'Antichità' })).toContainText('la tua migliore');
  await expect(page.locator('.gs-eras li', { hasText: 'Medioevo' })).toContainText('da ripassare');
  await expect(page.locator('.gs-eras li', { hasText: 'Antichità' }).locator('.gs-pct')).toContainText('80%');
  await expect(page.locator('.gs-eras li', { hasText: 'Età moderna' })).not.toContainText('migliore');
});

test('giorni nella storia: traguardi a tempo e il riepilogo del mese', async ({ page, wiki }) => {
  await fixDate(page, wiki, '2026-12-16');
  // sei giorni di fila già fatti, con quattro epoche; oggi il settimo
  const days = {};
  ['10', '11', '12', '13', '14', '15'].forEach((d, i) => {
    days[`2026-12-${d}`] = { t: 2, n: 1, g: 1, e: [['antichita', 'medioevo', 'rinascimento', 'moderna'][i % 4]], c: i === 0 ? ['year', 'order', 'where'] : [] };
  });
  days['2026-11-20'] = { t: 1, n: 1, g: 0, e: ['contemporanea'], c: [] };
  await openApp(page, { 'cronoteca-passport-v1': { journeys: 13, days } });
  const contemporary = await page.evaluate(() => ALL_SEEDS.find(f => f.era === 'contemporanea').id);
  await page.evaluate(id => openJourney(id), contemporary);
  await expect(page.locator('#journey .j-title')).toBeVisible({ timeout: 8000 });
  await page.click('#jClose');

  const p = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-passport-v1')));
  expect(p.days['2026-12-16']).toMatchObject({ t: 1, n: 1, e: ['contemporanea'] });
  expect(p.done).toContain('settimana');
  expect(p.done).toContain('giro');
  expect(p.done).not.toContain('mese');
  expect(p.done).not.toContain('poker');

  await page.click('#openPassport');
  await expect(page.locator('.pp-month .pp-h')).toHaveText('Il tuo dicembre nella storia');
  await expect(page.locator('.pp-month .pp-stats li').first()).toContainText('7');
  await expect(page.locator('.pp-month .pp-stats li').first()).toContainText('giorni con Cronoteca');
  await expect(page.locator('#passportBody .goal', { hasText: 'Un mese nella storia' })).toContainText('7/30 giorni');
});
