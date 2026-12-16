const { test, expect, openApp } = require('./fixtures');
const FACTS = require('../facts.json');

const WITH_PLACE = FACTS.filter(f => f.place);
const ROMA = FACTS.filter(f => f.place && f.place.name === 'Roma');

test('quasi tutte le curiosità hanno un luogo, e il disegno del mondo è nella cache', async ({ page }) => {
  expect(WITH_PLACE.length).toBeGreaterThan(FACTS.length * 0.8);
  await page.goto('/');
  const { shell, svg } = await page.evaluate(async () => ({
    shell: await (await fetch('sw.js')).text(),
    svg: await (await fetch('map/world.svg')).text(),
  }));
  expect(shell).toContain("'./map/world.svg'");
  expect(svg).toMatch(/<path class="land" d="M/);
});

test('il luogo sulla scheda porta alla mappa, con le curiosità di quel posto', async ({ page }) => {
  await openApp(page);
  // la prima scheda del feed è casuale e non tutte hanno un luogo: si va alla prima che ce l'ha
  const chip = page.locator('#feed .slide .place-chip').first();
  await chip.evaluate(el => el.closest('.slide').scrollIntoView());
  await expect(chip).toBeVisible();
  const name = await chip.getAttribute('data-place');
  await expect(chip).toHaveAccessibleName(`${name}: vedi sulla mappa`);
  await chip.click();
  await expect(page.locator('#explore')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#tabMap')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#mapList .map-place-name')).toHaveText(name);
  const expected = FACTS.filter(f => f.place && f.place.name === name).length;
  await expect(page.locator('#mapList .tl-row')).toHaveCount(expected);
  await expect(page.locator('#mapBox .map-dot.sel')).toHaveCount(1);
});

test('nella mappa si cambia zona, si sceglie un luogo e si parte per il viaggio', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await page.click('#openExplore');
  await page.click('#tabMap');
  const svg = page.locator('#mapBox svg');
  await expect(page.locator('#mapViews [data-view="mondo"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(svg).toHaveAttribute('viewBox', '0 15 360 133');
  // nel mondo ci sono tutti i luoghi, un punto per ciascuno
  const names = new Set(WITH_PLACE.map(f => f.place.name));
  await expect(page.locator('#mapBox .map-dot')).toHaveCount(names.size);
  await expect(page.locator('#mapList .map-place')).toHaveCount(names.size);
  await expect(page.locator('#mapBox .land')).toHaveAttribute('d', /^M/);

  await page.click('#mapViews [data-view="italia"]');
  await expect(svg).toHaveAttribute('viewBox', '184 41 19.2 12');
  // la lista mostra solo i luoghi della zona: Roma sì, Parigi no
  const list = page.locator('#mapList');
  await expect(list.locator('.map-place[data-place="Roma"]')).toBeVisible();
  await expect(list.locator('.map-place[data-place="Parigi"]')).toHaveCount(0);

  await list.locator('.map-place[data-place="Roma"]').click();
  await expect(list.locator('.map-place-name')).toHaveText('Roma');
  await expect(list.locator('.map-back')).toBeFocused();
  await expect(list.locator('.tl-row')).toHaveCount(ROMA.length);
  // in ordine di tempo
  const years = await list.locator('.tl-row').evaluateAll(els => els.map(e => factYear(findFact(e.dataset.id))));
  expect(years).toEqual([...years].sort((a, b) => a - b));

  await list.locator('.map-back').click();
  await expect(list.locator('.map-place').first()).toBeFocused();

  // un tocco vicino a un punto sceglie quel luogo
  await page.click('#mapViews [data-view="europa"]');
  const box = await svg.boundingBox();
  const [vx, vy, vw, vh] = [163, 25, 64, 40];
  const scale = Math.min(box.width / vw, box.height / vh);
  const ox = box.x + (box.width - vw * scale) / 2, oy = box.y + (box.height - vh * scale) / 2;
  const at = (lat, lon) => [ox + (lon + 180 - vx) * scale, oy + (90 - lat - vy) * scale];
  await page.mouse.click(...at(55.76, 37.62)); // Mosca, senza vicini
  await expect(list.locator('.map-place-name')).toHaveText('Mosca');
  // ad Atene i punti si sovrappongono: si sceglie dall'elenco
  await page.mouse.click(...at(37.97, 23.73));
  await expect(list.locator('.map-place-name')).toHaveText('Qui vicino');
  await expect(list.locator('.map-place[data-place="Atene"]')).toBeVisible();
  await expect(list.locator('.map-place[data-place="Salamina"]')).toBeVisible();
  await list.locator('.map-place[data-place="Atene"]').click();
  await expect(list.locator('.map-place-name')).toHaveText('Atene');

  await list.locator('.tl-row').first().click();
  await expect(page.locator('#journey')).toBeVisible();
});

test('il viaggio mostra dove è successo, e la ricerca trova anche i luoghi', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const fact = FACTS.find(f => f.id === 'f-1');
  await page.evaluate(() => openJourney('f-1'));
  while (!(await page.locator('#journey .j-actions').count())) await page.click('#jNext');
  await expect(page.locator('#journey .j-place-t')).toHaveText(`Dove ${fact.place.name}`);
  await expect(page.locator('#journey .j-mini .land')).toHaveAttribute('d', /^M/);
  await page.click('#jClose');

  await page.click('#openSearch');
  await page.fill('#searchInput', 'Timbuctù');
  await page.press('#searchInput', 'Enter');
  const id = FACTS.find(f => f.place && f.place.name === 'Timbuctù').id;
  await expect(page.locator(`#searchList [data-id="${id}"]`).first()).toBeVisible();
});

test('la mappa nel tempo: si vedono solo i luoghi di un\'epoca', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await page.click('#openExplore');
  await page.click('#tabMap');
  const eras = page.locator('#mapEras button');
  await expect(eras).toHaveCount(6);
  await expect(eras.first()).toHaveAttribute('aria-pressed', 'true');
  for (const era of ['antichita', 'contemporanea']){
    await page.click(`#mapEras [data-era="${era}"]`);
    await expect(page.locator(`#mapEras [data-era="${era}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`#mapEras [data-era="${era}"]`)).toBeFocused();
    const names = new Set(WITH_PLACE.filter(f => f.era === era).map(f => f.place.name));
    await expect(page.locator('#mapBox .map-dot')).toHaveCount(names.size);
    await expect(page.locator('#mapList .map-place')).toHaveCount(names.size);
    await expect(page.locator('#mapList .map-count')).toContainText(String(WITH_PLACE.filter(f => f.era === era).length) + ' curiosità');
  }
  // un luogo scelto mostra solo le curiosità dell'epoca
  const roma = ROMA.filter(f => f.era === 'contemporanea');
  if (roma.length){
    await page.click('#mapList .map-place[data-place="Roma"]');
    await expect(page.locator('#mapList .tl-row')).toHaveCount(roma.length);
  }
  // tornando a tutte le epoche ricompaiono tutti
  await page.click('#mapEras [data-era=""]');
  await expect(page.locator('#mapBox .map-dot')).toHaveCount(new Set(WITH_PLACE.map(f => f.place.name)).size);
});
