const fs = require('fs');
const { test, expect, openApp } = require('./fixtures');

test('esporta e reimporta preferiti e curiosità lette', async ({ page }) => {
  await openApp(page, {
    'cronoteca-saved-v1': [{ id: 'f-1', era: 'antichita', year: 'I sec. d.C.', title: 'Pecunia non olet', text: 'x' }],
    'cronoteca-read-v1': ['f-2', 'f-3', 'wiki-0101-1900-0'],
  });
  await page.click('#openFavs');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportBackup')]);
  expect(download.suggestedFilename()).toMatch(/^cronoteca-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const content = fs.readFileSync(await download.path());
  const data = JSON.parse(content.toString('utf8'));
  // il file si passa dalla memoria: un percorso con lettere accentate (come il nome della
  // cartella che Playwright ricava dal titolo della prova) non arriva all'elemento di caricamento
  const file = { name: 'backup.json', mimeType: 'application/json', buffer: content };
  expect(data.app).toBe('cronoteca');
  expect(data.saved.map(f => f.id)).toEqual(['f-1']);
  expect(data.read).toEqual(expect.arrayContaining(['f-2', 'f-3', 'wiki-0101-1900-0']));

  // dati del browser cancellati, poi importazione
  await openApp(page);
  await page.click('#openFavs');
  await page.setInputFiles('#importFile', file);
  await expect(page.locator('#counterText')).toHaveText('1 salvata');
  await expect(page.locator('#favsList .fav')).toHaveCount(1);
  const read = await page.evaluate(() => JSON.parse(localStorage.getItem('cronoteca-read-v1')));
  expect(read).toEqual(expect.arrayContaining(['f-2', 'f-3', 'wiki-0101-1900-0']));

  // reimportare non duplica niente
  await page.setInputFiles('#importFile', file);
  await expect(page.locator('#toast')).toHaveText('Il backup non contiene niente di nuovo');
  await expect(page.locator('#counterText')).toHaveText('1 salvata');
});

test('un file che non è un backup viene rifiutato', async ({ page, consoleErrors }) => {
  consoleErrors.push(/Backup non importato/);
  await openApp(page);
  await page.click('#openFavs');
  const file = { name: 'altro.json', mimeType: 'application/json', buffer: Buffer.from('{"ciao": 1}') };
  await page.setInputFiles('#importFile', file);
  await expect(page.locator('#toast')).toHaveText('File non valido: scegli un backup di Cronoteca');
  await expect(page.locator('#counterText')).toHaveText('0 salvate');
});

test('senza niente da esportare lo dice', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => readIds.clear());
  await page.click('#openFavs');
  await page.click('#exportBackup');
  await expect(page.locator('#toast')).toHaveText('Niente da esportare per ora');
});
