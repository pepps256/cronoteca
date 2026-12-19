const { test, expect, openApp } = require('./fixtures');
const AxeBuilder = require('@axe-core/playwright').default;

// Controllo automatico di accessibilità (axe-core): regole WCAG 2.1 A e AA e buone pratiche
async function expectNoViolations(page, include){
  let axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']);
  if (include) axe = axe.include(include);
  const { violations } = await axe.analyze();
  const summary = violations.map(v => `${v.id} (${v.impact}): ${v.help} → ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' ; ')}`);
  expect(summary).toEqual([]);
}

// tutto il controllo gira due volte: tema scuro e tema chiaro (segue l'impostazione del sistema)
for (const scheme of ['dark', 'light']) test.describe(`tema ${scheme === 'dark' ? 'scuro' : 'chiaro'}`, () => {
test.use({ colorScheme: scheme });

test('nella scheda le date delle curiosità collegate si leggono con i colori di tutte le epoche', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => openJourney(ALL_SEEDS[0].id));
  await page.waitForTimeout(600);
  // le curiosità proposte cambiano da una volta all'altra: si provano qui tutti i colori delle epoche
  const colors = await page.evaluate(() => Object.values(ERA_COLORS));
  for (const c of colors){
    await page.evaluate(c => document.querySelectorAll('#journey .j-hop').forEach(b => b.style.setProperty('--hop-c', c)), c);
    await expectNoViolations(page, '#journey .j-hops');
  }
});

test('feed, menu e pannelli', async ({ page }) => {
  test.slow(); // axe gira una dozzina di volte: su CI supera i 30 secondi
  await openApp(page);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(scheme);
  await page.waitForTimeout(600); // le schede entrano con una dissolvenza
  await expectNoViolations(page);
  for (const [btn, panel] of [['#openSearch', '#search'], ['#openFavs', '#favs'], ['#openSettings', '#settings'], ['#openPassport', '#passport'], ['#openExplore', '#explore']]){
    await page.click(btn);
    await expect(page.locator(panel)).toBeVisible();
    await page.waitForTimeout(400);
    await expectNoViolations(page, panel);
    if (panel === '#explore'){
      await page.click('#tabMap');
      await expect(page.locator('#mapList .map-place').first()).toBeVisible();
      await expectNoViolations(page, panel);
      await page.locator('#mapList .map-place').first().click();
      await expectNoViolations(page, panel);
      await page.click('#tabPaths');
      await expectNoViolations(page, panel);
    }
    await page.keyboard.press('Escape');
    await expect(page.locator(panel)).toBeHidden();
  }
});

test('giochi e scheda della curiosità', async ({ page }) => {
  await openApp(page);
  await page.click('#openQuiz');
  await page.waitForTimeout(600);
  await expectNoViolations(page, '#quiz');
  await page.click('[data-q="free"]');
  await page.waitForTimeout(700);
  await expectNoViolations(page, '#quiz');
  await page.click('#qConfirm');
  await page.waitForTimeout(700);
  await expectNoViolations(page, '#quiz');
  await page.click('#qClose');

  // «Metti in ordine»: carte, risultato della manche
  await page.click('#openQuiz');
  await page.click('.g-card [data-q="orderDaily"]');
  await page.waitForTimeout(700);
  const cards = page.locator('.o-card');
  await cards.nth(1).click();
  await expectNoViolations(page, '#quiz');
  for (const i of [0, 2, 3]) await cards.nth(i).click();
  await page.click('#oCheck');
  await page.waitForTimeout(700);
  await expectNoViolations(page, '#quiz');
  await page.click('#qClose');

  // «Dove è successo?»: mappa, punto, risultato della manche
  await page.click('#openQuiz');
  await page.click('.g-card [data-q="whereDaily"]');
  await page.waitForTimeout(700);
  await expectNoViolations(page, '#quiz');
  await page.focus('#wMap');
  await page.keyboard.press('ArrowUp');
  await page.click('#wCheck');
  await page.waitForTimeout(800);
  await expectNoViolations(page, '#quiz');
  await page.click('#qClose');

  const id = await page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
  await page.click(`#feed .travel[data-id="${id}"]`);
  await expect(page.locator('#journey .j-title')).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await expectNoViolations(page, '#journey');
  // anche in fondo, tra le curiosità collegate
  await page.locator('#journey .j-hop').last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await expectNoViolations(page, '#journey');
});
});

test.describe('con «riduci animazioni»', () => {
  test.use({ reducedMotion: 'reduce' });
  test('la scheda si apre quasi subito e le scene restano ferme', async ({ page }) => {
    await openApp(page);
    // le animazioni delle scene durano un istante e poi restano ferme
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#feed .slide.in-view .scene-svg *')]
      .flatMap(e => e.getAnimations()).filter(a => a.playState === 'running').length)).toBe(0);
    const id = await page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
    const t0 = Date.now();
    await page.click(`#feed .travel[data-id="${id}"]`);
    await expect(page.locator('#journey .j-title')).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});
