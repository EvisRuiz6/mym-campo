import { execFileSync } from 'node:child_process';

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 30000 }).trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
adb('shell', 'appops', 'set', 'com.evisruiz.mymcampo', 'REQUEST_INSTALL_PACKAGES', 'allow');
adb('shell', 'am', 'start', '-n', 'com.evisruiz.mymcampo/.MainActivity');
const pid = adb('shell', 'pidof', 'com.evisruiz.mymcampo').split(/\s+/)[0];
adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
const pages = await (await fetch('http://127.0.0.1:9222/json')).json();
const socket = new WebSocket(pages.find(page => page.webSocketDebuggerUrl).webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
  expression: `window.__installTest='pending'; window.Capacitor.Plugins.MymNative.installUpdate({
    versionCode:2,url:'https://github.com/EvisRuiz6/mym-campo/releases/download/android-v2/MyM-Campo.apk'
  }).then(()=>window.__installTest='opened').catch(e=>window.__installTest='error:'+e.message); true`,
  returnByValue: true
} }));
for (let i = 0; i < 50; i++) {
  await sleep(2000);
  adb('shell', 'uiautomator', 'dump', '/sdcard/install-window.xml');
  const xml = adb('shell', 'cat', '/sdcard/install-window.xml');
  if (/problem parsing|análisis del paquete|parse|can't install|App not installed/i.test(xml)) {
    console.log(xml);
    console.log(adb('logcat', '-d', '-t', '1500').split('\n').filter(line =>
      /packageinstaller|packageparser|parsing|permission denial|fileprovider|PackageManager/i.test(line)
    ).join('\n'));
    throw new Error('Android installer reported a parsing or installation error');
  }
  const node = xml.match(/<node[^>]*text="(?:INSTALL|Install|INSTALAR|Instalar|UPDATE|Update|ACTUALIZAR|Actualizar)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (node) {
    console.log('Installer confirmation displayed');
    adb('shell', 'input', 'tap', String((+node[1] + +node[3]) / 2), String((+node[2] + +node[4]) / 2));
    for (let j = 0; j < 30; j++) {
      await sleep(2000);
      if (/versionCode=2\b/.test(adb('shell', 'dumpsys', 'package', 'com.evisruiz.mymcampo'))) {
        console.log('Published APK installed through native updater');
        socket.close();
        process.exit(0);
      }
    }
    throw new Error('Installer did not complete');
  }
  if (i === 49) {
    console.log(xml);
    console.log(adb('logcat', '-d', '-t', '1500').split('\n').filter(line =>
      /packageinstaller|packageparser|parsing|permission denial|fileprovider|PackageManager/i.test(line)
    ).join('\n'));
  }
}
throw new Error('Installer confirmation did not appear');
