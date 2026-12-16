// Il widget di Windows 11 vive solo nel service worker: qui sw.js gira in Node con un finto
// self.widgets, un finto periodicSync e finte cache, senza browser.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, expect } = require('@playwright/test');

const root = path.join(__dirname, '..');
const facts = JSON.parse(fs.readFileSync(path.join(root, 'facts.json'), 'utf8'));

function loadSw(){
  const listeners = {};
  const updates = [];
  const opened = [];
  const syncTags = new Set();
  const store = new Map();
  const reply = (body) => ({ ok: true, text: async () => body, json: async () => JSON.parse(body), clone(){ return this; } });
  const cache = {
    match: async (k) => (store.has(k) ? reply(store.get(k)) : undefined),
    put: async (k, r) => { store.set(k, await r.text()); },
    addAll: async () => {},
  };
  const widget = { definition: { tag: 'cronoteca-widget-oggi', msAcTemplate: 'widgets/oggi-template.json', update: 21600 }, instances: [{}] };
  const self = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
    location: { origin: 'https://example.org' },
    registration: {
      scope: 'https://example.org/app/',
      periodicSync: { getTags: async () => [...syncTags], register: async (t) => syncTags.add(t), unregister: async (t) => syncTags.delete(t) },
    },
    widgets: {
      getByTag: async (tag) => (tag === widget.definition.tag ? widget : undefined),
      updateByTag: async (tag, payload) => updates.push({ tag, ...payload }),
    },
    clients: { openWindow: async (url) => opened.push(url) },
  };
  const ctx = {
    self, URL, console,
    caches: { open: async () => cache, match: async () => undefined, keys: async () => [] },
    fetch: async (url) => {
      if (String(url).endsWith('facts.json')) return reply(JSON.stringify(facts));
      return reply(fs.readFileSync(path.join(root, String(url).replace(/^\.\//, '')), 'utf8'));
    },
    Response: class { constructor(b){ this.b = b; } async text(){ return this.b; } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), ctx);
  const fire = async (name, extra) => {
    const waits = [];
    listeners[name]({ widget, waitUntil: (p) => waits.push(p), ...extra });
    await Promise.all(waits);
  };
  return { fire, updates, opened, syncTags };
}

test('il widget mostra la curiosità di oggi, «Un\'altra» la cambia e «Apri» porta alla scheda', async () => {
  const sw = loadSw();
  await sw.fire('widgetinstall');
  expect(sw.syncTags.has('cronoteca-widget-oggi')).toBe(true);
  expect(sw.updates).toHaveLength(1);
  const first = JSON.parse(sw.updates[0].data);
  expect(JSON.parse(sw.updates[0].template).type).toBe('AdaptiveCard');
  const fact = facts.find(f => f.id === first.id);
  expect(fact).toBeTruthy();
  expect(first.title).toBe(fact.title);
  expect(first.text.length).toBeLessThanOrEqual(260);

  await sw.fire('widgetclick', { action: 'altra' });
  const second = JSON.parse(sw.updates[1].data);
  expect(second.id).not.toBe(first.id);

  // «Apri» apre la curiosità mostrata adesso, non la prima del giorno
  await sw.fire('widgetclick', { action: 'apri' });
  expect(sw.opened).toEqual([`https://example.org/app/?scheda=${second.id}`]);

  await sw.fire('widgetuninstall');
  expect(sw.syncTags.has('cronoteca-widget-oggi')).toBe(false);
});
