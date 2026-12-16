const { test, expect, openApp } = require('./fixtures');

// voce finta con due voci italiane: registra cosa si legge, con voce e velocità
function fakeSpeech(page){
  return page.addInitScript(() => {
    window.__spoken = [];
    const synth = {
      current: null,
      getVoices: () => [{ lang: 'it-IT', name: 'Alice', localService: true }, { lang: 'it-IT', name: 'Luca', localService: true },
        { lang: 'en-US', name: 'Sam', localService: true }],
      speak(u){ window.__spoken.push({ text: u.text, voice: u.voice && u.voice.name, rate: u.rate }); this.current = u; },
      cancel(){ const u = this.current; this.current = null; if (u && u.onerror) u.onerror({ type: 'error' }); },
      finish(){ const u = this.current; this.current = null; if (u && u.onend) u.onend({ type: 'end' }); },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    window.SpeechSynthesisUtterance = function (text){ this.text = text; };
  });
}
const fontSize = (page, sel) => page.locator(sel).first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));

test('dimensione del testo e carattere più leggibile restano anche riaprendo l\'app', async ({ page }) => {
  await openApp(page);
  const normal = await fontSize(page, '#feed .slide .body-text');
  expect(normal).toBeCloseTo(15.5, 1);
  await page.click('#openSettings');
  await expect(page.locator('.text-size-pick input[value="normale"]')).toBeChecked();
  await page.locator('.text-size-pick label', { hasText: 'Molto grande' }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.textSize)).toBe('enorme');
  expect(await fontSize(page, '#feed .slide .body-text')).toBeCloseTo(15.5 * 1.3, 1);
  expect(await fontSize(page, '#textPreview')).toBeCloseTo(15.5 * 1.3, 1);
  await page.locator('label', { hasText: 'Carattere più leggibile' }).click();
  const family = () => page.locator('#feed .slide .body-text').first().evaluate(el => getComputedStyle(el).fontFamily);
  expect(await family()).toContain('system-ui');

  // riaprendo, la scelta c'è già prima del codice dell'app
  await page.reload();
  await page.waitForSelector('#feed .slide');
  expect(await page.evaluate(() => [document.documentElement.dataset.textSize, document.documentElement.dataset.font])).toEqual(['enorme', 'leggibile']);
  await page.click('#openSettings');
  await expect(page.locator('.text-size-pick input[value="enorme"]')).toBeChecked();
  await expect(page.locator('#readableFont')).toBeChecked();

  // si torna a com'era
  await page.locator('.text-size-pick label', { hasText: 'Normale' }).click();
  await page.locator('label', { hasText: 'Carattere più leggibile' }).click();
  expect(await fontSize(page, '#feed .slide .body-text')).toBeCloseTo(15.5, 1);
  expect(await family()).toContain('Lora');
  expect(await page.evaluate(() => [localStorage.getItem('cronoteca-text-size'), localStorage.getItem('cronoteca-font')])).toEqual([null, null]);
});

test('voce e velocità scelte nelle impostazioni valgono per «Ascolta»', async ({ page }) => {
  await fakeSpeech(page);
  await openApp(page);
  await page.click('#openSettings');
  await expect(page.locator('#voiceSec')).toBeVisible();
  await expect(page.locator('#voicePick option')).toHaveText(['Alice', 'Luca']);
  await page.selectOption('#voicePick', 'Luca');
  await page.locator('#ratePick').fill('1.3');
  await expect(page.locator('#rateOut')).toHaveText('più veloce');
  await page.click('#voiceTry');
  let spoken = await page.evaluate(() => window.__spoken);
  expect(spoken.at(-1).voice).toBe('Luca');
  expect(spoken.at(-1).rate).toBeCloseTo(0.98 * 1.3, 3);
  await page.click('#closeSettings');

  await page.locator('#feed .slide .listen').first().click();
  spoken = await page.evaluate(() => window.__spoken);
  expect(spoken.at(-1).voice).toBe('Luca');
  expect(spoken.at(-1).rate).toBeCloseTo(0.98 * 1.3, 3);
});

test('«Ascolta tutte» legge la raccolta una curiosità dopo l\'altra, e si ferma', async ({ page }) => {
  await fakeSpeech(page);
  await openApp(page);
  const ids = await page.locator('#feed .slide[data-id]').evaluateAll(els => els.slice(0, 3).map(e => e.dataset.id));
  for (const id of ids) await page.click(`#feed .save[data-id="${id}"]`);
  await page.click('#openFavs');
  const all = page.locator('#listenAll');
  await expect(all).toBeVisible();
  await all.click();
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  // la raccolta mostra in cima l'ultima salvata
  const order = ids.slice().reverse();
  const titles = await page.evaluate(ids => ids.map(id => findFact(id).title), order);
  await expect(page.locator(`#favs .listen[data-id="${order[0]}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.speechSynthesis.finish());
  await expect(page.locator(`#favs .listen[data-id="${order[1]}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.speechSynthesis.finish());
  await page.evaluate(() => window.speechSynthesis.finish());
  const spoken = await page.evaluate(() => window.__spoken.map(s => s.text.split('. ')[0]));
  expect(spoken).toEqual(titles.map(t => t.split('. ')[0]));
  await expect(all).toHaveAttribute('aria-pressed', 'false');

  // fermata a metà, non riparte da sola
  await all.click();
  await all.click();
  await expect(all).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.speechSynthesis.current)).toBeNull();
  const count = (await page.evaluate(() => window.__spoken)).length;
  await page.evaluate(() => window.speechSynthesis.finish());
  expect((await page.evaluate(() => window.__spoken)).length).toBe(count);
});
