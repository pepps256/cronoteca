const fs = require('fs');
const path = require('path');
const { test, expect, openApp } = require('./fixtures');

const FAKE = fs.readFileSync(path.join(__dirname, 'fake-cloud.js'), 'utf8');

// accende l'account: un progetto finto in firebase-config.js e il finto cloud al posto di quello vero
async function enableCloud(page, google = false){
  await page.route(/firebase-config\.js/, route => route.fulfill({ contentType: 'text/javascript',
    body: 'window.CRONOTECA_FIREBASE = { apiKey: "prova", authDomain: "prova.firebaseapp.com", projectId: "prova" };' +
      `window.CRONOTECA_GOOGLE = ${google};` }));
  // il finto prende il posto del file vero solo se l'app lo cerca dove sta davvero:
  // se l'indirizzo è sbagliato la risposta resta un 404, come in produzione, e le prove falliscono
  await page.route(/\/cloud\.js/, async route => {
    const real = await route.fetch();
    if (!real.ok()) return route.fulfill({ response: real });
    return route.fulfill({ contentType: 'text/javascript', body: FAKE });
  });
}
const server = page => page.evaluate(() => JSON.parse(localStorage.getItem('__fakecloud') || '{}'));
const today = page => page.evaluate(() => dateKey(new Date()));
// un account già esistente, con l'accesso fatto su questo telefono
const signedIn = (extra = {}) => Object.assign({
  accounts: { 'anna@prova.it': { uid: 'uA', email: 'anna@prova.it', password: 'segreta1', name: 'Anna' } },
  current: 'uA',
  users: { uA: { name: 'Anna', code: 'ANNA01' } },
  codes: { ANNA01: 'uA' }
}, extra);

test('senza progetto Firebase l\'app resta da ospite, senza accesso né rete in più', async ({ page }) => {
  const asked = [];
  page.on('request', r => { if (/cloud\.js|vendor\/firebase/.test(r.url())) asked.push(r.url()); });
  await openApp(page);
  await expect(page.locator('#authDialog')).not.toBeVisible();
  await page.click('#openSettings');
  await expect(page.locator('#accountSec')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.click('#openQuiz');
  await expect(page.locator('.g-card').first()).toBeVisible();
  await expect(page.locator('#gBoard')).toHaveCount(0);
  expect(asked).toEqual([]);
});

test('la prima volta: accedi o continua come ospite, e la scelta resta', async ({ page }) => {
  await enableCloud(page);
  await openApp(page);
  const dialog = page.locator('#authDialog');
  await expect(dialog).toBeVisible();
  // Google non è attivo: si entra con email e password
  await expect(dialog.getByRole('button', { name: 'Continua con Google' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Accedi con email' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Crea un account' })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', 'privacy.html');
  await dialog.getByRole('button', { name: 'Continua come ospite' }).click();
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await page.locator('#feed .slide .save').first().waitFor();
  await expect(dialog).not.toBeVisible();
  // da ospite si può sempre accedere dalle Impostazioni e dalla classifica
  await page.click('#openSettings');
  await expect(page.locator('#accountBody')).toContainText('da ospite');
  await page.locator('#accountBody').getByRole('button', { name: 'Accedi o registrati' }).click();
  await expect(dialog).toBeVisible();
});

test('registrandosi con l\'email i dati da ospite finiscono nell\'account', async ({ page }) => {
  await enableCloud(page);
  await openApp(page, { 'cronoteca-account-v1': { choice: 'guest' } });
  await page.locator('#feed .slide.in-view .save').click();
  const savedId = await page.locator('#feed .slide.in-view').getAttribute('data-id');
  await page.click('#openSettings');
  await page.locator('#accountBody').getByRole('button', { name: 'Accedi o registrati' }).click();
  const dialog = page.locator('#authDialog');
  await dialog.getByRole('button', { name: 'Accedi con email' }).click();
  await dialog.getByRole('button', { name: /Registrati/ }).click();
  // gli errori si leggono in italiano
  await dialog.getByLabel(/Nome/).fill('Marco');
  await dialog.getByLabel('Email').fill('marco@prova.it');
  await dialog.getByLabel(/Password/).fill('123');
  await dialog.getByRole('button', { name: 'Crea l\'account' }).click();
  await expect(dialog.locator('#authMsg')).toHaveText('La password deve avere almeno 6 caratteri.');
  await dialog.getByLabel(/Password/).fill('segreta1');
  await dialog.getByRole('button', { name: 'Crea l\'account' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('#accountBody .acc-name')).toHaveText('Marco');
  await expect(page.locator('#accountBody')).toContainText('marco@prova.it');
  await expect(page.locator('#accountBody .acc-code')).toHaveText(/^C\w{5}$/);
  await expect.poll(async () => {
    const s = await server(page);
    const u = Object.values(s.users)[0];
    return u && u.data ? JSON.parse(u.data).saved.map(f => f.id) : [];
  }).toContain(savedId);
});

test('con Google attivo compare «Continua con Google»', async ({ page }) => {
  await enableCloud(page, true);
  await openApp(page);
  const dialog = page.locator('#authDialog');
  await dialog.getByRole('button', { name: 'Continua con Google' }).click();
  await expect(dialog).not.toBeVisible();
  await page.click('#openSettings');
  await expect(page.locator('#accountBody .acc-name')).toHaveText('Giulia');
});

test('email o password sbagliate, e la password dimenticata', async ({ page }) => {
  await enableCloud(page);
  await openApp(page, { __fakecloud: signedIn({ current: null }) });
  const dialog = page.locator('#authDialog');
  await dialog.getByRole('button', { name: 'Accedi con email' }).click();
  await dialog.getByLabel('Email').fill('anna@prova.it');
  await dialog.getByLabel('Password').fill('sbagliata');
  await dialog.getByRole('button', { name: 'Accedi', exact: true }).click();
  await expect(dialog.locator('#authMsg')).toHaveText('Email o password sbagliate.');
  await dialog.getByRole('button', { name: 'Password dimenticata?' }).click();
  await expect(dialog.getByLabel('Email')).toHaveValue('anna@prova.it');
  await dialog.getByRole('button', { name: 'Manda l\'email' }).click();
  await expect(dialog.locator('#authMsg')).toContainText('controlla la posta');
  expect((await server(page)).calls).toContain('reset:anna@prova.it');
});

test('con l\'accesso i dati dell\'account arrivano sul telefono', async ({ page }) => {
  await enableCloud(page);
  await page.goto('/');
  const fact = await page.evaluate(async () => (await (await fetch('facts.json')).json())[3]);
  const data = { app: 'cronoteca', version: 1, saved: [fact], read: [], passport: null,
    quiz: { games: 4, best: 3210 } };
  await openApp(page, { __fakecloud: signedIn({ users: { uA: { name: 'Anna', code: 'ANNA01', data: JSON.stringify(data) } } }) });
  await expect(page.locator('#authDialog')).not.toBeVisible();
  await expect(page.locator('#counterText .cnt-n')).toHaveText('1');
  await page.click('#openQuiz');
  await expect(page.locator('.g-card[data-game="year"] .g-record')).toContainText('3210');
  // tolta dalla raccolta su un altro telefono: qui sparisce, perché qui non c'era niente da mandare
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('__fakecloud'));
    const d = JSON.parse(s.users.uA.data); d.saved = []; s.users.uA.data = JSON.stringify(d);
    localStorage.setItem('__fakecloud', JSON.stringify(s));
  });
  await page.reload();
  await page.locator('#feed .slide .save').first().waitFor();
  await expect(page.locator('#counterText .cnt-n')).toHaveText('0');
});

