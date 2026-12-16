const { test, expect, openApp } = require('./fixtures');

// risponde a una manche scegliendo l'anno dato (senza trascinare: si usa lo stato del gioco)
async function answer(page, year){
  await expect(page.locator('#qConfirm')).toBeVisible();
  await page.evaluate(y => { quiz.guess = y; updateGuess(true); }, year);
  await page.click('#qConfirm');
}
async function currentFact(page){
  return page.evaluate(() => { const r = quiz.rounds[quiz.index]; return { id: r.fact.id, year: r.fact.year, num: factYear(r.fact) }; });
}

test('la sfida di oggi: cinque curiosità, una per epoca, uguali a ogni apertura', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  const quizEl = page.locator('#quiz');
  await expect(quizEl).toBeVisible();
  await expect(quizEl.locator('.j-title')).toHaveText('Quattro giochi, una sfida nuova ogni giorno');
  await expect(quizEl.locator('.g-card')).toHaveCount(4);
  await expect(quizEl.locator('.g-card[data-game="year"] .g-status')).toHaveText('La sfida di oggi ti aspetta');
  await page.click('[data-q="daily"]');
  const rounds = await page.evaluate(() => quiz.rounds.map(r => ({ id: r.fact.id, era: r.fact.era, title: r.fact.title })));
  expect(rounds).toHaveLength(5);
  expect(new Set(rounds.map(r => r.era)).size).toBe(5);
  // il titolo non deve suggerire l'anno
  rounds.forEach(r => expect(r.title).not.toMatch(/\d/));
  // si vedono titolo e testo, ma non l'anno
  await expect(quizEl.locator('.j-title')).toHaveText(rounds[0].title);
  const fact = await page.evaluate(id => findFact(id), rounds[0].id);
  await expect(quizEl.locator('.q-text')).toBeVisible();
  await expect(quizEl.locator('.q-text')).not.toContainText(fact.year);
  await expect(quizEl.locator('.j-kicker')).not.toContainText(fact.year);

  // riaprendo, la sfida è la stessa
  await page.click('#qClose');
  await expect(quizEl).toBeHidden();
  await page.click('#openQuiz');
  await page.click('[data-q="daily"]');
  const again = await page.evaluate(() => quiz.rounds.map(r => r.fact.id));
  expect(again).toEqual(rounds.map(r => r.id));
});

test('punti: anno giusto 1000, più lontano meno punti; alla fine il risultato resta', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('[data-q="daily"]');
  const quizEl = page.locator('#quiz');

  // prima manche: l'anno esatto (per un secolo o un intervallo va bene qualsiasi anno dentro)
  let f = await currentFact(page);
  await answer(page, f.num);
  await expect(quizEl.locator('.j-kicker')).toHaveText('Centrato! · +1000 punti');
  await expect(quizEl.locator('.j-year')).toHaveText(f.year);
  await expect(quizEl.locator('.q-text')).toBeVisible();
  await page.click('[data-q="next"]');

  // seconda manche: un po' lontano, meno di 1000 ma più di 0
  f = await currentFact(page);
  const span = await page.evaluate(y => yearSpan(y), f.year);
  await answer(page, span[1] >= 2000 ? span[0] - 10 : span[1] + 10);
  const pts = await page.evaluate(() => quiz.rounds[1].points);
  expect(pts).toBeGreaterThan(0);
  expect(pts).toBeLessThan(1000);
  await expect(quizEl.locator('.q-diff')).toContainText('10 anni');
  await page.click('[data-q="next"]');

  // le altre: lontanissimo
  for (let i = 2; i < 5; i++){
    f = await currentFact(page);
    await answer(page, f.num > 0 ? -3000 : 2000);
    await page.click('[data-q="next"]');
  }
  await expect(quizEl.locator('.q-recap li')).toHaveCount(5);
  const total = await page.evaluate(() => quiz.total);
  expect(total).toBe(1000 + pts + (await page.evaluate(() => quiz.rounds.slice(2).reduce((s, r) => s + r.points, 0))));
  await expect(quizEl.locator('.q-total')).toHaveText(total.toLocaleString('it-IT'));

  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
  expect(stats.games).toBe(1);
  expect(stats.best).toBe(total);
  expect(stats.exact).toBe(1);
  expect(stats.streak).toBe(1);
  expect(stats.daily.score).toBe(total);
  // il traguardo del passaporto
  const passport = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-passport-v1')));
  expect(passport.done).toContain('occhio');
  await expect(page.locator('#toast')).toContainText('Occhio per le date');

  // riaprendo, la sfida di oggi risulta fatta e si può giocare libero
  await page.click('#qClose');
  await page.click('#openQuiz');
  const yearCard = quizEl.locator('.g-card[data-game="year"] .g-status');
  await expect(yearCard).toContainText('Sfida di oggi completata');
  await expect(yearCard).toContainText(total.toLocaleString('it-IT'));
  await page.click('[data-q="free"]');
  await expect(page.locator('#qConfirm')).toBeVisible();
  await expect(page.locator('#qWhere')).toContainText('partita libera');
});

