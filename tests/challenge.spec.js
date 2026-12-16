const { test, expect, openApp } = require('./fixtures');

// gioca la partita in corso fino alla fine, nel modo più rapido
async function playToEnd(page){
  const mode = await page.evaluate(() => quiz.mode);
  for (let i = 0; i < 5; i++){
    if (mode === 'order'){
      for (const id of await page.evaluate(() => quiz.rounds[quiz.index].facts.map(f => f.id))) await page.click(`.o-card[data-o="${id}"]`);
      await page.click('#oCheck');
    } else if (mode === 'where'){
      await page.focus('#wMap');
      await page.keyboard.press('ArrowUp');
      await page.click('#wCheck');
    } else await page.click('#qConfirm');
    await page.click('[data-q="next"]');
  }
  await expect(page.locator('#quiz .q-total')).toBeVisible();
}
async function sharedLink(page, context){
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => { delete Navigator.prototype.share; });
  await page.click('[data-q="share"]');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  return text.trim().split('\n').pop();
}

for (const [invite, kind, name] of [['free', 'a', "Indovina l'anno"], ['order', 'o', 'Metti in ordine'], ['where', 'd', 'Dove è successo?']]){
  test(`sfida un amico a ${name}: stesse curiosità e confronto dei punti`, async ({ page, context }) => {
    await openApp(page);
    await page.click('#openQuiz');
    await page.click(invite === 'free' ? '[data-q="free"]' : `.o-invite [data-q="${invite}"]`);
    const ids = await page.evaluate(() => quiz.rounds.flatMap(r => r.facts ? r.facts.map(f => f.id) : [r.fact.id]));
    await playToEnd(page);
    const mine = await page.evaluate(() => quiz.total);
    const url = await sharedLink(page, context);
    expect(url).toContain(`?sfida=${kind}`);
    expect(url).toContain(`&p=${mine}`);

    // l'amico apre il link su un altro telefono
    const friend = await context.newPage();
    await openApp(friend);
    await friend.goto(url.replace(/^https?:\/\/[^/]+/, ''));
    await expect(friend.locator('#quiz')).toBeVisible();
    await expect(friend.locator('#qWhere')).toHaveText('Sfida di un amico');
    await expect(friend.locator('#quiz .j-title')).toHaveText(`Da battere: ${mine.toLocaleString('it-IT')} punti`);
    // l'indirizzo torna pulito
    expect(new URL(friend.url()).search).toBe('');
    await friend.click('[data-q="challenge"]');
    await expect(friend.locator('#qWhere')).toHaveText(`${name} · sfida di un amico`);
    expect(await friend.evaluate(() => quiz.rounds.flatMap(r => r.facts ? r.facts.map(f => f.id) : [r.fact.id]))).toEqual(ids);
    await playToEnd(friend);
    const theirs = await friend.evaluate(() => quiz.total);
    await expect(friend.locator('.q-vs')).toContainText(`Tu ${theirs.toLocaleString('it-IT')} · l'amico ${mine.toLocaleString('it-IT')}`);
    // la sfida non conta come sfida di oggi
    const stats = await friend.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-quiz-v1')));
    expect(stats.daily || null).toBeNull();
    expect(stats.orderDaily || null).toBeNull();
    expect(stats.whereDaily || null).toBeNull();
    await friend.close();
  });
}

test('un link di sfida rovinato porta al gioco normale', async ({ page }) => {
  await openApp(page);
  await page.goto('/?sfida=a1.2.zzz&p=5');
  await expect(page.locator('#quiz')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Il link della sfida non funziona più');
  await expect(page.locator('[data-q="daily"]')).toBeVisible();
  // id inesistenti o ripetuti
  expect(await page.evaluate(() => [parseChallenge('a99999', '1'), parseChallenge('a1.1', '1'), parseChallenge('x1', '1')])).toEqual([null, null, null]);
  // punteggio oltre il massimo: si ferma al massimo
  const ok = await page.evaluate(() => { const id = quizPool()[0].id.slice(2); return parseChallenge('a' + id, '99999').score; });
  expect(ok).toBe(1000);
});
