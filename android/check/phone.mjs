// Runs on GitHub against a pretend phone: says no to notifications, presses the settings button,
// switches them on there, goes back, and checks that the page is allowed to send reminders.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const APP = 'io.github.salmaan730.workout';
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8 });
const sh = (c) => adb('shell', c);
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
mkdirSync('screens', { recursive: true });
let shots = 0;
const shot = (name) => writeFileSync(`screens/${++shots}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
async function until(what, fn, seconds = 60) {
  for (let i = 0; i < seconds; i++) { try { const v = await fn(); if (v) return v; } catch { /* not ready */ } await sleep(1); }
  shot('failed'); console.log(sh('dumpsys activity activities | grep -iE "resumed|Hist " | head -20'));
  try { console.log('On screen:', words()); } catch (e) { console.log('Screen cannot be read:', String(e.stderr || e.message).slice(0, 300)); }
  console.log('Permission:', await page('Notification.permission').catch((e) => e.message));
  console.log('Crashes:\n' + adb('logcat', '-d', '-b', 'crash').slice(-5000));
  console.log('Log:\n' + adb('logcat', '-d').split('\n').filter((l) => /salmaan730|TWALauncher|TrustedWeb|ActivityTaskManager: (START|Force)/i.test(l)).slice(-50).join('\n'));
  throw new Error(`Never happened: ${what}`);
}
const tap = (node) => { const [a, b, c, d] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number); sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`); };
function screen() {
  for (;;) {
    sh('rm -f /sdcard/ui.xml'); sh('uiautomator dump /sdcard/ui.xml');
    const nodes = sh('cat /sdcard/ui.xml').match(/<node [^>]*>/g) ?? [];
    // A slow pretend phone complains about other apps. Close that and look again
    const wait = nodes.some((n) => /responding"/.test(n)) && nodes.find((n) => /text="Wait"/.test(n));
    if (!wait) return nodes;
    tap(wait);
  }
}
const front = () => sh('dumpsys activity activities | grep -E "topResumedActivity|ResumedActivity" | head -1').trim();

// Runs code in the page the app shows
async function page(code, tapped = true) {
  adb('forward', 'tcp:9222', 'localabstract:chrome_devtools_remote');
  const list = await (await fetch('http://127.0.0.1:9222/json')).json();
  const target = list.find((t) => t.type === 'page' && t.url.includes('/workout-app/?app'));
  if (!target) throw new Error('page not open');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; });
  const answer = new Promise((yes) => { ws.onmessage = (m) => yes(JSON.parse(m.data)); });
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true, userGesture: tapped } }));
  const { result } = await Promise.race([answer, sleep(40).then(() => ({ result: { result: { value: 'no answer' } } }))]);
  ws.close();
  return result.exceptionDetails ? `error: ${result.exceptionDetails.exception?.description}` : result.result.value;
}

