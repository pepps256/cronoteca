const { test, expect, openApp, feedIds, allFacts } = require('./fixtures');

const READ_KEY = 'cronoteca-read-v1';
const readList = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), READ_KEY);

test('una scheda conta come letta solo se resta sullo schermo', async ({ page }) => {
  await openApp(page);
  const ids = await feedIds(page);
  await expect.poll(() => readList(page), { timeout: 4000 }).toContain(ids[0]);
  // scorrendo veloce le schede intermedie non contano
  for (let k = 1; k <= 3; k++){
    await page.evaluate(k => { feed.scrollTop = k * feed.clientHeight; }, k);
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => { feed.scrollTop = 4 * feed.clientHeight; });
  await expect.poll(() => readList(page), { timeout: 4000 }).toContain(ids[4]);
  const read = await readList(page);
  for (const id of ids.slice(1, 4)) expect(read).not.toContain(id);
});

test('le curiosità già lette non tornano in cima', async ({ page }) => {
  const facts = await (async () => { await page.goto('/'); return allFacts(page); })();
  const read = facts.slice(0, 200).map(f => f.id);
  await openApp(page, { [READ_KEY]: read });
  const ids = await feedIds(page);
  for (const id of ids) expect(read).not.toContain(id);
});

test('finite le nuove compare il divisorio, poi le già lette', async ({ page }) => {
  await page.goto('/');
  const facts = await allFacts(page);
  await openApp(page, { [READ_KEY]: facts.slice(5).map(f => f.id) });
  const ids = await feedIds(page);
  expect(ids.indexOf('DIV')).toBe(5);
  await expect(page.locator('.divider-slide .title')).toHaveText('Fine delle curiosità nuove');
});

test('tutto letto: si ricomincia e si può azzerare', async ({ page }) => {
  await page.goto('/');
  const facts = await allFacts(page);
  await openApp(page, { [READ_KEY]: facts.map(f => f.id) });
  expect((await feedIds(page))[0]).toBe('DIV');
  await expect(page.locator('.divider-slide .title')).toHaveText('Le hai già lette tutte');
  await page.click('.divider-reset');
  expect(await readList(page)).toEqual([]);
});