test('il segnalino si trascina e i pulsanti spostano l\'anno, saltando l\'anno zero', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('[data-q="daily"]');
  const dial = await page.locator('#quiz .q-dial').boundingBox();
  await page.mouse.click(dial.x + dial.width * 0.98, dial.y + 24);
  const right = await page.evaluate(() => quiz.guess);
  expect(right).toBeGreaterThan(1950);
  await expect(page.locator('#qConfirm')).toHaveText(`Conferma ${right}`);
  await page.mouse.click(dial.x + dial.width * 0.02, dial.y + 24);
  expect(await page.evaluate(() => quiz.guess)).toBeLessThan(-2000);

  await page.evaluate(() => { quiz.guess = 1950; updateGuess(true); });
  await page.click('#qMinus');
  await expect(page.locator('#qGuessYear')).toHaveText('1949');
  await page.click('#qPlus');
  await page.click('#qPlus');
  await expect(page.locator('#qGuessYear')).toHaveText('1951');
  // l'anno zero non esiste; lontano nel passato i pulsanti spostano di 10 anni
  expect(await page.evaluate(() => [addYears(1, -1), addYears(-1, 1), addYears(2, -10), quizStep(-500), quizStep(1900)]))
    .toEqual([-1, 1, -9, 10, 1]);
  // con la tastiera: Invio conferma
  await page.locator('#qRange').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-q="next"]')).toBeVisible();
});

test('dalla risposta si parte per il viaggio e si torna al gioco; indietro chiude il gioco', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('[data-q="daily"]');
  await page.click('#qConfirm');
  const id = await page.evaluate(() => quiz.rounds[0].fact.id);
  await page.click('[data-q="travel"]');
  await expect(page.locator('#journey')).toBeVisible();
  expect(await page.evaluate(() => journey.fact.id)).toBe(id);
  await page.goBack();
  await expect(page.locator('#journey')).toBeHidden();
  await expect(page.locator('#quiz')).toBeVisible();
  await expect(page.locator('[data-q="travel"]')).toBeFocused();
  await page.goBack();
  await expect(page.locator('#quiz')).toBeHidden();
  await expect(page.locator('#openQuiz')).toBeFocused();
});

test('il risultato si condivide come testo con i quadratini', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await page.evaluate(() => { delete Navigator.prototype.share; });
  await page.click('#openQuiz');
  await page.click('[data-q="daily"]');
  for (let i = 0; i < 5; i++){ await page.click('#qConfirm'); await page.click('[data-q="next"]'); }
  await page.click('[data-q="share"]');
  await expect(page.locator('#toast')).toHaveText('Risultato copiato: incollalo dove vuoi');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Indovina l\'anno');
  expect(text).toMatch(/[🟩🟨🟧🟥]{5}/u);
  // il link porta le stesse curiosità e il punteggio da battere
  expect(text).toMatch(/\?sfida=a\d+(\.\d+){4}&p=\d+$/);
});

test('il link ?gioco apre direttamente il gioco, e il passaporto ne mostra i numeri', async ({ page }) => {
  await openApp(page, { 'cronoteca-quiz-v1': { games: 3, best: 3200, exact: 2, streak: 1, bestStreak: 3, lastDaily: '2026-01-01' } });
  await page.goto('/?gioco');
  await expect(page.locator('#quiz')).toBeVisible();
  await page.click('#qClose');
  await page.click('#openPassport');
  await expect(page.locator('#passport .pp-quiz')).toContainText('3 partite · record 3200 punti · 2 anni centrati');
  await page.click('#passport .pp-play');
  await expect(page.locator('#quiz')).toBeVisible();
});

test('i punteggi del gioco finiscono nel backup e si uniscono', async ({ page }) => {
  await openApp(page, { 'cronoteca-quiz-v1': { games: 2, best: 2500, exact: 1, streak: 2, bestStreak: 2, lastDaily: '2026-03-02' } });
  const merged = await page.evaluate(() => {
    mergeQuizStats({ games: 5, best: 1800, exact: 4, streak: 1, bestStreak: 1, lastDaily: '2026-03-10', best_extra: 'x' });
    return JSON.parse(localStorage.getItem('cronoteca-quiz-v1'));
  });
  expect(merged).toMatchObject({ games: 5, best: 2500, exact: 4, streak: 1, bestStreak: 2, lastDaily: '2026-03-10' });
  expect(merged.best_extra).toBeUndefined();
});

