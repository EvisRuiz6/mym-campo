import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const start = source.indexOf('function nativeApp()');
const end = source.indexOf("$$('[data-menu-group]')", start);
assert.ok(start >= 0 && end > start);
const code = source.slice(start, end);

test('the published version and service worker use the same release and bypass cache for version checks', async () => {
  const sw = await readFile(new URL('../service-worker.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const manifest = JSON.parse(await readFile(new URL('../version.json', import.meta.url), 'utf8'));
  const version = Number(source.match(/const WEB_VERSION = (\d+);/)[1]);
  assert.equal(manifest.webVersion, version);
  assert.match(sw, new RegExp('const WEB_VERSION = ' + version + ';'));
  assert.ok(sw.includes('./app.js?v=' + version));
  assert.ok(html.includes('app.js?v=' + version));
  const handlers = {};
  runInNewContext(sw, {
    self: { location: new URL('https://example.com/app/service-worker.js'), addEventListener: (type, handler) => { handlers[type] = handler; } },
    URL
  });
  let intercepted = false;
  handlers.fetch({
    request: { method: 'GET', url: 'https://example.com/app/version.json' },
    respondWith() { intercepted = true; }
  });
  assert.equal(intercepted, false);
  let reply;
  handlers.message({ data: { type: 'GET_WEB_VERSION' }, ports: [{ postMessage: value => { reply = value; } }] });
  assert.equal(reply.webVersion, version);
});

function setup({ native = false, online = true, version = 74, published = 74, workerVersion = 75, stored = new Map(), fail = false } = {}) {
  const elements = Object.fromEntries(['installed-version', 'update-status', 'check-update', 'install-update'].map(id => [id, {
    textContent: '', hidden: false, disabled: false, dataset: {},
    addEventListener(type, handler) { this.handler = handler; }
  }]));
  let fetches = 0;
  let updates = 0;
  let reloads = 0;
  const controller = {
    postMessage(message, ports) { ports[0].send({ webVersion: workerVersion }); }
  };
  class Channel {
    constructor() {
      this.port1 = { onmessage: null, close() {} };
      this.port2 = { send: data => this.port1.onmessage({ data }) };
    }
  }
  runInNewContext(code, {
    WEB_VERSION: version,
    window: { Capacitor: { isNativePlatform: () => native }, confirm: () => true },
    navigator: { onLine: online, serviceWorker: { controller, getRegistration: async () => ({ update: async () => { updates++; } }) } },
    location: { reload() { reloads++; } },
    sessionStorage: {
      getItem: key => stored.get(key) || null,
      setItem: (key, value) => stored.set(key, value),
      removeItem: key => stored.delete(key)
    },
    $: selector => elements[selector.slice(1)],
    fetch: async (url, options) => {
      fetches++;
      assert.equal(url, './version.json');
      assert.equal(options.cache, 'no-store');
      if (fail) throw new Error('red');
      return { ok: true, json: async () => ({ webVersion: published }) };
    },
    MessageChannel: Channel,
    setTimeout,
    clearTimeout,
    console: { error() {} },
    Date,
    Number
  });
  return { elements, stored, counts: () => ({ fetches, updates, reloads }) };
}

test('reports offline and native limitations without checking business data or downloading an APK', async () => {
  const offline = setup({ online: false });
  await offline.elements['check-update'].handler();
  assert.match(offline.elements['update-status'].textContent, /Sin conexión/);
  assert.equal(offline.counts().fetches, 0);
  const native = setup({ native: true });
  await native.elements['check-update'].handler();
  assert.match(native.elements['update-status'].textContent, /APK aún no está configurada/);
  assert.equal(native.counts().fetches, 0);
});

test('distinguishes current, unavailable and newer web releases', async () => {
  const current = setup();
  await current.elements['check-update'].handler();
  assert.match(current.elements['update-status'].textContent, /Ya tienes/);
  assert.equal(current.elements['install-update'].hidden, true);
  const failure = setup({ fail: true });
  await failure.elements['check-update'].handler();
  assert.match(failure.elements['update-status'].textContent, /No se pudo consultar/);
  const newer = setup({ published: 75 });
  await newer.elements['check-update'].handler();
  assert.equal(newer.elements['install-update'].hidden, false);
  assert.equal(newer.elements['install-update'].dataset.version, '75');
});

test('confirms installation only after the new worker is active and the matching version loads', async () => {
  const app = setup({ published: 75 });
  await app.elements['check-update'].handler();
  await app.elements['install-update'].handler();
  assert.equal(app.counts().updates, 1);
  assert.equal(app.counts().reloads, 1);
  assert.equal(app.stored.get('mym-campo-update-target'), '75');
  const updated = setup({ version: 75, stored: app.stored });
  assert.match(updated.elements['update-status'].textContent, /completada/);
  assert.equal(updated.stored.has('mym-campo-update-target'), false);
});
