const { test, expect, openApp } = require('./fixtures');

const theme = page => page.evaluate(() => document.documentElement.dataset.theme);
const bg = page => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe('telefono in tema chiaro', () => {
  test.use({ colorScheme: 'light' });

  test('segue il telefono, e la scelta fatta nella raccolta resta', async ({ page }) => {
    await openApp(page);
    expect(await theme(page)).toBe('light');
    expect(await bg(page)).toBe('rgb(245, 239, 227)');
    expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#F5EFE3');

    await page.click('#openSettings');
    await expect(page.locator('.theme-pick input[value="auto"]')).toBeChecked();
    await page.locator('.theme-pick label', { hasText: 'Scuro' }).click();
    expect(await theme(page)).toBe('dark');
    expect(await bg(page)).toBe('rgb(13, 11, 18)');
    expect(await page.evaluate(() => localStorage.getItem('cronoteca-theme'))).toBe('dark');

    // riaprendo l'app il tema scelto c'è già prima che parta il codice dell'app
    await page.reload();
    await page.waitForSelector('#feed .slide');
    expect(await theme(page)).toBe('dark');
    await page.click('#openSettings');
    await expect(page.locator('.theme-pick input[value="dark"]')).toBeChecked();

    // «come il telefono» toglie la scelta
    await page.locator('.theme-pick label', { hasText: 'Come il telefono' }).click();
    expect(await theme(page)).toBe('light');
    expect(await page.evaluate(() => localStorage.getItem('cronoteca-theme'))).toBeNull();
  });
});

test.describe('telefono in tema scuro', () => {
  test.use({ colorScheme: 'dark' });

  test('si può scegliere il chiaro, e cambiando il telefono vale la scelta', async ({ page }) => {
    await openApp(page);
    expect(await theme(page)).toBe('dark');
    await page.click('#openSettings');
    await page.locator('.theme-pick label', { hasText: 'Chiaro' }).click();
    expect(await theme(page)).toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await theme(page)).toBe('light');
  });

  test('in automatico cambia insieme al telefono', async ({ page }) => {
    await openApp(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => theme(page)).toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => theme(page)).toBe('dark');
  });
});

test('nel tema chiaro le scene non sono mai di notte, e cambiando tema si ridisegnano', async ({ page }) => {
  await openApp(page, { 'cronoteca-theme': 'light' });
  // in un tema chiaro nessuna delle curiosità ha il cielo notturno
  const times = await page.evaluate(() => FACTS.slice(0, 120).map(f => {
    const box = document.createElement('div'); box.innerHTML = sceneSvg(f);
    return box.firstElementChild.dataset.time;
  }));
  expect(times).not.toContain('notte');
  expect(new Set(times).size).toBeGreaterThan(1);
  // nel tema scuro le notti ci sono
  await page.evaluate(() => setTheme('dark'));
  const dark = await page.evaluate(() => FACTS.slice(0, 120).map(f => {
    const box = document.createElement('div'); box.innerHTML = sceneSvg(f);
    return box.firstElementChild.dataset.time;
  }));
  expect(dark).toContain('notte');
  // una scena notturna già disegnata diventa di giorno passando al chiaro
  const id = await page.evaluate(() => {
    for (const box of document.querySelectorAll('.slide .scene')){
      const svg = box.firstElementChild;
      if (svg && svg.dataset.time === 'notte') return box.dataset.id;
    }
    const box = document.querySelector('.slide .scene');
    const f = FACTS.find(x => { const d = document.createElement('div'); d.innerHTML = sceneSvg(x); return d.firstElementChild.dataset.time === 'notte'; });
    box.dataset.id = f.id; box.innerHTML = sceneSvg(f);
    return f.id;
  });
  await page.evaluate(() => setTheme('light'));
  expect(await page.evaluate(id => document.querySelector(`.slide .scene[data-id="${id}"] svg`).dataset.time, id)).toBe('giorno');
});