// A phone that has just started may drop the connection, so ask until it is ready
for (let t = 1; ; t++) {
  try {
    execFileSync('adb', ['root'], { timeout: 15000 }); await sleep(3);
    if (execFileSync('adb', ['shell', 'id -u; getprop sys.boot_completed'], { encoding: 'utf8', timeout: 15000 }).trim().split(/\s+/).join() === '0,1') break;
  } catch { /* not ready */ }
  if (t === 20) throw new Error('The pretend phone never got ready');
  await sleep(3);
}
sh('settings put global hide_error_dialogs 1'); // a slow pretend phone complains about other apps
console.log('Chrome', sh('dumpsys package com.android.chrome | grep versionName | head -1').trim());
// The app with the real key proves by itself that it belongs to the site. A test copy has a throwaway key, so there the proof is skipped.
const real = existsSync('apk/workout.apk');
console.log(real ? 'Testing the real app' : 'Testing a copy with a throwaway key');
sh(`echo '_ --disable-fre --no-first-run --no-default-browser-check ${real ? '' : '--disable-digital-asset-link-verification-for-url="https://salmaan730.github.io"'}' > /data/local/tmp/chrome-command-line`);
sh('chmod 644 /data/local/tmp/chrome-command-line'); sh('am set-debug-app --persistent com.android.chrome');
adb('install', real ? 'apk/workout.apk' : 'apk/debug.apk');
if (real) await until('the phone accepts the proof file', () => /salmaan730\.github\.io: verified/.test(sh(`pm get-app-links ${APP}`)), 90);
else {
  await until('the phone has checked the proof file', () => /salmaan730\.github\.io: (?!none)/.test(sh(`pm get-app-links ${APP}`)), 60);
  sh(`pm set-app-links-allowed --user 0 --package ${APP} true`);
  sh(`pm set-app-links-user-selection --user 0 --package ${APP} true salmaan730.github.io`);
}
sh(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
await until('the page opens', () => page('document.readyState === "complete"'), 120);
await sleep(8); shot('open');
console.log('Start:', await page('JSON.stringify({ permission: Notification.permission, fullScreen: matchMedia("(display-mode: standalone)").matches, text: document.body.innerText.slice(0, 80) })'));

const words = () => screen().map((n) => n.match(/ text="([^"]+)"/)?.[1]).filter(Boolean).join(' | ').slice(0, 300);
function why() {
  console.log('On screen:', words(), front());
  console.log(sh(`pm get-app-links ${APP}`), sh(`dumpsys package ${APP} | grep -E "POST_NOTIF|versionCode"`));
  console.log(adb('logcat', '-d').split('\n').filter((l) => /TWA|TrustedWeb|cr_|chromium|NotificationPermission|GrantPermissions/i.test(l)).slice(-40).map((l) => l.slice(0, 240)).join('\n'));
}
// Say no
await page('void Notification.requestPermission()');
let no;
for (let t = 0; t < 12 && !no; t++) { await sleep(2); try { no = screen().find((n) => /text="Don\S{1,8}t allow"/i.test(n)); } catch { /* still moving */ } }
console.log('Question', no ? 'shown' : 'not shown'); shot('question');
if (!no) { why(); throw new Error('The phone did not ask'); }
tap(no); await sleep(3);
const after = await page('Notification.permission');
console.log('After saying no:', after);
if (after !== 'default') throw new Error('The page must be able to ask again');

const href = readFileSync('app.js', 'utf8').match(/intent:\/\/[^']+/)[0];
await page(`{ const a = document.createElement('a'); a.href = ${JSON.stringify(href)}; document.body.append(a); a.click(); }`);
await until('the phone settings open', () => /com\.android\.settings.*AppNotificationSettings/.test(front()), 30);
await until('the settings of Workout show', () => { const n = screen(); return n.some((x) => /text="[^"]*Workout/.test(x)) && n; }, 25);
shot('settings');
console.log('Button opened the settings page of Workout');
const allowed = () => /POST_NOTIFICATIONS: granted=true/.test(sh(`dumpsys package ${APP} | grep POST_NOTIFICATIONS`));
await until('notifications are switched on', async () => {
  if (allowed()) return true;
  const nodes = screen();
  const off = nodes.find((n) => /text="(All|Allow|Use)[^"]*notifications"/.test(n)) ?? nodes.find((n) => /checkable="true"/.test(n) && /checked="false"/.test(n));
  if (off) tap(off); else console.log('No switch yet:', words());
  await sleep(3);
  return allowed();
}, 8);
shot('switched-on');
console.log('Switched on in the settings');
sh('input keyevent BACK');
// The page asks again when it comes back, without a tap. The phone must answer yes by itself
await until('the page may send notifications', async () => (await page('Notification.requestPermission()', false)) === 'granted', 8);
await sleep(5); await until('the page is open again', () => page('document.readyState === "complete" && Notification.permission === "granted"')); shot('back');
console.log('Back in the app, notifications are allowed:', front());

const key = readFileSync('app.js', 'utf8').match(/PUSH_KEY = '([^']+)'/)[1];
console.log('Connecting to the notification service:', await page(`navigator.serviceWorker.ready.then((w) => w.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ${JSON.stringify(key)} })).then((s) => 'works, ' + new URL(s.endpoint).host, (e) => 'failed, ' + e.message)`));
console.log('A notification:', await page(`navigator.serviceWorker.ready.then((w) => w.showNotification('Workout day', { body: 'Test' })).then(() => 'shown', (e) => 'failed, ' + e.message)`));
await sleep(3);
console.log(sh('dumpsys notification --noredact | grep -E "NotificationRecord.*workout" | head -3') || 'No notification from this app found');
sh('cmd statusbar expand-notifications'); await sleep(2); shot('notification');