test('nel testo da indovinare anni, secoli e numeri romani sono nascosti', async ({ page }) => {
  await openApp(page);
  const out = await page.evaluate(() => {
    const plain = html => { const d = document.createElement('div'); d.innerHTML = html; d.querySelectorAll('.sr-only').forEach(e => e.remove()); return d.textContent; };
    const cases = [
      'Fondata nel 753 a.C. sul Palatino',
      'Venduta dal 1886 in farmacia',
      'Nel XIV secolo e nel Cinquecento, sotto Federico II',
      'Negli anni Venti e nel ventesimo secolo',
      'Tra 50.000 persone, 7 giorni e mille dubbi',
      'Valeva 1936,27 lire, a 11 000 metri, congelava a 100 gradi',
      'Creato nel 1990-91, circa 500 anni prima di Colombo, nell\'800 e il 711',
    ];
    // resta un anno se si vedono quattro cifre di fila, o tre cifre dopo «nel», «del», «il»…
    const yearLike = /(?<![\d.,]|\d\s)\d{4}(?![\d.,]|\s\d{3})|\b(?:nel|del|dal|al|il)\s\d{3}\b|\b[IVX]{2,}\b|[ad]\.C\./;
    const pool = quizPool().filter(f => yearLike.test(plain(maskedQuizText(f.text))));
    return { masked: cases.map(c => plain(maskedQuizText(c))), leaks: pool.map(f => f.id), escaped: maskedQuizText('<b>1500</b>') };
  });
  expect(out.masked[0]).toBe('Fondata nel •••• sul Palatino');
  expect(out.masked[1]).toBe('Venduta dal •••• in farmacia');
  expect(out.masked[2]).toBe('Nel •••• e nel ••••, sotto Federico ••••');
  expect(out.masked[3]).toBe('Negli •••• e nel ••••');
  // i numeri che non sono date restano
  expect(out.masked[4]).toContain('50.000');
  expect(out.masked[4]).toContain('7 giorni');
  expect(out.masked[5]).toBe('Valeva 1936,27 lire, a 11 000 metri, congelava a 100 gradi');
  expect(out.masked[6]).toBe('Creato nel ••••, circa •••• anni prima di Colombo, nell\'•••• e il ••••');
  expect(out.leaks).toEqual([]);
  expect(out.escaped).not.toContain('<b>');
});

test('gli errori vanno nel ripasso, e indovinandoli escono', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  // senza errori non c'è il ripasso
  await expect(page.locator('[data-q="review"]')).toHaveCount(0);
  await page.click('[data-q="free"]');
  // la prima molto lontana, le altre giuste
  const first = await currentFact(page);
  await answer(page, first.num > 0 ? -2900 : 2000);
  await expect(page.locator('#quiz .q-review')).toHaveText('Finisce tra gli errori da ripassare.');
  for (let i = 1; i < 5; i++){
    await page.click('[data-q="next"]');
    await answer(page, (await currentFact(page)).num);
    await expect(page.locator('#quiz .q-review')).toHaveCount(0);
  }
  await page.click('[data-q="next"]');
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
  expect(stats.review).toEqual([first.id]);
  expect(stats.games).toBe(1);
  const best = stats.best;

  // il ripasso ripropone l'errore; indovinato, esce, e non conta come partita
  await page.click('[data-q="review"]');
  await expect(page.locator('#qWhere')).toContainText('ripasso');
  expect((await currentFact(page)).id).toBe(first.id);
  await expect(page.locator('#quiz .q-text')).toBeVisible();
  await answer(page, first.num);
  await expect(page.locator('#quiz .q-review')).toHaveText('Imparata: esce dal ripasso.');
  await page.click('[data-q="next"]');
  await expect(page.locator('#quiz .q-note')).toContainText('non resta niente da ripassare');
  await expect(page.locator('[data-q="review"]')).toHaveCount(0);
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
  expect(after.review).toEqual([]);
  expect(after.games).toBe(1);
  expect(after.best).toBe(best);
});

test('il ripasso finisce nel backup e si unisce, senza voci strane', async ({ page }) => {
  await openApp(page, { 'cronoteca-quiz-v1': { games: 1, review: ['f-1', 'f-2'] } });
  const merged = await page.evaluate(() => {
    mergeQuizStats({ review: ['f-2', 'f-3', 42, '<b>'] });
    return JSON.parse(localStorage.getItem('cronoteca-quiz-v1')).review;
  });
  expect(merged).toEqual(['f-1', 'f-2', 'f-3']);
});

