const { test, expect, openApp } = require('./fixtures');

test('scorrendo a lungo le scene lontane si tolgono e tornano quando si risale', async ({ page }) => {
  await openApp(page);
  // un centinaio di schede nel feed
  await page.evaluate(() => { for (let i = 0; i < 6; i++) renderNextBatch(false); });
  const total = await page.locator('#feed .slide .scene').count();
  expect(total).toBeGreaterThan(80);
  const firstId = await page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
  // si scende una scheda alla volta fino in fondo, come scorrendo davvero
  for (let i = 0; i < total; i += 8){
    await page.evaluate(n => { feed.scrollTop = n * feed.clientHeight; }, i);
    await page.waitForTimeout(40);
  }
  await page.evaluate(() => { feed.scrollTop = feed.scrollHeight; });
  await expect.poll(() => page.locator('#feed .scene .scene-svg').count()).toBeLessThan(20);
  // la scheda in vista ha la sua scena
  await expect(page.locator('#feed .slide.in-view .scene-svg')).toHaveCount(1);
  await expect(page.locator(`#feed .slide[data-id="${firstId}"] .scene-svg`)).toHaveCount(0);
  // risalendo in cima la prima scena si ridisegna
  await page.evaluate(() => { feed.scrollTop = 0; });
  await expect(page.locator(`#feed .slide[data-id="${firstId}"] .scene-svg`)).toHaveCount(1);
});

test('animazioni leggere: niente lavoro nascosto sotto il viaggio e niente sfocature che si ripetono', async ({ page }) => {
  await openApp(page);
  const running = () => page.evaluate(() => [...document.querySelectorAll('#feed .slide.in-view .scene-svg *')]
    .flatMap(e => e.getAnimations()).filter(a => a.playState === 'running').length);
  // la scena della prima scheda si disegna appena entra in vista: si aspetta che ci sia
  await expect.poll(running).toBeGreaterThan(0);
  const id = await page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
  await page.evaluate(id => openJourney(id, null), id);
  // sotto il viaggio le scene del feed sono ferme, e durante il salto anche quella del viaggio
  await expect.poll(running).toBe(0);
  const warp = await page.evaluate(() => ({
    warping: journeyEl.classList.contains('warping'),
    sceneRunning: [...document.querySelectorAll('#journey .j-scene .scene-svg *')].flatMap(e => e.getAnimations()).filter(a => a.playState === 'running').length,
    filter: getComputedStyle(document.querySelector('#journey .j-scene .scene-svg')).filter
  }));
  expect(warp.warping).toBe(true);
  expect(warp.sceneRunning).toBe(0);
  expect(warp.filter).toBe('none');
  await page.click('#jClose');
  await expect.poll(running).toBeGreaterThan(0);
  // i pulsanti sopra le scene non sfocano lo sfondo, e il riflesso di «Viaggia» si muove senza ricalcolare la pagina
  const css = await page.evaluate(() => {
    const s = el => getComputedStyle(el);
    const btn = document.querySelector('#feed .slide.in-view .actionbtn');
    return { btn: s(btn).backdropFilter, icon: s(document.querySelector('.icon-btn')).backdropFilter,
      shine: s(document.querySelector('#feed .slide.in-view .travel'), '::after').animationName,
      pointer: s(document.querySelector('#feed .slide.in-view .scene-svg')).pointerEvents };
  });
  expect(css.btn).toBe('none');
  expect(css.icon).toBe('none');
  expect(css.pointer).toBe('none');
  const kf = await page.evaluate(() => [...document.styleSheets].flatMap(ss => [...ss.cssRules])
    .find(r => r.type === CSSRule.KEYFRAMES_RULE && r.name === 'shine').cssText);
  expect(kf).toContain('transform');
  expect(kf).not.toMatch(/\bleft\s*:/);
});
