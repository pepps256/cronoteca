const { test, expect, openApp } = require('./fixtures');
const fs = require('fs');

// finge un telefono dove il promemoria si può accendere (app installata, Chrome su Android)
async function fakeSupport(page, calls){
  await page.exposeFunction('reminderCall', (what) => calls.push(what));
  await page.addInitScript(() => {
    if (!('periodicSync' in ServiceWorkerRegistration.prototype)) Object.defineProperty(ServiceWorkerRegistration.prototype, 'periodicSync', { get(){ return null; } });
    let perm = 'default';
    Object.defineProperty(Notification, 'permission', { get: () => perm });
    Notification.requestPermission = async () => { perm = 'granted'; return perm; };
    const realQuery = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (d) => d && d.name === 'periodic-background-sync' ? Promise.resolve({ state: 'granted' }) : realQuery(d);
    const reg = {
      periodicSync: {
        register: async (tag, o) => { window.reminderCall('register ' + tag + ' ' + o.minInterval); },
        unregister: async (tag) => { window.reminderCall('unregister ' + tag); },
      },
      active: { postMessage: (m) => window.reminderCall('message ' + m) },
    };
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(reg) });
  });
}

test('promemoria: si accende e si spegne, chiedendo il permesso', async ({ page }) => {
  const calls = [];
  await fakeSupport(page, calls);
  await openApp(page);
  await page.click('#openSettings');
  const toggle = page.locator('#reminderToggle');
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(toggle).toBeChecked();
  await expect(page.locator('#reminderNote')).toContainText('Acceso');
  expect(calls).toEqual(['register cronoteca-oggi 86400000', 'message promemoria-prova']);
  expect(await page.evaluate(() => localStorage.getItem('cronoteca-reminder'))).toBe('1');
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  expect(calls).toContain('unregister cronoteca-oggi');
  expect(await page.evaluate(() => localStorage.getItem('cronoteca-reminder'))).toBeNull();
});

test('promemoria: dove non si può lo dice, e resta il calendario', async ({ page }) => {
  await page.addInitScript(() => { delete ServiceWorkerRegistration.prototype.periodicSync; });
  await openApp(page);
  await page.click('#openSettings');
  await expect(page.locator('#reminderToggle')).toBeDisabled();
  await expect(page.locator('#reminderNote')).toContainText('funziona solo con l\'app installata, con Chrome su Android');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#reminderCal')]);
  expect(download.suggestedFilename()).toBe('cronoteca-promemoria.ics');
  const ics = fs.readFileSync(await download.path(), 'utf8');
  expect(ics).toContain('RRULE:FREQ=DAILY');
  expect(ics).toMatch(/DTSTART:\d{8}T090000\r\n/);
  expect(ics).toContain('https://pepps256.github.io/cronoteca/');
});

// Chromium senza finestra non concede le notifiche: il codice del service worker si prova
// nella pagina, con un finto «self» che registra le notifiche invece di mostrarle.
async function runReminder(page, force){
  return page.evaluate(async (force) => {
    const code = await (await fetch('sw.js')).text();
    const shown = [];
    const fakeSelf = { addEventListener(){}, location, registration: { scope: location.href, showNotification: async (title, o) => { shown.push({ title, body: o.body, url: o.data.url }); } } };
    const sw = new Function('self', code + '; return { dailyReminder };')(fakeSelf);
    await sw.dailyReminder(force);
    return shown;
  }, force);
}

test.describe('con le date degli anniversari', () => {
  test.use({ keepDays: true });
test('la notifica mostra una curiosità di oggi, una volta al giorno, e porta alla sua scheda', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-07-14T10:00:00'));
  await page.goto('/');
  await page.evaluate(() => caches.delete('cronoteca-stato'));
  const shown = await runReminder(page, false);
  expect(shown).toHaveLength(1);
  const facts = JSON.parse(fs.readFileSync('facts.json', 'utf8'));
  const fact = facts.find(f => shown[0].url === './?scheda=' + f.id);
  expect(fact).toBeTruthy();
  expect(fact.day).toBe('07-14');
  expect(shown[0].body).toBe(fact.title);
  expect(shown[0].title).toBe(`Accadde oggi, nel ${fact.year}`);
  // lo stesso giorno non torna, se non per la prova
  expect(await runReminder(page, false)).toHaveLength(0);
  expect(await runReminder(page, true)).toHaveLength(1);
  // il giorno dopo sì
  await page.clock.setFixedTime(new Date('2026-07-15T10:00:00'));
  expect(await runReminder(page, false)).toHaveLength(1);
});

});

test('il service worker ascolta la sincronizzazione periodica e il tocco sulla notifica', async ({ page }) => {
  await page.goto('/');
  const code = await page.evaluate(async () => (await fetch('sw.js')).text());
  expect(code).toContain("addEventListener('periodicsync'");
  expect(code).toContain("addEventListener('notificationclick'");
  // la cache con il giorno dell'ultimo promemoria sopravvive ai rilasci
  expect(code).toContain('k !== CACHE_NAME && k !== STATE_CACHE');
});
