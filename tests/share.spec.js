const { test, expect, openApp } = require('./fixtures');

async function firstId(page){
  return page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
}

test('il tasto condividi chiede come condividere', async ({ page }) => {
  await openApp(page);
  const id = await firstId(page);
  const btn = page.locator(`#feed .share[data-id="${id}"]`);
  await btn.click();
  await expect(page.locator('#shareSheet')).toBeVisible();
  await expect(page.locator('#shareAsText')).toBeFocused();
  // l'anteprima dell'immagine si prepara subito
  await expect(page.locator('#sharePreview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#shareSheet')).toBeHidden();
  await expect(btn).toBeFocused();
  // si chiude anche toccando fuori e con il tasto indietro
  await btn.click();
  await page.locator('.share-backdrop').click({ position: { x: 10, y: 10 } });
  await expect(page.locator('#shareSheet')).toBeHidden();
  await btn.click();
  await page.goBack();
  await expect(page.locator('#shareSheet')).toBeHidden();
  await expect(page.locator('#feed .slide').first()).toBeVisible();
});

test('il tasto indietro chiude il menu senza chiudere i preferiti', async ({ page }) => {
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .save[data-id="${id}"]`);
  await page.click('#openFavs');
  await page.click(`#favs .share[data-id="${id}"]`);
  await expect(page.locator('#shareSheet')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#shareSheet')).toBeHidden();
  await expect(page.locator('#favs')).toHaveClass(/open/);
});

test('come testo apre il menu di condivisione del telefono', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.share = data => { window.__shared.push(data); return Promise.resolve(); };
    navigator.canShare = () => true;
  });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .share[data-id="${id}"]`);
  await page.click('#shareAsText');
  await expect(page.locator('#shareSheet')).toBeHidden();
  const shared = await page.evaluate(() => window.__shared);
  const fact = await page.evaluate(id => findFact(id), id);
  expect(shared).toHaveLength(1);
  expect(shared[0].title).toBe(fact.title);
  expect(shared[0].text).toContain(fact.text);
  expect(new URL(shared[0].url).searchParams.get('scheda')).toBe(id);
  // in fondo al testo, la fonte
  expect(shared[0].text.split('\n').pop()).toBe(`Fonte: Wikipedia, «${fact.wiki}»`);
});

test('come testo, senza menu di condivisione copia negli appunti', async ({ page }) => {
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
  await page.click('#shareAsText');
  await expect(page.locator('#toast')).toHaveText('Copiato negli appunti');
  expect(await page.evaluate(() => window.__copied.length)).toBe(1);
});

test('come immagine condivide la scheda in PNG', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = data => !!(data && data.files);
    navigator.share = data => { window.__shared.push(data); return Promise.resolve(); };
  });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .share[data-id="${id}"]`);
  await page.click('#shareAsImage');
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  const info = await page.evaluate(async () => {
    const data = window.__shared[0];
    const file = data.files[0];
    const bmp = await createImageBitmap(file);
    return { name: file.name, type: file.type, w: bmp.width, h: bmp.height, text: data.text, title: data.title };
  });
  const fact = await page.evaluate(id => findFact(id), id);
  expect(info).toMatchObject({ name: `cronoteca-${id}.png`, type: 'image/png', w: 1080, h: 1350, title: fact.title });
  expect(info.text).toContain('?scheda=' + id);
});

test('come immagine, senza condivisione di file la scarica', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .share[data-id="${id}"]`);
  const download = page.waitForEvent('download');
  await page.click('#shareAsImage');
  expect((await download).suggestedFilename()).toBe(`cronoteca-${id}.png`);
  await expect(page.locator('#toast')).toHaveText('Immagine scaricata');
});

test('anche le schede lunghissime restano dentro l\'immagine', async ({ page }) => {
  await openApp(page);
  const ok = await page.evaluate(async () => {
    const fact = { ...ALL_SEEDS[0], id: 'prova', title: 'Un titolo molto lungo '.repeat(4), text: 'Parola '.repeat(400) };
    const canvas = await drawFactImage(fact);
    return canvas.width === 1080 && canvas.height === 1350;
  });
  expect(ok).toBe(true);
});
