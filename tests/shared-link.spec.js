const { test, expect } = require('./fixtures');

async function openLink(page, id){
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/?scheda=' + encodeURIComponent(id));
  await page.locator('#feed .slide .save').first().waitFor();
}

test('il link di una scheda la mostra in cima al feed', async ({ page }) => {
  await openLink(page, 'f-85');
  const first = page.locator('#feed > .slide').first();
  await expect(first).toHaveClass(/shared-slide/);
  await expect(first.locator('.today-badge')).toHaveText('Curiosità condivisa con te');
  await expect(first.locator('.title')).toHaveText('Scialuppe insufficienti');
  // il parametro sparisce dall'indirizzo e la scheda non si ripete nel feed
  expect(new URL(page.url()).search).toBe('');
  await page.evaluate(() => { feed.scrollTop = feed.scrollHeight; });
  await page.evaluate(() => { feed.scrollTop = feed.scrollHeight; });
  await expect(page.locator('#feed .slide[data-id="f-85"]')).toHaveCount(1);
});

test('se la scheda condivisa capita anche nel primo gruppo, non si ripete', async ({ page }) => {
  // con poche curiosità in archivio la scheda finisce per forza nel primo gruppo
  await page.route('**/facts.json*', async route => {
    const res = await route.fetch();
    const few = (await res.json()).filter(f => /^f-8\d$/.test(f.id)).map(({ day, ...f }) => f);
    await route.fulfill({ response: res, json: few });
  });
  await openLink(page, 'f-85');
  await expect(page.locator('#feed > .slide').first()).toHaveClass(/shared-slide/);
  await expect(page.locator('#feed .slide[data-id="f-85"]')).toHaveCount(1);
});

test('sotto la scheda condivisa arriva «Oggi nella storia»', async ({ page, wiki }) => {
  wiki.mode = 'ok';
  await openLink(page, 'f-85');
  await expect(page.locator('#feed > .slide').nth(1)).toHaveClass(/today-slide/);
  await expect(page.locator('#feed > .slide').first()).toHaveClass(/shared-slide/);
});

test('anche una scheda di Wikipedia si può aprire dal link', async ({ page, wiki }) => {
  wiki.mode = 'ok';
  await openLink(page, 'wiki-0315-1500-2');
  const first = page.locator('#feed > .slide').first();
  await expect(first).toHaveClass(/shared-slide/);
  await expect(first.locator('.body-text')).toHaveText('Evento finto del 15/03, n. 2.');
});

test('un link a una scheda che non esiste lo dice', async ({ page }) => {
  await openLink(page, 'f-99999');
  await expect(page.locator('#toast')).toHaveText('La curiosità condivisa non è più disponibile');
  await expect(page.locator('.shared-slide')).toHaveCount(0);
});

test('condividendo si manda il link alla scheda', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.share = data => { window.__shared.push(data); return Promise.resolve(); };
    navigator.canShare = () => true;
  });
  await openLink(page, 'f-1');
  await page.click('#feed .shared-slide .share');
  await page.click('#shareAsText');
  const [data] = await page.evaluate(() => window.__shared);
  expect(new URL(data.url).searchParams.get('scheda')).toBe('f-1');
});
