const { test, expect, openApp } = require('./fixtures');

async function firstId(page){
  return page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
}

test('«Apri la scheda» mostra la curiosità per intero e la segna come visitata', async ({ page }) => {
  await openApp(page);
  const id = await firstId(page);
  const fact = await page.evaluate(id => findFact(id), id);
  await page.click(`#feed .travel[data-id="${id}"]`);
  const sheet = page.locator('#journey');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.year-big')).toHaveText(fact.year);
  await expect(sheet.locator('.j-title')).toHaveText(fact.title);
  // il testo intero, tutto insieme: niente tappe, niente «Avanti»
  expect((await sheet.locator('.j-story').textContent()).replace(/\s+/g, ' ').trim()).toBe(fact.text.replace(/\s+/g, ' '));
  await expect(page.locator('#jNext, #jPrev, #jProgress, #jTimeline')).toHaveCount(0);
  // aprire la scheda conta come lettura e come visita nel passaporto
  await expect.poll(() => page.evaluate(id => passportVisited.has(id), id)).toBe(true);
  const read = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-read-v1')));
  expect(read).toContain(id);
});

test('anche il titolo e «Leggi tutto» aprono la scheda', async ({ page }) => {
  await openApp(page);
  await page.locator('#feed .slide .title').first().click();
  await expect(page.locator('#journey .j-title')).toBeVisible();
  await page.click('#jClose');
  await expect(page.locator('#journey')).toBeHidden();
  const more = page.locator('#feed .more-text');
  await more.first().evaluate(b => { b.hidden = false; });
  const id = await more.first().getAttribute('data-id');
  await more.first().click();
  await expect(page.locator('#journey')).toBeVisible();
  await expect(page.locator('#journey .j-title')).toHaveText(await page.evaluate(id => findFact(id).title, id));
});

test('dalla scheda si passa a una curiosità collegata e quelle già viste non tornano', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .travel[data-id="${id}"]`);
  await expect(page.locator('#journey .j-title')).toBeVisible();
  const hop = page.locator('#journey [data-hop]').first();
  const target = await hop.getAttribute('data-hop');
  const fact = await page.evaluate(id => findFact(id), target);
  await hop.click();
  await expect(page.locator('#journey .j-title')).toHaveText(fact.title);
  await expect(page.locator('#jWhere')).toContainText(fact.year);
  await expect.poll(() => page.evaluate(id => passportVisited.has(id), target)).toBe(true);
  const hops = await page.locator('#journey [data-hop]').evaluateAll(els => els.map(e => e.dataset.hop));
  expect(hops).not.toContain(id);
  expect(hops).not.toContain(target);
  // e nessuna curiosità compare due volte nella stessa scheda
  expect(new Set(hops).size).toBe(hops.length);
});

test('«Intanto» propone curiosità vicine nel tempo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  // una curiosità del 1912: le proposte devono stare intorno a quell'anno
  await page.evaluate(() => openJourney('f-85'));
  await expect(page.locator('#journey .year-big')).toHaveText('1912');
  const sec = page.locator('#journey .j-sec').filter({ has: page.locator('.j-kicker', { hasText: /Intanto|Più o meno/ }) });
  const years = await sec.locator('[data-hop]').evaluateAll(els =>
    els.map(e => factYear(findFact(e.dataset.hop))));
  expect(years).toHaveLength(3);
  for (const y of years) expect(Math.abs(y - 1912)).toBeLessThan(40);
});

test('si salva e si condivide anche dalla scheda', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .travel[data-id="${id}"]`);
  await expect(page.locator('#journey .j-title')).toBeVisible();
  await page.click('#journey .save');
  await expect(page.locator('#counterText')).toHaveText('1 salvata');
  await expect(page.locator(`#feed .save[data-id="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.click('#journey .share');
  await expect(page.locator('#shareSheet')).toBeVisible();
  // il tasto indietro chiude prima il menu, poi la scheda
  await page.goBack();
  await expect(page.locator('#shareSheet')).toBeHidden();
  await expect(page.locator('#journey')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#journey')).toBeHidden();
});

test('la scheda si chiude con «Chiudi», Esc e il tasto indietro', async ({ page }) => {
  await openApp(page);
  const id = await firstId(page);
  const btn = page.locator(`#feed .travel[data-id="${id}"]`);
  await btn.click();
  await page.click('#jClose');
  await expect(page.locator('#journey')).toBeHidden();
  await expect(btn).toBeFocused();
  await btn.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#journey')).toBeHidden();
  await btn.click();
  await page.goBack();
  await expect(page.locator('#journey')).toBeHidden();
  // il feed è di nuovo utilizzabile
  await expect(page.locator('#feed')).not.toHaveAttribute('inert');
});

