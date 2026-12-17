// Strumenti comuni alle prove.
// - Wikipedia non viene mai chiamata davvero: risponde una finta API (wiki.mode = 'ok')
//   oppure la richiesta fallisce come senza rete (wiki.mode = 'down', il valore iniziale).
// - Gli errori in console fanno fallire la prova, salvo quelli attesi.
const base = require('@playwright/test');

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const TODAY = { mm: pad(now.getMonth() + 1), dd: pad(now.getDate()) };

function fakeDay(mm, dd, today = TODAY){
  if (mm === today.mm && dd === today.dd){
    return { selected: [
      { year: 1901, text: 'Primo fatto di oggi, scelto per la prova.', pages: [{ title: 'Voce_di_oggi_uno' }] },
      { year: 1787, text: 'Secondo fatto di oggi, scelto per la prova.', pages: [{ title: 'Voce_di_oggi_due' }] },
    ] };
  }
  const years = [-300, 900, 1500, 1750, 1950];
  return { events: years.map((year, k) => ({
    year, text: `Evento finto del ${dd}/${mm}, n. ${k}.`, pages: [{ title: `Voce_${mm}${dd}_${k}` }],
  })) };
}

const test = base.test.extend({
  // Per default le prove usano facts.json senza i giorni degli anniversari, così non dipendono
  // dalla data in cui girano; le prove sugli anniversari li tengono con test.use({ keepDays: true }).
  keepDays: [false, { option: true }],
  noDays: [async ({ page, keepDays }, use) => {
    if (!keepDays){
      await page.route(/facts\.json/, async route => {
        const res = await route.fetch();
        const facts = (await res.json()).map(({ day, ...f }) => f);
        await route.fulfill({ response: res, json: facts });
      });
    }
    await use();
    // una prova che finisce mentre facts.json sta ancora arrivando non deve far fallire la successiva
    if (!keepDays) await page.unrouteAll({ behavior: 'ignoreErrors' });
  }, { auto: true }],

  // Le prove non usano mai il progetto Firebase vero: per default l'app gira senza account
  // (come con firebase-config.js a null); le prove sull'accesso usano un finto cloud.
  noCloud: [async ({ context }, use) => {
    await context.route(/firebase-config\.js/, route => route.fulfill({ contentType: 'text/javascript', body: 'window.CRONOTECA_FIREBASE = null;' }));
    await use();
  }, { auto: true }],

  wiki: [async ({ page }, use) => {
    const state = { mode: 'down', requests: [], today: TODAY };
    await page.route(/wikipedia\.org/, route => {
      const url = route.request().url();
      state.requests.push(url);
      const m = url.match(/onthisday\/all\/(\d\d)\/(\d\d)/);
      if (state.mode !== 'ok' || !m) return route.abort();
      return route.fulfill({
        json: fakeDay(m[1], m[2], state.today),
        headers: { 'access-control-allow-origin': '*' },
      });
    });
    await use(state);
  }, { auto: true }],

  consoleErrors: [async ({ page }, use, testInfo) => {
    const errors = [];
    const expected = []; // le prove possono aggiungere qui gli errori che si aspettano
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      // le richieste a Wikipedia bloccate apposta dalla prova, e il messaggio con cui l'app
      // spegne l'estensione quando Wikipedia non risponde
      if (m.type() === 'error' && !/net::ERR_FAILED|Wikipedia non raggiungibile/.test(m.text())) errors.push(m.text());
    });
    await use(expected);
    const unexpected = errors.filter(e => !expected.some(re => re.test(e)));
    base.expect(unexpected, 'errori in console').toEqual([]);
  }, { auto: true }],
});

// Apre l'app con il localStorage indicato (vuoto se non si passa niente)
async function openApp(page, storage = {}){
  await page.goto('/');
  await page.evaluate(items => {
    localStorage.clear();
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, JSON.stringify(v));
  }, storage);
  await page.reload();
  await page.locator('#feed .slide .save').first().waitFor();
}

// Le curiosità visibili nel feed, in ordine (DIV per la scheda divisoria)
async function feedIds(page){
  return page.$$eval('#feed > .slide', slides => slides.map(s =>
    s.classList.contains('divider-slide') ? 'DIV' : s.dataset.id));
}

// Fissa la data del browser (e il «giorno di oggi» della finta Wikipedia): "2026-07-14"
async function fixDate(page, wiki, iso){
  await page.clock.setFixedTime(new Date(iso + 'T10:00:00'));
  if (wiki) wiki.today = { mm: iso.slice(5, 7), dd: iso.slice(8, 10) };
}

async function allFacts(page){
  return page.evaluate(async () => (await fetch('facts.json')).json());
}

module.exports = { test, expect: base.expect, openApp, feedIds, allFacts, TODAY, fixDate };
