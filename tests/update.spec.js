const { test, expect, openApp } = require('./fixtures');

// da qui in poi la pagina sul server risulta cambiata, come dopo una pubblicazione
async function publishNewVersion(page){
  await page.route(url => new URL(url).pathname === '/', async route => {
    const res = await route.fetch();
    const body = (await res.text()).replace('</body>', '<!-- nuova versione -->\n</body>');
    await route.fulfill({ response: res, body });
  });
}

const fingerprintReady = page => expect.poll(() => page.evaluate(() => pageFingerprint)).not.toBeNull();

test('nessun avviso se la pagina non è cambiata', async ({ page }) => {
  await openApp(page);
  await fingerprintReady(page);
  expect(await page.evaluate(() => checkForUpdate())).toBe(false);
  await expect(page.locator('#updateBar')).toBeHidden();
});

test('una nuova versione fa comparire l\'invito ad aggiornare', async ({ page }) => {
  await openApp(page);
  await fingerprintReady(page);
  await publishNewVersion(page);
  expect(await page.evaluate(() => checkForUpdate())).toBe(true);
  await expect(page.locator('#updateBar')).toBeVisible();
  await expect(page.locator('#updateBar .update-text')).toHaveText('È disponibile una nuova versione di Cronoteca');

  // «Aggiorna» ricarica la pagina: con la versione nuova l'avviso non c'è più
  await Promise.all([page.waitForEvent('load'), page.click('#updateNow')]);
  await page.locator('#feed .slide .save').first().waitFor();
  await fingerprintReady(page);
  expect(await page.evaluate(() => checkForUpdate())).toBe(false);
  await expect(page.locator('#updateBar')).toBeHidden();
});

test('«più tardi» chiude l\'avviso', async ({ page }) => {
  await openApp(page);
  await fingerprintReady(page);
  await publishNewVersion(page);
  await page.evaluate(() => checkForUpdate());
  await page.click('#updateLater');
  await expect(page.locator('#updateBar')).toBeHidden();
  // non ricompare a ogni controllo, solo alla prossima apertura
  expect(await page.evaluate(() => checkForUpdate())).toBe(false);
  await expect(page.locator('#updateBar')).toBeHidden();
});

test('al ritorno sull\'app si controlla', async ({ page }) => {
  await openApp(page);
  await fingerprintReady(page);
  await publishNewVersion(page);
  await page.evaluate(() => {
    lastUpdateCheck = 0; // come se l'ultimo controllo fosse di tanto tempo fa
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#updateBar')).toBeVisible();
});
