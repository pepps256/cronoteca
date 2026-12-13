const { test, expect, openApp } = require('./fixtures');

// voce finta: registra cosa si legge e permette di far finire la lettura
function fakeSpeech(page){
  return page.addInitScript(() => {
    window.__spoken = [];
    const synth = {
      current: null,
      getVoices: () => [{ lang: 'en-US', name: 'Sam', localService: true }, { lang: 'it-IT', name: 'Alice', localService: true }],
      speak(u){ window.__spoken.push({ text: u.text, lang: u.lang, voice: u.voice && u.voice.name }); this.current = u; },
      cancel(){ const u = this.current; this.current = null; if (u && u.onend) u.onend(); },
      finish(){ this.cancel(); },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    window.SpeechSynthesisUtterance = function (text){ this.text = text; };
  });
}

test('«ascolta» legge titolo e testo con la voce italiana, e si ferma', async ({ page }) => {
  await fakeSpeech(page);
  await openApp(page);
  const first = page.locator('#feed .slide[data-id]').first();
  const id = await first.getAttribute('data-id');
  const fact = await page.evaluate(id => findFact(id), id);
  const btn = first.locator('.listen');
  await expect(btn).toHaveText('Ascolta');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(btn).toHaveText('Ferma');
  expect(await page.evaluate(() => window.__spoken)).toEqual([{ text: `${fact.title}. ${fact.text}`, lang: 'it-IT', voice: 'Alice' }]);
  // toccare la scheda non parte per il viaggio
  await expect(page.locator('#journey')).toBeHidden();

  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(btn).toHaveText('Ascolta');

  // a fine lettura il pulsante torna com'era
  await btn.click();
  await page.evaluate(() => window.speechSynthesis.finish());
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
});

test('nel viaggio e nella raccolta c\'è lo stesso pulsante', async ({ page }) => {
  await fakeSpeech(page);
  await openApp(page);
  const id = await page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
  await page.click(`#feed .save[data-id="${id}"]`);
  await page.click(`#feed .travel[data-id="${id}"]`);
  await expect(page.locator('#journey .j-year')).toBeVisible({ timeout: 8000 });
  const jBtn = page.locator(`#journey .listen[data-id="${id}"]`);
  while (!(await jBtn.count())) await page.click('#jNext');
  await expect(jBtn).toBeVisible();
  await jBtn.click();
  await expect(jBtn).toHaveAttribute('aria-label', 'Ferma la lettura');
  await page.click('#jClose');
  await page.click('#openFavs');
  const fBtn = page.locator(`#favs .listen[data-id="${id}"]`);
  await expect(fBtn).toBeVisible();
  // la lettura del viaggio è ancora in corso: il pulsante della raccolta lo mostra
  await expect(fBtn).toHaveAttribute('aria-pressed', 'true');
  await fBtn.click();
  await expect(fBtn).toHaveAttribute('aria-pressed', 'false');
});

test('senza voce nel browser il pulsante non compare', async ({ page }) => {
  await page.addInitScript(() => { delete window.speechSynthesis; delete window.SpeechSynthesisUtterance; });
  await openApp(page);
  await expect(page.locator('#feed .slide[data-id]').first()).toBeVisible();
  await expect(page.locator('.listen')).toHaveCount(0);
});
