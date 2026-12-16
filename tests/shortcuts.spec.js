const { test, expect, openApp } = require('./fixtures');

// le scorciatoie che compaiono tenendo premuta l'icona dell'app installata
async function shortcuts(page){
  const manifest = await (await page.request.get('/manifest.json')).json();
  return manifest.shortcuts;
}

test('il manifest offre sfida di oggi, passaporto e ricerca', async ({ page }) => {
  const list = await shortcuts(page);
  expect(list.map(s => s.short_name)).toEqual(['Sfida di oggi', 'Passaporto', 'Cerca']);
  for (const s of list){
    expect(s.url).toMatch(/^\.\/index\.html\?/);
    const icon = await page.request.get('/' + s.icons[0].src);
    expect(icon.ok()).toBe(true);
  }
});

test('ogni scorciatoia apre il suo pannello e poi l\'indirizzo torna pulito', async ({ page }) => {
  await openApp(page);
  const [daily, passport, search] = (await shortcuts(page)).map(s => s.url.replace('./', '/'));

  await page.goto(daily);
  await expect(page.locator('#quiz')).toBeVisible();
  await expect(page.locator('#qWhere')).toHaveText("Indovina l'anno · sfida di oggi");
  await expect(page.locator('#qConfirm')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');

  await page.goto(passport);
  await expect(page.locator('#passport')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');

  await page.goto(search);
  await expect(page.locator('#search')).toBeVisible();
  await expect(page.locator('#searchInput')).toBeFocused();
  expect(new URL(page.url()).search).toBe('');
});

test('la sfida di oggi già fatta: la scorciatoia mostra il risultato invece di ripartire', async ({ page }) => {
  await openApp(page);
  const key = await page.evaluate(() => dateKey(new Date()));
  await page.evaluate(k => localStorage.setItem('cronoteca-quiz-v1', JSON.stringify({ games: 1, best: 3000, daily: { date: k, score: 3000, marks: [1000, 1000, 1000, 0, 0] } })), key);
  await page.goto('/index.html?gioco=oggi');
  await expect(page.locator('#quiz .g-card[data-game="year"] .g-status')).toContainText('Sfida di oggi completata');
});