// «Metti in ordine»: ordina le carte della manche corrente (giusto o al contrario)
async function orderIds(page, reverse = false){
  const ids = await page.evaluate(() => quiz.rounds[quiz.index].facts.slice().sort((a, b) => factYear(a) - factYear(b)).map(f => f.id));
  return reverse ? ids.reverse() : ids;
}

test('metti in ordine: quattro curiosità lontane nel tempo, date coperte, punti per coppie', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('.g-card [data-q="order"]');
  const quizEl = page.locator('#quiz');
  await expect(quizEl.locator('.o-card')).toHaveCount(4);
  await expect(page.locator('#qWhere')).toHaveText('Metti in ordine · partita libera');
  // carte diverse fra le manche, anni ben separati, nessuna data in vista
  const rounds = await page.evaluate(() => quiz.rounds.map(r => r.facts.map(f => ({ id: f.id, year: f.year, span: yearSpan(f.year) }))));
  expect(rounds).toHaveLength(5);
  expect(new Set(rounds.flat().map(f => f.id)).size).toBe(20);
  for (const set of rounds){
    const spans = set.map(f => f.span).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < spans.length; i++) expect(spans[i][0] - spans[i - 1][1]).toBeGreaterThanOrEqual(25);
  }
  for (const f of rounds[0]) await expect(quizEl.locator(`.o-card[data-o="${f.id}"]`)).not.toContainText(f.year);

  // finché non le hai messe tutte non si controlla; ritoccare toglie, ↺ ricomincia
  const right = await orderIds(page);
  const check = page.locator('#oCheck');
  await page.click(`.o-card[data-o="${right[0]}"]`);
  await expect(check).toBeDisabled();
  await expect(check).toHaveText('Ne mancano 3');
  await expect(quizEl.locator(`.o-card[data-o="${right[0]}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.click(`.o-card[data-o="${right[0]}"]`);
  await expect(quizEl.locator('.o-card[aria-pressed="true"]')).toHaveCount(0);
  await page.click(`.o-card[data-o="${right[1]}"]`);
  await page.click('[data-q="reset"]');
  await expect(check).toHaveText('Ne mancano 4');

  // ordine perfetto: 1000 punti
  for (const id of right) await page.click(`.o-card[data-o="${id}"]`);
  await expect(check).toBeEnabled();
  await check.click();
  await expect(quizEl.locator('.j-kicker')).toContainText('Ordine perfetto');
  await expect(quizEl.locator('.o-result li.ok')).toHaveCount(4);
  await expect(quizEl.locator('.o-result')).toContainText(rounds[0].find(f => f.id === right[0]).year);
  expect(await page.evaluate(() => quiz.rounds[0].points)).toBe(1000);
  await page.click('[data-q="next"]');

  // al contrario: 0 coppie su 6
  for (const id of await orderIds(page, true)) await page.click(`.o-card[data-o="${id}"]`);
  await check.click();
  await expect(quizEl.locator('.j-title')).toHaveText("0 coppie su 6 nell'ordine giusto");
  // scambiando solo le prime due: 5 coppie su 6, 833 punti
  await page.click('[data-q="next"]');
  const almost = await orderIds(page);
  [almost[0], almost[1]] = [almost[1], almost[0]];
  for (const id of almost) await page.click(`.o-card[data-o="${id}"]`);
  await check.click();
  await expect(quizEl.locator('.j-kicker')).toContainText('Quasi perfetto · +833 punti');
  for (let r = 3; r < 5; r++){
    await page.click('[data-q="next"]');
    for (const id of await orderIds(page)) await page.click(`.o-card[data-o="${id}"]`);
    await check.click();
  }
  await page.click('[data-q="next"]');
  await expect(quizEl.locator('.q-total')).toHaveText('3833');
  // alla prima partita non si parla di record
  await expect(quizEl.locator('.j-kicker')).toHaveText('Metti in ordine');
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
  expect(stats).toMatchObject({ orderGames: 1, orderBest: 3833 });
  // la sfida di oggi resta da fare
  expect(stats.daily).toBeFalsy();
});

test('il record di Metti in ordine finisce nel backup e si unisce', async ({ page }) => {
  await openApp(page, { 'cronoteca-quiz-v1': { games: 1, orderGames: 2, orderBest: 3000 } });
  const merged = await page.evaluate(() => {
    mergeQuizStats({ orderGames: 5, orderBest: 2500 });
    mergeQuizStats({ orderBest: 999999 });
    return JSON.parse(localStorage.getItem('cronoteca-quiz-v1'));
  });
  // un record impossibile non supera il massimo della partita
  expect(merged).toMatchObject({ orderGames: 5, orderBest: 5000 });
});

test('partita libera su un\'epoca o un tema: solo curiosità di quell\'argomento', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  const select = page.locator('#qTopic');
  await expect(select).toHaveValue('');
  await select.selectOption('era:medioevo');
  await expect(page.locator('.g-card[data-game="year"] [data-q="free"]')).toHaveText('o una partita libera: Medioevo');
  await page.click('.g-card[data-game="year"] [data-q="free"]');
  await expect(page.locator('#qWhere')).toHaveText("Indovina l'anno · partita libera · Medioevo");
  const eras = await page.evaluate(() => quiz.rounds.map(r => r.fact.era));
  expect(eras).toEqual(Array(5).fill('medioevo'));

  // il tema resta scelto per le partite successive
  await page.click('#qClose');
  await page.click('#openQuiz');
  await expect(page.locator('#qTopic')).toHaveValue('era:medioevo');
  await page.locator('#qTopic').selectOption('tema:cibo');
  await page.click('.g-card[data-game="year"] [data-q="free"]');
  const facts = await page.evaluate(() => quiz.rounds.map(r => ({ themes: r.fact.themes, id: r.fact.id })));
  expect(facts).toHaveLength(5);
  facts.forEach(f => expect(f.themes).toContain('cibo'));
  expect(new Set(facts.map(f => f.id)).size).toBe(5);

  // la sfida di oggi non cambia con l'argomento scelto
  await page.click('#qClose');
  await page.click('#openQuiz');
  await page.click('[data-q="daily"]');
  await expect(page.locator('#qWhere')).toHaveText("Indovina l'anno · sfida di oggi");
  expect(new Set(await page.evaluate(() => quiz.rounds.map(r => r.fact.era))).size).toBe(5);
});

test('metti in ordine: la sfida di oggi è uguale per tutti e si gioca una volta', async ({ page, context }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.click('.g-card [data-q="orderDaily"]');
  await expect(page.locator('#qWhere')).toHaveText('Metti in ordine · sfida di oggi');
  const first = await page.evaluate(() => quiz.rounds.map(r => r.facts.map(f => f.id)));
  expect(first).toHaveLength(5);

  // su un altro telefono (un'altra pagina, dati vuoti) la sfida è la stessa
  const other = await context.newPage();
  await openApp(other);
  await other.click('#openQuiz');
  await other.click('.g-card [data-q="orderDaily"]');
  expect(await other.evaluate(() => quiz.rounds.map(r => r.facts.map(f => f.id)))).toEqual(first);
  await other.close();

  // giocata: perfetta la prima manche, poi al contrario
  for (let r = 0; r < 5; r++){
    for (const id of await orderIds(page, r > 0)) await page.click(`.o-card[data-o="${id}"]`);
    await page.click('#oCheck');
    await page.click('[data-q="next"]');
  }
  await expect(page.locator('#quiz .q-total')).toHaveText('1000');
  await expect(page.locator('#qDock .q-main')).toHaveText('Gioca una partita libera');
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
  expect(stats.orderDaily).toMatchObject({ score: 1000, marks: [1000, 0, 0, 0, 0] });

  // tornando all'inizio la sfida risulta fatta, e il bottone porta a una partita libera
  await page.click('#qClose');
  await page.click('#openQuiz');
  await expect(page.locator('.g-card[data-game="order"] .g-status')).toContainText('Sfida di oggi completata: 1000 punti su 5000 🟩🟥🟥🟥🟥');
  await expect(page.locator('.g-card [data-q="orderDaily"]')).toHaveCount(0);
  await page.click('.g-card [data-q="order"]');
  await expect(page.locator('#qWhere')).toHaveText('Metti in ordine · partita libera');
});

test('la sfida di oggi di Metti in ordine finisce nel backup e si unisce', async ({ page }) => {
  await openApp(page, { 'cronoteca-quiz-v1': { orderDaily: { date: '2026-03-01', score: 2000, marks: [1000, 1000, 0, 0, 0] } } });
  const merged = await page.evaluate(() => {
    mergeQuizStats({ orderDaily: { date: '2026-03-05', score: 99999, marks: [1, 2, 3, 4, 5, 6, 7] } });
    mergeQuizStats({ orderDaily: { date: '2026-02-01', score: 10, marks: [] } });
    return JSON.parse(localStorage.getItem('cronoteca-quiz-v1')).orderDaily;
  });
  expect(merged).toEqual({ date: '2026-03-05', score: 5000, marks: [1, 2, 3, 4, 5] });
});
