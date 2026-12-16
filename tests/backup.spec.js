const fs = require('fs');
const { test, expect, openApp } = require('./fixtures');

test('esporta e reimporta preferiti e curiosità lette', async ({ page }) => {
  await openApp(page, {
    'cronoteca-saved-v1': [{ id: 'f-1', era: 'antichita', year: 'I sec. d.C.', title: 'Pecunia non olet', text: 'x' }],
    'cronoteca-read-v1': ['f-2', 'f-3', 'wiki-0101-1900-0'],
  });
  await page.click('#openSettings');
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
  await page.click('#openSettings');
  await page.setInputFiles('#importFile', file);
  await expect(page.locator('#counterText')).toHaveText('1 salvata');
  await page.click('#closeSettings');
  await page.click('#openFavs');
  await expect(page.locator('#favsList .fav')).toHaveCount(1);
  await page.click('#closeFavs');
  await page.click('#openSettings');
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
  await page.click('#openSettings');
  const file = { name: 'altro.json', mimeType: 'application/json', buffer: Buffer.from('{"ciao": 1}') };
  await page.setInputFiles('#importFile', file);
  await expect(page.locator('#toast')).toHaveText('Backup non valido: serve quello esportato da Cronoteca');
  await expect(page.locator('#counterText')).toHaveText('0 salvate');
});

test('senza niente da esportare lo dice', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => readIds.clear());
  await page.click('#openSettings');
  await page.click('#exportBackup');
  await expect(page.locator('#toast')).toHaveText('Niente da esportare per ora');
});

test('dentro un\'altra pagina (come l\'anteprima) il backup passa come testo', async ({ page, baseURL }) => {
  // prima un preferito, salvato nell'app aperta da sola
  await openApp(page, {
    'cronoteca-saved-v1': [{ id: 'f-1', era: 'antichita', year: 'I sec. d.C.', title: 'Pecunia non olet', text: 'x' }],
  });
  await page.setContent(`<iframe src="${baseURL}" style="width:390px;height:800px;border:0"></iframe>`);
  const app = page.frameLocator('iframe');
  await app.locator('#feed .slide .save').first().waitFor();
  await app.locator('#openSettings').click();

  // esportare apre il testo del backup invece di scaricare un file
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  await app.locator('#exportBackup').click();
  const dialog = app.locator('#backupDialog');
  await expect(dialog).toBeVisible();
  await expect(app.locator('#backupTitle')).toHaveText('Backup come testo');
  await expect(app.locator('#backupFile')).toBeHidden();
  const text = await app.locator('#backupText').inputValue();
  const data = JSON.parse(text);
  expect(data.app).toBe('cronoteca');
  expect(data.saved.map(f => f.id)).toEqual(['f-1']);
  // Esc chiude solo la finestra, non le impostazioni
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(app.locator('#settings')).toBeVisible();
  expect(downloaded).toBe(false);

  // si svuota la raccolta e si reimporta incollando il testo
  await app.locator('#settings').evaluate(() => { localStorage.clear(); saved.clear(); updateCounter(); });
  await expect(app.locator('#counterText')).toHaveText('0 salvate');
  await app.locator('#importBackup').click();
  await expect(app.locator('#backupTitle')).toHaveText('Importa un backup');
  await expect(app.locator('#backupFile')).toBeVisible();
  await app.locator('#backupText').fill('non è un backup');
  await app.locator('#backupMain').click();
  await expect(app.locator('#toast')).toHaveText('Backup non valido: serve quello esportato da Cronoteca');
  await expect(dialog).toBeVisible();
  await app.locator('#backupText').fill(text);
  await app.locator('#backupMain').click();
  await expect(dialog).toBeHidden();
  await expect(app.locator('#counterText')).toHaveText('1 salvata');
});
