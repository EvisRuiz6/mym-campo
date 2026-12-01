import { execFileSync } from 'node:child_process';

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 30000 }).trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mode = process.argv[2];
if (!['initial', 'updated'].includes(mode)) throw new Error('Invalid device test mode');

adb('shell', 'am', 'start', '-n', 'com.evisruiz.mymcampo/.MainActivity');
let target;
for (let attempt = 0; attempt < 30; attempt++) {
  try {
    const pid = adb('shell', 'pidof', 'com.evisruiz.mymcampo').split(/\s+/)[0];
    adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
    const pages = await (await fetch('http://127.0.0.1:9222/json')).json();
    target = pages.find(page => page.webSocketDebuggerUrl);
    if (target) break;
  } catch {
    await sleep(1000);
  }
}
if (!target) throw new Error('Android WebView debugging did not become available');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let nextId = 0;
const pending = new Map();
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  const callback = pending.get(message.id);
  if (callback) { pending.delete(message.id); callback(message); }
});
function evaluate(expression) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('WebView evaluation timed out')); }, 45000);
    pending.set(id, message => {
      clearTimeout(timer);
      if (message.error || message.result.exceptionDetails) {
        reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
      } else resolve(message.result.result.value);
    });
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
  });
}

for (let i = 0; i < 30; i++) {
  if (await evaluate("typeof requestDeviceLocation === 'function' && !!window.Capacitor?.Plugins?.MymNative")) break;
  if (i === 29) throw new Error('Native plugins were not registered');
  await sleep(1000);
}
const info = await evaluate('window.Capacitor.Plugins.MymNative.getVersion()');
if (info.versionCode !== (mode === 'initial' ? 1 : 2)) throw new Error('Unexpected installed version: ' + JSON.stringify(info));

