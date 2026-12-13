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