test('classifica di oggi con gli amici, e un amico aggiunto con il link', async ({ page }) => {
  await enableCloud(page);
  await page.goto('/');
  const day = await today(page);
  const s = signedIn({
    accounts: {
      'anna@prova.it': { uid: 'uA', email: 'anna@prova.it', password: 'segreta1', name: 'Anna' },
      'luca@prova.it': { uid: 'uL', email: 'luca@prova.it', password: 'x', name: 'Luca' },
      'bea@prova.it': { uid: 'uB', email: 'bea@prova.it', password: 'x', name: 'Bea' }
    },
    users: { uA: { name: 'Anna', code: 'ANNA01' }, uL: { name: 'Luca', code: 'LUCA01' }, uB: { name: 'Bea', code: 'BEA001' } },
    codes: { ANNA01: 'uA', LUCA01: 'uL', BEA001: 'uB' },
    friends: { uA: ['uL'], uL: ['uA'] },
    scores: { uL: { name: 'Luca', days: { [day]: { year: 4100, order: 3000 } } } }
  });
  await openApp(page, { __fakecloud: s, 'cronoteca-quiz-v1': { daily: { date: day, score: 2500, marks: [] } } });
  await page.click('#openQuiz');
  const board = page.locator('#gBoard');
  await expect(board.getByRole('heading', { name: 'Classifica di oggi con gli amici' })).toBeVisible();
  const rows = board.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Luca');
  await expect(rows.nth(0)).toContainText('7100');
  await expect(rows.nth(1)).toContainText('Anna (tu)');
  await expect(rows.nth(1)).toContainText('2500');
  await expect(board).toContainText('ANNA01');

  // il link d'invito di Bea: amici da entrambe le parti
  await page.goto('/?amico=BEA001');
  await expect(page.locator('#toast')).toHaveText('Ora tu e Bea siete amici');
  const after = await server(page);
  expect(after.friends.uA).toContain('uB');
  expect(after.friends.uB).toContain('uA');
  expect(new URL(page.url()).search).toBe('');
});

