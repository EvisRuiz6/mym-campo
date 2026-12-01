import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const extract = (start, end) => {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first);
  return source.slice(first, last);
};

test('Android location requests permission and reports denial instead of using browser GPS', async () => {
  let promptCount = 0;
  const geolocation = {
    checkPermissions: async () => ({ location: 'prompt', coarseLocation: 'prompt' }),
    requestPermissions: async () => { promptCount++; return { location: 'denied', coarseLocation: 'denied' }; }
  };
  const location = runInNewContext(
    extract('function requestDeviceLocation(', '\nfunction captureLocation()') + '\nrequestDeviceLocation',
    { nativeApp: () => true, window: { Capacitor: { Plugins: { Geolocation: geolocation } } }, console }
  );
  const result = await new Promise(resolve => location(
    () => resolve('unexpected'),
    error => resolve(error.code),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
  ));
  assert.equal(promptCount, 1);
  assert.equal(result, 1);
});

test('Android location accepts approximate permission and returns its coordinates', async () => {
  const geolocation = {
    checkPermissions: async () => ({ location: 'denied', coarseLocation: 'granted' }),
    getCurrentPosition: async () => ({ coords: { latitude: 14.2, longitude: -90.1, accuracy: 600 } })
  };
  const location = runInNewContext(
    extract('function requestDeviceLocation(', '\nfunction captureLocation()') + '\nrequestDeviceLocation',
    { nativeApp: () => true, window: { Capacitor: { Plugins: { Geolocation: geolocation } } }, console }
  );
  const position = await new Promise((resolve, reject) => location(resolve, reject, {}));
  assert.equal(position.coords.latitude, 14.2);
  assert.equal(position.coords.accuracy, 600);
});

test('Android JSON export streams Unicode safely and reports completion only after file save', async () => {
  let data = '';
  let saved = false;
  const messages = [];
  const plugin = {
    beginExport: async () => {},
    appendExport: async ({ text }) => { data += text; },
    saveExport: async ({ name }) => { assert.equal(name, 'capturas.json'); saved = true; }
  };
  const download = runInNewContext(
    extract('let jsonExportBusy = false;', '\nlet excelExportSequence') + '\ndownloadJson',
    { nativeApp: () => true, window: { Capacitor: { Plugins: { MymNative: plugin } } }, toast: text => messages.push(text), console }
  );
  const records = [{ texto: 'x'.repeat(131050) + '😀' + 'y'.repeat(300) }];
  await download(records, 'capturas.json');
  assert.equal(data, JSON.stringify(records, null, 2));
  assert.equal(saved, true);
  assert.match(messages[0], /guardado/i);
});

test('Android JSON export cleans up and propagates save errors', async () => {
  let cleaned = false;
  const plugin = {
    beginExport: async () => {},
    appendExport: async () => {},
    saveExport: async () => { throw new Error('Cancelado'); },
    cancelExport: async () => { cleaned = true; }
  };
  const download = runInNewContext(
    extract('let jsonExportBusy = false;', '\nlet excelExportSequence') + '\ndownloadJson',
    { nativeApp: () => true, window: { Capacitor: { Plugins: { MymNative: plugin } } }, toast() {}, console }
  );
  await assert.rejects(download([], 'capturas.json'), /Cancelado/);
  assert.equal(cleaned, true);
});
