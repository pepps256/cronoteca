const { test, expect, openApp } = require('./fixtures');

async function firstId(page){
  return page.locator('#feed .slide[data-id]').first().getAttribute('data-id');
}

// porta il viaggio fino all'ultima tappa
async function goToLastStep(page){
  const n = await page.locator('#jProgress i').count();
  for (let i = 1; i < n; i++){
    if (await page.locator('#jProgress i.done').count() === n) break;
    await page.click('#jNext');
  }
  await expect(page.locator('#jProgress i.done')).toHaveCount(n);
}

test('«Viaggia» porta all\'anno della curiosità e la racconta a tappe', async ({ page }) => {
  await openApp(page);
  const id = await firstId(page);
  const fact = await page.evaluate(id => findFact(id), id);
  await page.click(`#feed .travel[data-id="${id}"]`);
  const journey = page.locator('#journey');
  await expect(journey).toBeVisible();
  await expect(page.locator('#jCounter')).toBeVisible();
  // gli anni scorrono fino alla destinazione, poi si arriva da soli
  await expect(journey.locator('.j-year')).toHaveText(fact.year, { timeout: 8000 });
  await expect(journey.locator('.j-title')).toHaveText(fact.title);
  await expect(page.locator('#jPrev')).toBeDisabled();
  // il racconto, tappa per tappa, è il testo della curiosità
  const told = [];
  for (;;){
    await page.click('#jNext');
    const story = journey.locator('.j-story');
    if (!(await story.count())) break;
    told.push((await story.textContent()).trim());
  }
  expect(told.join(' ').replace(/\s+/g, ' ')).toBe(fact.text.replace(/\s+/g, ' '));
  // entrare in un viaggio conta come lettura
  const read = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-read-v1')));
  expect(read).toContain(id);
});