if (mode === 'initial') {
  adb('shell', 'pm', 'grant', 'com.evisruiz.mymcampo', 'android.permission.ACCESS_COARSE_LOCATION');
  adb('shell', 'pm', 'grant', 'com.evisruiz.mymcampo', 'android.permission.ACCESS_FINE_LOCATION');
  const timer = setInterval(() => {
    try { adb('emu', 'geo', 'fix', '-90.1234', '14.5678'); }
    catch (error) { console.error('Unable to provide emulator GPS fix:', error.message); }
  }, 2000);
  try {
    const position = await evaluate(`new Promise(resolve => requestDeviceLocation(
      p => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      e => resolve({ error: e.code }),
      { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 }
    ))`);
    if (position.error || Math.abs(position.latitude - 14.5678) > 0.001 ||
        Math.abs(position.longitude + 90.1234) > 0.001) throw new Error('GPS did not return the emulator coordinates: ' + JSON.stringify(position));
  } finally { clearInterval(timer); }
  await evaluate(`new Promise((resolve, reject) => {
    localStorage.setItem('mym-android-test', 'preservado');
    const request = indexedDB.open('mym-android-test', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const tx = request.result.transaction('records', 'readwrite');
      tx.objectStore('records').put('dato-guardado', 'key');
      tx.oncomplete = () => { request.result.close(); resolve(true); };
      tx.onerror = () => reject(tx.error);
    };
  })`);
  await evaluate(`window.__jsonTest = 'pending'; downloadJson([{texto:'ubicación 😀'}], 'mym-test.json')
    .then(() => { window.__jsonTest = 'saved'; })
    .catch(error => { window.__jsonTest = 'error:' + error.message; }); true`);
  let clicked = false;
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    adb('shell', 'uiautomator', 'dump', '/sdcard/mym-window.xml');
    const xml = adb('shell', 'cat', '/sdcard/mym-window.xml');
    const node = xml.match(/<node[^>]*text="(?:SAVE|Save|GUARDAR|Guardar)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (node) {
      adb('shell', 'input', 'tap', String((+node[1] + +node[3]) / 2), String((+node[2] + +node[4]) / 2));
      clicked = true;
      break;
    }
  }
  if (!clicked) throw new Error('Android save document dialog was not displayed');
  for (let i = 0; i < 30; i++) {
    const result = await evaluate('window.__jsonTest');
    if (result === 'saved') break;
    if (result && result.startsWith('error:')) throw new Error(result);
    if (i === 29) throw new Error('JSON export did not finish');
    await sleep(1000);
  }
  const document = adb('shell', 'cat', '/sdcard/Download/mym-test.json');
  if (JSON.parse(document)[0].texto !== 'ubicación 😀') throw new Error('JSON document contents differ');
  console.log('Android GPS and JSON save verified');
} else {
  const persisted = await evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('mym-android-test', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const value = request.result.transaction('records').objectStore('records').get('key');
      value.onsuccess = () => { request.result.close(); resolve({ local: localStorage.getItem('mym-android-test'), record: value.result }); };
      value.onerror = () => reject(value.error);
    };
  })`);
  if (persisted.local !== 'preservado' || persisted.record !== 'dato-guardado') throw new Error('Local data was not preserved during update');
  console.log('Signed in-place Android update preserved localStorage and IndexedDB');
  const capture = await evaluate(`(() => {
    const root = document.createElement('div');
    root.innerHTML = childRowMarkup('malezas_detalle', 0);
    const row = root.querySelector('.child-row');
    if (row.querySelector('input[type="file"]')) return 'image input is still present';
    row.querySelector('[data-child-field="% CONTROL"]').value = '80';
    addWeedCompositionRow(row, { tipo: 'Zacate', porcentaje_cobertura: '60' });
    const entry = row.querySelector('[data-weed-row]');
    if (entry.querySelector('[data-weed-type]').value !== 'Zacate' ||
        entry.querySelector('[data-weed-percent]').value !== '60' ||
        !entry.querySelector('[data-weed-lot-percent]').textContent.includes('12%')) return 'incorrect weed inputs';
    const gps = malezasLocationPoint('14.12345678, -90.7654321');
    if (!gps || Math.abs(gps.x - 741237.586937) > 0.1 || Math.abs(gps.y - 1562528.390611) > 0.1) return 'incorrect GPS projection';
    const map = malezasReportMapSvg([], [{ lotCode: '0000017', date: '2026-03-01', location: '14.12345678, -90.7654321' }]);
    if (!map.markup.includes('malezas-location-point')) return 'GPS marker missing';
    window.__weedTest = root;
    document.body.appendChild(root);
    return 'ok';
  })()`);
  if (capture !== 'ok') throw new Error('Android Malezas capture failed: ' + capture);
  console.log('Android Malezas capture hides image upload and calculates weed coverage');
  const gpsTimer = setInterval(() => {
    try { adb('emu', 'geo', 'fix', '-90.1234', '14.5678'); }
    catch (error) { console.error('Unable to provide emulator GPS fix:', error.message); }
  }, 2000);
  try {
    await evaluate("window.__weedTest.querySelector('[data-weed-point]').click(); true");
    let location = '';
    for (let i = 0; i < 30; i++) {
      location = await evaluate("window.__weedTest.querySelector('[data-child-field=\"UBICACIÓN\"]').value");
      if (location) break;
      await sleep(1000);
    }
    if (location !== '14.567800, -90.123400') throw new Error('Lot GPS capture failed: ' + location);
  } finally { clearInterval(gpsTimer); }
  await evaluate("window.__weedTest.remove(); true");
  console.log('Android GPS button captured the individual lot point');
  const preview = await evaluate(`(() => {
    const html = '<!doctype html><html><body><h1>Reporte Malezas</h1><p>Lote 17</p></body></html>';
    showMalezasReportActions(html, () => true);
    const dialog = document.getElementById('malezas-report-preview');
    if (!dialog.open) return 'not opened';
    document.getElementById('malezas-report-close').click();
    if (dialog.open) return 'close button failed';
    showMalezasReportActions(html, () => true);
    return dialog.open ? 'ok' : 'reopen failed';
  })()`);
  if (preview !== 'ok') throw new Error('Android Malezas preview failed: ' + preview);
  console.log('Android report close button returns to the app');
  for (let i = 0; i < 30; i++) {
    if (await evaluate("!document.getElementById('malezas-report-download').disabled")) break;
    if (i === 29) throw new Error('Android report preview did not load');
    await sleep(1000);
  }
  await evaluate("document.getElementById('malezas-report-download').click(); true");
  let printClicked = false;
  let destinationOpened = false;
  let pdfSelected = false;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    adb('shell', 'uiautomator', 'dump', '/sdcard/mym-print.xml');
    const xml = adb('shell', 'cat', '/sdcard/mym-print.xml');
    const destination = xml.match(/<node[^>]*resource-id="com\.android\.printspooler:id\/destination_spinner"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    const pdfOption = xml.match(/<node[^>]*text="(?:Save as PDF|Guardar como PDF)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (!destinationOpened && destination) {
      adb('shell', 'input', 'tap', String((+destination[1] + +destination[3]) / 2), String((+destination[2] + +destination[4]) / 2));
      destinationOpened = true;
      continue;
    }
    if (destinationOpened && !pdfSelected && pdfOption) {
      adb('shell', 'input', 'tap', String((+pdfOption[1] + +pdfOption[3]) / 2), String((+pdfOption[2] + +pdfOption[4]) / 2));
      pdfSelected = true;
      continue;
    }
    const button = xml.match(/<node[^>]*resource-id="com\.android\.printspooler:id\/print_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (pdfSelected && button) {
      adb('shell', 'input', 'tap', String((+button[1] + +button[3]) / 2), String((+button[2] + +button[4]) / 2));
      printClicked = true;
      break;
    }
    if (i === 29) console.log(xml);
  }
  if (!printClicked) throw new Error('Android PDF destination or print button was not available');
  let saved = false;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    adb('shell', 'uiautomator', 'dump', '/sdcard/mym-print.xml');
    const xml = adb('shell', 'cat', '/sdcard/mym-print.xml');
    const button = xml.match(/<node[^>]*text="(?:SAVE|Save|GUARDAR|Guardar)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (button) {
      adb('shell', 'input', 'tap', String((+button[1] + +button[3]) / 2), String((+button[2] + +button[4]) / 2));
      saved = true;
      break;
    }
    if (i === 29) console.log(xml);
  }
  if (!saved) throw new Error('Android PDF save dialog was not displayed');
  await sleep(5000);
  const pdf = adb('shell', 'ls', '/sdcard/Download');
  const pdfName = pdf.split(/\r?\n/).find(name => name.endsWith('.pdf'));
  if (!pdfName || !adb('shell', 'head', '-c', '4', '/sdcard/Download/' + pdfName.replace(/ /g, '\\ ')).startsWith('%PDF')) {
    throw new Error('Android did not save a PDF document');
  }
  console.log('Android print service saved a PDF document');
}
socket.close();