test('dalla raccolta: chiudendo la scheda la raccolta resta aperta', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .save[data-id="${id}"]`);
  await page.click('#openFavs');
  await page.click(`#favs .fav-thumb[data-id="${id}"]`);
  await expect(page.locator('#journey')).toBeVisible();
  await page.click('#jClose');
  await expect(page.locator('#journey')).toBeHidden();
  await expect(page.locator('#favs')).toHaveClass(/open/);
  // anche «Annulla» nel menu di condivisione non chiude la raccolta
  await page.click(`#favs .share[data-id="${id}"]`);
  await page.click('.share-cancel');
  await expect(page.locator('#shareSheet')).toBeHidden();
  await page.waitForTimeout(300);
  await expect(page.locator('#favs')).toHaveClass(/open/);
});

test('ogni curiosità ha un anno e una scena', async ({ page }) => {
  await openApp(page);
  const problems = await page.evaluate(() => ALL_SEEDS.flatMap(f => {
    const out = [];
    const y = factYear(f);
    if (!Number.isInteger(y) || y === 0 || y < -12000 || y > NOW_YEAR) out.push(`${f.id}: anno ${y} da «${f.year}»`);
    const svg = sceneSvg(f);
    if (!svg.startsWith('<svg') || /NaN|undefined/.test(svg)) out.push(`${f.id}: scena non valida`);
    return out;
  }));
  expect(problems).toEqual([]);
  // la stessa curiosità ha sempre la stessa scena
  const same = await page.evaluate(() => {
    const strip = s => s.replace(/id="s\d+|url\(#s\d+|href="#s\d+/g, '');
    return strip(sceneSvg(ALL_SEEDS[0])) === strip(sceneSvg(ALL_SEEDS[0]));
  });
  expect(same).toBe(true);
});

test('gli anni scritti a parole diventano numeri', async ({ page }) => {
  await openApp(page);
  const ys = await page.evaluate(() => ['44 a.C.', 'XVI sec.', '1914-1918', 'III millennio a.C.', 'I sec. d.C.', 'Guerra Fredda', '1500 circa']
    .map(year => factYear({ year, era: 'moderna' })));
  expect(ys).toEqual([-44, 1551, 1916, -2500, 51, 1965, 1500]);
});

test('la carta è centrata sul luogo della curiosità', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => loadMapLand());
  const r = await page.evaluate(() => {
    const parse = svg => new DOMParser().parseFromString(svg, 'image/svg+xml');
    const withPlace = ALL_SEEDS.find(f => f.place && f.place.name === 'Boston');
    const without = ALL_SEEDS.find(f => !f.place);
    const a = parse(sceneSvg(withPlace)), b = parse(sceneSvg(without));
    return {
      ok: !a.querySelector('parsererror') && !b.querySelector('parsererror'),
      land: a.documentElement.dataset.land,
      name: [...a.querySelectorAll('text')].map(t => t.textContent),
      // il luogo ha il segnalino; senza luogo c'è il planisfero col nome dell'epoca
      pin: !!a.querySelector('circle.glow-win'), noPin: !b.querySelector('circle.glow-win'),
      era: [...b.querySelectorAll('text')].map(t => t.textContent).includes(ERA_LABELS[without.era]),
      // le isole lontane restano fuori: la carta di Boston è molto più leggera del planisfero
      lighter: sceneSvg(withPlace).length < sceneSvg(without).length
    };
  });
  expect(r.ok).toBe(true);
  expect(r.land).toBe('1');
  expect(r.name).toContain('Boston');
  expect(r.pin && r.noPin && r.era && r.lighter).toBe(true);
});