test('si va avanti e indietro con le frecce, e «Salta» accorcia il viaggio', async ({ page }) => {
  await openApp(page);
  await page.locator('#feed .slide .title').first().click(); // anche il titolo fa partire il viaggio
  await expect(page.locator('#journey')).toBeVisible();
  await expect(page.locator('#jNext')).toHaveText(/Salta/);
  await page.click('#jNext');
  await expect(page.locator('#journey .j-year')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#journey .j-story')).toBeVisible();
  await expect(page.locator('#jProgress i.done')).toHaveCount(3);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#journey .j-year')).toBeVisible();
  await expect(page.locator('#jProgress i.done')).toHaveCount(2);
});

test('dalle tappe finali si salta a un\'altra curiosità e il percorso resta segnato', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .travel[data-id="${id}"]`);
  await expect(page.locator('#journey .j-year')).toBeVisible();
  await goToLastStep(page);
  await expect(page.locator('#journey .j-kicker')).toHaveText('Prossime fermate');
  const hop = page.locator('#journey [data-hop]').first();
  const target = await hop.getAttribute('data-hop');
  const fact = await page.evaluate(id => findFact(id), target);
  await hop.click();
  await expect(page.locator('#journey .j-title')).toHaveText(fact.title);
  await expect(page.locator('#jWhere')).toContainText(fact.year);
  await goToLastStep(page);
  await expect(page.locator('#journey .j-trail')).toContainText('Il tuo viaggio');
  // le tappe proposte non riportano dove si è già stati
  const hops = await page.locator('#journey [data-hop]').evaluateAll(els => els.map(e => e.dataset.hop));
  expect(hops).not.toContain(id);
  expect(hops).not.toContain(target);
});

test('«Intanto» propone curiosità vicine nel tempo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  // una curiosità del 1912: le proposte devono stare intorno a quell'anno
  await page.evaluate(() => openJourney('f-85'));
  await expect(page.locator('#journey .j-year')).toHaveText('1912');
  while (!(await page.locator('#journey .j-hops').count())) await page.click('#jNext');
  await expect(page.locator('#journey .j-kicker')).toHaveText(/Intanto|Più o meno/);
  const years = await page.locator('#journey [data-hop]').evaluateAll(els =>
    els.map(e => factYear(findFact(e.dataset.hop))));
  expect(years).toHaveLength(3);
  for (const y of years) expect(Math.abs(y - 1912)).toBeLessThan(40);
});

test('si salva e si condivide anche dal viaggio', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .travel[data-id="${id}"]`);
  await expect(page.locator('#journey .j-year')).toBeVisible();
  await goToLastStep(page);
  await page.click('#journey .save');
  await expect(page.locator('#counterText')).toHaveText('1 salvata');
  await expect(page.locator(`#feed .save[data-id="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.click('#journey .share');
  await expect(page.locator('#shareSheet')).toBeVisible();
  // il tasto indietro chiude prima il menu, poi il viaggio
  await page.goBack();
  await expect(page.locator('#shareSheet')).toBeHidden();
  await expect(page.locator('#journey')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#journey')).toBeHidden();
});

test('il viaggio si chiude con «Torna al presente», Esc e il tasto indietro', async ({ page }) => {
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

test('dalla raccolta: chiudendo il viaggio la raccolta resta aperta', async ({ page }) => {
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
    const strip = s => s.replace(/id="s\d+|url\(#s\d+/g, '');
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

test('saltando il viaggio il segnalino arriva subito all\'anno della curiosità', async ({ page }) => {
  await openApp(page);
  const id = await firstId(page);
  await page.click(`#feed .travel[data-id="${id}"]`);
  await page.waitForTimeout(200);
  await page.click('#jNext'); // «Salta»
  await page.waitForTimeout(150);
  const where = await page.evaluate(() => {
    const m = document.getElementById('jMarker');
    const bar = m.parentElement.getBoundingClientRect();
    const r = m.getBoundingClientRect();
    return { at: (r.left + r.width / 2 - bar.left) / bar.width * 100, want: parseFloat(m.style.getPropertyValue('--pos')) };
  });
  expect(Math.abs(where.at - where.want)).toBeLessThan(1);
});

test('il paesaggio segue l\'argomento: mare, montagna, neve, deserto', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(() => {
    const byTitle = t => ALL_SEEDS.find(f => f.title === t);
    const setting = t => { const f = byTitle(t); return f ? sceneSetting(f) : 'manca'; };
    const bad = [];
    // ogni ambientazione, in ogni epoca e a ogni ora, dà una scena valida
    for (const s of ['mare', 'montagna', 'neve', 'deserto']){
      for (const era of ['antichita', 'medioevo', 'rinascimento', 'moderna', 'contemporanea']){
        for (const time of SCENE_TIMES){
          const svg = sceneSvg({ id: `prova-${s}-${era}`, era, title: s, text: s === 'mare' ? 'le navi' : s === 'montagna' ? 'le Alpi' : s === 'neve' ? 'la neve' : 'il deserto', themes: ['vita'] }, { time });
          const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
          if (doc.querySelector('parsererror') || /NaN|undefined/.test(svg) || !svg.includes(`data-setting="${s}"`)) bad.push(`${s} ${era} ${time}`);
        }
      }
    }
    return {
      bad,
      fixMissing: Object.keys(SCENE_SETTING_FIX).filter(id => !ALL_SEEDS.some(f => f.id === id)),
      pirati: setting('Cesare e i pirati'), alpi: setting('Elefanti sulle Alpi'),
      polo: setting('La corsa al Polo Sud'), piramidi: setting('Operai, non schiavi'),
      internet: setting('Una rete che sostituì i cataloghi cartacei'),
      plain: sceneSvg(ALL_SEEDS.find(f => !sceneSetting(f))).includes('data-setting')
    };
  });
  expect(r.bad).toEqual([]);
  expect(r.fixMissing).toEqual([]);
  expect([r.pirati, r.alpi, r.polo, r.piramidi]).toEqual(['mare', 'montagna', 'neve', 'deserto']);
  expect(r.internet).toBeNull(); // «navigare» in rete non è il mare
  expect(r.plain).toBe(false);
});