test('il link di un amico senza accesso chiede di entrare, poi lo aggiunge', async ({ page }) => {
  await enableCloud(page);
  await openApp(page, { __fakecloud: signedIn({ current: null,
    accounts: { 'anna@prova.it': { uid: 'uA', email: 'anna@prova.it', password: 'segreta1', name: 'Anna' }, 'bea@prova.it': { uid: 'uB', email: 'bea@prova.it', password: 'x', name: 'Bea' } },
    users: { uA: { name: 'Anna', code: 'ANNA01' }, uB: { name: 'Bea', code: 'BEA001' } }, codes: { ANNA01: 'uA', BEA001: 'uB' } }),
    'cronoteca-account-v1': { choice: 'guest' } });
  await page.goto('/?amico=BEA001');
  const dialog = page.locator('#authDialog');
  await expect(dialog.getByRole('heading')).toHaveText('Diventa amico di chi ti ha invitato');
  await dialog.getByRole('button', { name: 'Accedi con email' }).click();
  await dialog.getByLabel('Email').fill('anna@prova.it');
  await dialog.getByLabel('Password').fill('segreta1');
  await dialog.getByRole('button', { name: 'Accedi', exact: true }).click();
  await expect(page.locator('#toast')).toHaveText('Ora tu e Bea siete amici');
});

test('uscire togliendo i dati, ed eliminare l\'account', async ({ page }) => {
  await enableCloud(page);
  await openApp(page, { __fakecloud: signedIn(), 'cronoteca-account-v1': { choice: 'account', uid: 'uA' } });
  await page.locator('#feed .slide.in-view .save').click();
  await expect(page.locator('#counterText .cnt-n')).toHaveText('1');
  await page.click('#openSettings');
  await page.locator('#accountBody').getByRole('button', { name: 'Esci' }).click();
  await page.locator('#authDialog').getByRole('button', { name: 'Esci e togli i dati da questo telefono' }).click();
  await expect(page.locator('#counterText .cnt-n')).toHaveText('0');
  // i dati erano già nell'account: rientrando tornano
  const s = await server(page);
  expect(JSON.parse(s.users.uA.data).saved).toHaveLength(1);
  await expect(page.locator('#accountBody')).toContainText('da ospite');

  await page.locator('#accountBody').getByRole('button', { name: 'Accedi o registrati' }).click();
  const dialog = page.locator('#authDialog');
  await dialog.getByRole('button', { name: 'Accedi con email' }).click();
  await dialog.getByLabel('Email').fill('anna@prova.it');
  await dialog.getByLabel('Password').fill('segreta1');
  await dialog.getByRole('button', { name: 'Accedi', exact: true }).click();
  await expect(page.locator('#counterText .cnt-n')).toHaveText('1');

  await page.locator('#accountBody').getByRole('button', { name: 'Elimina l\'account' }).click();
  await dialog.getByRole('button', { name: 'Elimina l\'account' }).click();
  await expect(page.locator('#toast')).toHaveText('Account eliminato');
  const gone = await server(page);
  expect(gone.users.uA).toBeUndefined();
  expect(gone.codes.ANNA01).toBeUndefined();
  await expect(page.locator('#accountBody')).toContainText('da ospite');
  await expect(page.locator('#counterText .cnt-n')).toHaveText('1'); // sul telefono restano
});

const AxeBuilder = require('@axe-core/playwright').default;
for (const scheme of ['dark', 'light']) test.describe(`accessibilità, tema ${scheme === 'dark' ? 'scuro' : 'chiaro'}`, () => {
  test.use({ colorScheme: scheme });
  test('benvenuto, accesso, account e classifica', async ({ page }) => {
    const check = async (include) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).include(include).analyze();
      expect(violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' ; ')}`)).toEqual([]);
    };
    await enableCloud(page);
    await openApp(page);
    await expect(page.locator('#authDialog')).toBeVisible();
    await check('#authDialog');
    await page.locator('#authDialog').getByRole('button', { name: 'Accedi con email' }).click();
    await check('#authDialog');
    await page.locator('#authDialog').getByRole('button', { name: /Registrati/ }).click();
    await page.locator('#authDialog').getByLabel(/Nome/).fill('Marco');
    await page.locator('#authDialog').getByLabel('Email').fill('marco@prova.it');
    await page.locator('#authDialog').getByLabel(/Password/).fill('segreta1');
    await page.locator('#authDialog').getByRole('button', { name: 'Crea l\'account' }).click();
    await expect(page.locator('#authDialog')).not.toBeVisible();
    await page.click('#openSettings');
    await expect(page.locator('#accountBody .acc-name')).toBeVisible();
    await page.waitForTimeout(400);
    await check('#accountSec');
    await page.keyboard.press('Escape');
    await page.click('#openQuiz');
    await expect(page.locator('#gBoard table')).toBeVisible();
    await check('#gBoard');
  });
});
