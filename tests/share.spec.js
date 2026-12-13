const { test, expect, openApp } = require('./fixtures');

test('apre il menu di condivisione del telefono', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.share = data => { window.__shared.push(data); return Promise.resolve(); };
    navigator.canShare = () => true;
  });
  await openApp(page);
  const id = await page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
  await page.click(`#feed .share[data-id="${id}"]`);
  const shared = await page.evaluate(() => window.__shared);
  const fact = await page.evaluate(id => findFact(id), id);
  expect(shared).toHaveLength(1);
  expect(shared[0].title).toBe(fact.title);
  expect(shared[0].text).toContain(fact.text);
  expect(new URL(shared[0].url).searchParams.get('scheda')).toBe(id);
});

test('senza menu di condivisione copia negli appunti', async ({ page }) => {
  await page.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: t => { window.__copied.push(t); return Promise.resolve(); } },
      configurable: true,
    });
  });
  await openApp(page);
  await page.locator('#feed .share').first().click();
  await expect(page.locator('#toast')).toHaveText('Copiato negli appunti');
  expect(await page.evaluate(() => window.__copied.length)).toBe(1);
});
