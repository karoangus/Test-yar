// تست‌های لایهٔ دسکتاپ (Electron) — همه خالص و بدون اجرای Electron.
//
// چرا این‌ها مهم‌اند: خود Electron در sandbox/CI قابل اجرای تعاملی نیست، پس
// منطق حساس (ماشین حالت آپدیت، watchdog ۹۰ ثانیه، قاعدهٔ لینک انتشار، اعلان
// از main، پل امن preload، سرو app://) اینجا با نمونهٔ تقلبی تست می‌شود و
// هم‌خوانی فایل‌های پیکربندی/CI هم به‌صورت استاتیک بررسی می‌شود.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  APP_ID,
  REPO,
  OWNER,
  assetUrlForVersion,
  compareVersions,
  installerFileName,
  installerUrl,
  isAllowedExternalUrl,
  normalizeVersion,
  releaseTag,
} from '../electron/lib/release.js';
import {
  STALL_TIMEOUT_MS,
  UPDATE_STATUS,
  canInstallNow,
  canOpenManualDownload,
  canStartDirectDownload,
  createUpdateState,
  isStalled,
  progressPercent,
  reduceUpdateState,
} from '../electron/lib/update-state.js';
import { createUpdaterController } from '../electron/updater.js';
import { createNotifier, sanitizeNotificationPayload } from '../electron/notifications.js';
import { IPC, registerIpcHandlers } from '../electron/ipc.js';
import { contentTypeFor, resolveAssetPath } from '../electron/lib/protocol.js';
import { DESKTOP_STATUS, MANIFEST_URL } from '../js/desktop-shell.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const APP_VERSION = JSON.parse(read('app-version.json')).version;

// ── قاعدهٔ واحد نسخه و لینک (باگ #۲: ۴۰۴) ────────────────────────────────────

test('قاعدهٔ واحد: تگ = v + نسخهٔ کامل، فایل = TestYar-Setup-<نسخهٔ کامل>.exe', () => {
  assert.equal(releaseTag('4.4.0'), 'v4.4.0');
  assert.equal(releaseTag('v4.4.0'), 'v4.4.0', 'v ابتدایی دوبار تکرار نمی‌شود');
  assert.equal(installerFileName('4.4.0'), 'TestYar-Setup-4.4.0.exe');
  assert.equal(
    installerUrl('4.4.0'),
    'https://github.com/karoangus/Test-yar/releases/download/v4.4.0/TestYar-Setup-4.4.0.exe',
  );
  // همان باگ قدیمی: نسخهٔ کامل در تگ و «v24.28.0.0»سازی نباید برگردد.
  const url = installerUrl(APP_VERSION);
  assert.ok(url.includes(`/releases/download/v${APP_VERSION}/`), url);
  assert.equal(url.includes(`v${APP_VERSION}.0/`), false, url);
  assert.throws(() => normalizeVersion('4.4'), /نامعتبر/);
  assert.throws(() => normalizeVersion(''), /نامعتبر/);
});

test('compareVersions/isNewerVersion درست و مقاوم به ورودی خراب', () => {
  assert.equal(compareVersions('4.4.0', '4.3.9'), 1);
  assert.equal(compareVersions('4.4.0', '4.4.0'), 0);
  assert.equal(compareVersions('4.3.0', '4.4.0'), -1);
  assert.equal(compareVersions('10.0.0', '9.9.9'), 1);
});

test('فقط https و میزبان‌های مجاز باز می‌شوند (openExternal امن)', () => {
  assert.equal(isAllowedExternalUrl('https://github.com/karoangus/Test-yar/releases'), true);
  assert.equal(isAllowedExternalUrl('https://karoangus.github.io/Test-yar/'), true);
  assert.equal(isAllowedExternalUrl('http://github.com/x'), false, 'http مجاز نیست');
  assert.equal(isAllowedExternalUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedExternalUrl('file:///C:/Windows/system32/calc.exe'), false);
  assert.equal(isAllowedExternalUrl('https://evil.example.com/x'), false);
  assert.equal(isAllowedExternalUrl(null), false);
});

// ── ماشین حالت آپدیت ────────────────────────────────────────────────────────

test('هفت وضعیت قراردادی آپدیت، هم در main و هم در رندرر یکسان‌اند', () => {
  assert.deepEqual(Object.values(UPDATE_STATUS).sort(), Object.values(DESKTOP_STATUS).sort());
  assert.deepEqual(
    [...Object.values(UPDATE_STATUS)].sort(),
    ['available', 'checking', 'dl-failed', 'downloading', 'error', 'idle', 'ready'],
  );
});

test('گذارهای حالت: idle → checking → available → downloading → ready', () => {
  let state = createUpdateState({ currentVersion: '1.0.0' });
  assert.equal(state.status, UPDATE_STATUS.IDLE);

  state = reduceUpdateState(state, { type: 'check-started' });
  assert.equal(state.status, UPDATE_STATUS.CHECKING);

  state = reduceUpdateState(state, { type: 'check-available', version: '1.1.0' });
  assert.equal(state.status, UPDATE_STATUS.AVAILABLE);
  assert.equal(state.version, '1.1.0');
  assert.ok(state.manualUrl.includes('/releases/download/v1.1.0/'), state.manualUrl);

  state = reduceUpdateState(state, { type: 'download-started' });
  state = reduceUpdateState(state, { type: 'download-progress', transferred: 420, total: 1000 });
  assert.equal(state.status, UPDATE_STATUS.DOWNLOADING);
  assert.equal(state.percent, 42);

  state = reduceUpdateState(state, { type: 'download-done' });
  assert.equal(state.status, UPDATE_STATUS.READY);
  assert.equal(state.percent, 100);

  // حالت قبلی هرگز تغییر نمی‌کند (بدون mutation مشترک)
  const before = createUpdateState();
  const after = reduceUpdateState(before, { type: 'check-started' });
  assert.equal(before.status, UPDATE_STATUS.IDLE);
  assert.notEqual(after.status, UPDATE_STATUS.IDLE);
});

test('وضعیت dl-failed با پیام روشن، و دانلود در جریان با بررسی تازه قطع نمی‌شود', () => {
  let state = reduceUpdateState(createUpdateState(), { type: 'download-started' });
  state = reduceUpdateState(state, { type: 'stalled', message: 'گیر کرد' });
  assert.equal(state.status, UPDATE_STATUS.DL_FAILED);
  assert.equal(state.error, 'گیر کرد');

  const downloading = reduceUpdateState(createUpdateState(), { type: 'download-progress', transferred: 1, total: 100 });
  const stillDownloading = reduceUpdateState(downloading, { type: 'check-started' });
  assert.equal(stillDownloading.status, UPDATE_STATUS.DOWNLOADING);

  const ready = reduceUpdateState(createUpdateState(), { type: 'download-done' });
  assert.equal(reduceUpdateState(ready, { type: 'check-available', version: '9.9.9' }).status, UPDATE_STATUS.READY);
});

test('درصد پیشرفت و آستانهٔ ۹۰ ثانیه‌ای stall', () => {
  assert.equal(progressPercent(0, 100), 0);
  assert.equal(progressPercent(50, 100), 50);
  assert.equal(progressPercent(100, 0), 0, 'حجم صفر → ۰ نه NaN');
  assert.equal(progressPercent(500, 100), 100, 'بیش از ۱۰۰ درصد، ۱۰۰ می‌شود');

  assert.equal(STALL_TIMEOUT_MS, 90_000);
  assert.equal(isStalled(0, 10 ** 12), false, 'بدون شروع دانلود، stall معنا ندارد');
  assert.equal(isStalled(1_000, 1_000 + 89_999), false);
  assert.equal(isStalled(1_000, 1_000 + 90_000), true);
});

test('قواعد فعال‌بودن دکمه‌ها بر اساس وضعیت', () => {
  const available = { status: UPDATE_STATUS.AVAILABLE };
  assert.equal(canOpenManualDownload(available), true);
  assert.equal(canStartDirectDownload(available), true);
  assert.equal(canInstallNow(available), false);

  const failed = { status: UPDATE_STATUS.DL_FAILED };
  assert.equal(canOpenManualDownload(failed), true, 'در dl-failed دانلود دستی باید ممکن باشد');
  assert.equal(canStartDirectDownload(failed), true, 'تلاش دوبارهٔ آپدیت مستقیم مجاز است');

  const ready = { status: UPDATE_STATUS.READY };
  assert.equal(canInstallNow(ready), true);
  assert.equal(canStartDirectDownload(ready), false);

  assert.equal(canOpenManualDownload({ status: UPDATE_STATUS.IDLE }), false);
});

// ── کنترلر آپدیت با electron-updater تقلبی ──────────────────────────────────

function fakeAutoUpdater() {
  const emitter = new EventEmitter();
  emitter.checkForUpdates = () => {
    emitter.emit('checking-for-update');
    setImmediate(() => emitter.emit('update-available', { version: '9.9.9' }));
    return Promise.resolve();
  };
  emitter.downloadUpdate = () => Promise.resolve();
  emitter.quitAndInstall = (quiet, runAfter) => {
    emitter.installed = { quiet, runAfter };
  };
  return emitter;
}

function makeController(overrides = {}) {
  const autoUpdater = overrides.autoUpdater ?? fakeAutoUpdater();
  const states = [];
  const timers = { fn: null, count: 0 };
  let fakeNow = 1_000_000;
  const controller = createUpdaterController({
    autoUpdater,
    currentVersion: '1.0.0',
    onState: (state) => states.push(state),
    now: () => fakeNow,
    setIntervalFn: (fn) => {
      timers.fn = fn;
      timers.count += 1;
      return 1;
    },
    clearIntervalFn: () => {
      timers.fn = null;
    },
    ...overrides.controller,
  });
  return {
    controller,
    autoUpdater,
    states,
    timers,
    advance: (ms) => {
      fakeNow += ms;
    },
    now: () => fakeNow,
  };
}

test('کنترلر: available از autoUpdater، بعد دانلود با watchdog، سپس ready', async () => {
  const harness = makeController();
  const { controller, autoUpdater, states, timers } = harness;

  controller.checkForUpdates();
  await new Promise((resolve) => setImmediate(resolve));
  autoUpdater.emit('update-available', { version: '9.9.9' });
  assert.equal(controller.getState().status, UPDATE_STATUS.AVAILABLE);
  assert.equal(controller.getState().version, '9.9.9');
  assert.ok(states.length >= 2, 'وضعیت‌ها به بیرون منتشر می‌شوند');

  controller.downloadUpdate();
  assert.equal(controller.getState().status, UPDATE_STATUS.DOWNLOADING);
  assert.equal(timers.count, 1, 'فقط یک watchdog ساخته می‌شود');
  assert.ok(typeof timers.fn === 'function');

  autoUpdater.emit('download-progress', { transferred: 30, total: 300 });
  assert.equal(controller.getState().percent, 10);

  autoUpdater.emit('update-downloaded', { version: '9.9.9' });
  assert.equal(controller.getState().status, UPDATE_STATUS.READY);
  assert.equal(timers.fn, null, 'watchdog پس از پایان دانلود پاک می‌شود');

  const result = controller.installUpdate();
  assert.equal(result.ok, true);
  assert.deepEqual(autoUpdater.installed, { quiet: false, runAfter: true });
});

test('کنترلر: ۹۰ ثانیه بدون پیشرفت → dl-failed با لینک دانلود دستی', () => {
  const harness = makeController();
  const { controller, timers, advance } = harness;

  controller.downloadUpdate();
  assert.equal(controller.getState().status, UPDATE_STATUS.DOWNLOADING);

  advance(60_000);
  timers.fn(); // ۶۰ ثانیه: هنوز زود است
  assert.equal(controller.getState().status, UPDATE_STATUS.DOWNLOADING);

  advance(31_000);
  timers.fn(); // ۹۱ ثانیه بدون پیشرفت
  const state = controller.getState();
  assert.equal(state.status, UPDATE_STATUS.DL_FAILED);
  assert.match(state.error, /۹۰ ثانیه/);
  // نسخهٔ مقصد در این سناریو اعلام نشده، پس لینک به صفحهٔ انتشارها می‌رسد.
  assert.match(state.manualUrl, /^https:\/\/github\.com\/karoangus\/Test-yar\/releases/, 'لینک دانلود دستی باید ساخته شود');
  assert.equal(timers.fn, null, 'watchdog بعد از stall خاموش می‌شود (بدون تایمر تکراری)');
});

test('کنترلر: اگر نسخهٔ مقصد معلوم باشد، لینک دستی همان فایل EXE است', async () => {
  const harness = makeController();
  const { controller, autoUpdater, timers, advance } = harness;
  controller.checkForUpdates();
  await new Promise((resolve) => setImmediate(resolve));
  autoUpdater.emit('update-available', { version: '9.9.9' });
  assert.match(controller.getState().manualUrl, /\/releases\/download\/v9\.9\.9\/TestYar-Setup-9\.9\.9\.exe$/);

  controller.downloadUpdate();
  advance(95_000);
  timers.fn();
  assert.equal(controller.getState().status, UPDATE_STATUS.DL_FAILED);
  assert.match(controller.getState().manualUrl, /TestYar-Setup-9\.9\.9\.exe$/);
});

test('کنترلر: پیشرفت دانلود watchdog را ریست می‌کند', () => {
  const harness = makeController();
  const { controller, autoUpdater, timers, advance } = harness;

  controller.downloadUpdate();
  advance(85_000);
  autoUpdater.emit('download-progress', { transferred: 10, total: 100 }); // پیشرفت در ثانیهٔ ۸۵
  advance(10_000); // ۹۵ ثانیه از شروع، ولی فقط ۱۰ ثانیه از آخرین پیشرفت
  timers.fn();
  assert.equal(controller.getState().status, UPDATE_STATUS.DOWNLOADING);
  assert.equal(controller.getState().percent, 10);
});

test('کنترلر: خطای دانلود → error (نه گیر روی ۰٪) و نصب قبل از آماده‌شدن رد می‌شود', () => {
  const harness = makeController();
  const { controller, autoUpdater, timers } = harness;

  assert.deepEqual(controller.installUpdate().ok, false);

  controller.downloadUpdate();
  autoUpdater.emit('error', new Error('net::ERR_CONNECTION_RESET'));
  const state = controller.getState();
  assert.equal(state.status, UPDATE_STATUS.ERROR);
  assert.match(state.error, /ERR_CONNECTION_RESET/);
  assert.equal(timers.fn, null);
});

test('کنترلر: در نسخهٔ توسعه (enabled=false) بررسی صادقانه اعلام می‌شود', () => {
  const harness = makeController({ controller: { enabled: false } });
  const state = harness.controller.checkForUpdates();
  assert.equal(state.status, UPDATE_STATUS.ERROR);
  assert.equal(state.unsupported, true);
});

// ── اعلان از main process ───────────────────────────────────────────────────

function fakeNotificationClass() {
  const instances = [];
  class FakeNotification {
    constructor(options) {
      this.options = options;
      this.handlers = {};
      instances.push(this);
    }
    on(event, handler) {
      this.handlers[event] = handler;
      return this;
    }
    show() {
      this.shown = true;
    }
  }
  FakeNotification.isSupported = () => true;
  FakeNotification.instances = instances;
  return FakeNotification;
}

test('اعلان: از main فرستاده می‌شود، تکراری نمی‌شود و کلیک پنجره را جلو می‌آورد', () => {
  const Notification = fakeNotificationClass();
  const windowCalls = [];
  const fakeWindow = {
    isMinimized: () => true,
    restore: () => windowCalls.push('restore'),
    show: () => windowCalls.push('show'),
    focus: () => windowCalls.push('focus'),
  };
  let clock = 10_000;
  const notifier = createNotifier({
    Notification,
    getWindow: () => fakeWindow,
    now: () => clock,
  });

  const first = notifier.show({ title: 'پایان آزمون', body: 'زمان تمام شد', tag: 'exam:1' });
  assert.equal(first.shown, true);
  assert.equal(Notification.instances.length, 1);
  assert.equal(Notification.instances[0].shown, true);

  const duplicate = notifier.show({ title: 'پایان آزمون', body: 'زمان تمام شد', tag: 'exam:1' });
  assert.equal(duplicate.shown, false);
  assert.equal(duplicate.reason, 'duplicate');
  assert.equal(Notification.instances.length, 1, 'اعلان دوباره فرستاده نمی‌شود');

  Notification.instances[0].handlers.click();
  assert.deepEqual(windowCalls, ['restore', 'show', 'focus']);

  clock += 61_000; // پنجرهٔ dedup تمام شد
  const later = notifier.show({ title: 'پایان آزمون', body: 'دوباره', tag: 'exam:1' });
  assert.equal(later.shown, true);
});

test('اعلان: payload خراب رد می‌شود و عنوان خالی اعلان نمی‌سازد', () => {
  assert.equal(sanitizeNotificationPayload(null), null);
  assert.equal(sanitizeNotificationPayload({ title: '   ' }), null);
  assert.equal(sanitizeNotificationPayload({ body: 'بدون عنوان' }), null);
  const clean = sanitizeNotificationPayload({ title: ' ت ', body: 'b', tag: 'x', silent: true });
  assert.deepEqual(clean, { title: 'ت', body: 'b', tag: 'x', silent: true });

  const Notification = fakeNotificationClass();
  const notifier = createNotifier({ Notification });
  assert.deepEqual(notifier.show({ title: '' }), { shown: false, reason: 'invalid' });
  assert.equal(Notification.instances.length, 0);
});

test('اعلان: اگر سیستم پشتیبانی نکند، شکست گزارش می‌شود (بدون کرش)', () => {
  const Notification = fakeNotificationClass();
  Notification.isSupported = () => false;
  const notifier = createNotifier({ Notification });
  assert.deepEqual(notifier.show({ title: 'x' }), { shown: false, reason: 'unsupported' });
  assert.equal(Notification.instances.length, 0);
});

// ── IPC ─────────────────────────────────────────────────────────────────────

function fakeIpcMain() {
  const handlers = new Map();
  return {
    handle: (channel, fn) => handlers.set(channel, fn),
    removeHandler: (channel) => handlers.delete(channel),
    handlers,
  };
}

test('IPC: کانال‌ها درست وصل می‌شوند و openExternal فقط لینک مجاز را باز می‌کند', async () => {
  const ipcMain = fakeIpcMain();
  const opened = [];
  const notified = [];
  const notifier = { show: (payload) => (notified.push(payload), { shown: true }) };
  const updater = {
    checkForUpdates: () => ({ status: UPDATE_STATUS.AVAILABLE, version: '9.9.9' }),
    downloadUpdate: () => ({ status: UPDATE_STATUS.DOWNLOADING }),
    installUpdate: () => ({ ok: false, reason: 'not-ready' }),
  };

  const dispose = registerIpcHandlers({
    ipcMain,
    notifier,
    updater,
    getInfo: () => ({ version: APP_VERSION }),
    openExternal: async (url) => opened.push(url),
  });

  assert.equal(ipcMain.handlers.has(IPC.getInfo), true);
  assert.deepEqual(await ipcMain.handlers.get(IPC.getInfo)({}), { version: APP_VERSION });

  await ipcMain.handlers.get(IPC.notify)({}, { title: 'سلام' });
  assert.equal(notified.length, 1);

  assert.equal((await ipcMain.handlers.get(IPC.checkUpdate)({})).status, UPDATE_STATUS.AVAILABLE);
  assert.equal((await ipcMain.handlers.get(IPC.installUpdate)({})).ok, false);

  const blocked = await ipcMain.handlers.get(IPC.openExternal)({}, 'javascript:alert(1)');
  assert.equal(blocked.ok, false);
  assert.deepEqual(opened, [], 'لینک غیرمجاز باز نمی‌شود');

  const allowed = await ipcMain.handlers.get(IPC.openExternal)({}, installerUrl(APP_VERSION));
  assert.equal(allowed.ok, true);
  assert.deepEqual(opened, [installerUrl(APP_VERSION)]);

  dispose();
  assert.equal(ipcMain.handlers.size, 0, 'پاک‌سازی، ثبت تکراری را جلوگیری می‌کند');
});

// ── سرو app:// ──────────────────────────────────────────────────────────────

test('سرو app://: مسیر امن، گارد عبور از مسیر و MIME درست', () => {
  const root = path.resolve('/app/dist');
  assert.equal(resolveAssetPath('app://testyar/index.html', root), path.join(root, 'index.html'));
  assert.equal(resolveAssetPath('app://testyar/', root), path.join(root, 'index.html'));
  assert.equal(
    resolveAssetPath('app://testyar/src/styles/app.css?v=4.4.0', root),
    path.join(root, 'src/styles/app.css'),
  );
  assert.equal(resolveAssetPath('app://other/index.html', root), null, 'میزبان دیگر رد می‌شود');
  // URL استاندارد خودش «%2e%2e» را نرمال می‌کند؛ مسیر همیشه داخل dist می‌ماند.
  assert.equal(resolveAssetPath('app://testyar/%2e%2e/%2e%2e/secret.txt', root), path.join(root, 'secret.txt'));
  // اسلش کدشده نرمال نمی‌شود؛ گارد باید آن را رد کند (خروج از dist ممنوع).
  assert.equal(resolveAssetPath('app://testyar/%2e%2e%2f%2e%2e%2fsecret.txt', root), null, 'عبور از مسیر مسدود');
  assert.equal(resolveAssetPath('app://testyar/..%2f..%2fsecret.txt', root), null, 'عبور از مسیر مسدود');
  assert.equal(resolveAssetPath('https://testyar/index.html', root), null);
  assert.equal(contentTypeFor('a.js'), 'text/javascript; charset=utf-8');
  assert.equal(contentTypeFor('a.css'), 'text/css; charset=utf-8');
  assert.equal(contentTypeFor('a.webmanifest'), 'application/manifest+json; charset=utf-8');
  assert.equal(contentTypeFor('a.bin'), 'application/octet-stream');
});

// ── بررسی‌های استاتیک پوسته و پیکربندی ─────────────────────────────────────

test('preload فقط چند متد مشخص را expose می‌کند و ipcRenderer کامل نمی‌دهد', () => {
  const preload = read('electron/preload.cjs');
  assert.match(preload, /contextBridge\.exposeInMainWorld\('testyarDesktop'/);
  assert.equal(/exposeInMainWorld\(['"]ipcRenderer/.test(preload), false);
  assert.equal(/exposeInMainWorld\([^)]*,\s*ipcRenderer\s*\)/.test(preload), false);
  assert.equal(/nodeIntegration/.test(preload), false);
  for (const method of ['getInfo', 'nativeNotify', 'checkUpdate', 'downloadUpdate', 'installUpdate', 'openExternal', 'onUpdateState']) {
    assert.ok(new RegExp(`\\b${method}:`).test(preload), `متد ${method} در preload تعریف شود`);
  }
  // نام کانال‌ها باید عیناً با electron/ipc.js یکی باشد.
  const channelsInPreload = new Set([...preload.matchAll(/'([a-z]+:[a-z-]+)'/g)].map((m) => m[1]));
  const channelsInMain = new Set(Object.values(IPC));
  assert.deepEqual([...channelsInPreload].sort(), [...channelsInMain].sort());
});

test('main: tray، پس‌زمینهٔ بدون کندی، AppUserModelId، امنیت و طرح app://', () => {
  const main = read('electron/main.js');
  assert.ok(main.includes('setBackgroundThrottling(false)'), 'تایمر در پس‌زمینه کند نشود');
  assert.ok(main.includes('app.setAppUserModelId(APP_ID)'), 'هویت اعلان ویندوز');
  assert.ok(main.includes('new Tray('), 'tray ساخته شود');
  assert.match(main, /mainWindow\.on\('close'[\s\S]{0,600}preventDefault\(\)/, 'بستن پنجره = پنهان‌شدن در tray');
  assert.match(main, /if \(!tray\)[\s\S]{0,80}isQuitting = true/, 'بدون tray نباید برنامه گم شود');
  assert.match(main, /mainWindow\.hide\(\)/, 'پنهان‌شدن در tray');
  assert.ok(main.includes('requestSingleInstanceLock'), 'اجرای دوم پنجرهٔ قبلی را جلو می‌آورد');
  assert.ok(main.includes('registerSchemesAsPrivileged'), 'طرح app:// پیش از ready');
  assert.ok(main.includes('contextIsolation: true'));
  assert.ok(main.includes('nodeIntegration: false'));
  assert.ok(main.includes('sandbox: true'));
  assert.ok(main.includes('preload: path.join(DIR, \'preload.cjs\')'));
  assert.ok(main.includes('autoDownload = false'), 'دانلود فقط با کلیک کاربر');
  assert.ok(main.includes('enabled: app.isPackaged'), 'در نسخهٔ توسعه آپدیت صادقانه غیرفعال است');
  assert.equal(APP_ID, 'com.karoangus.testyar');
});

test('پیکربندی electron-builder: NSIS + artifactName + فید GitHub', () => {
  const yml = read('electron-builder.yml');
  assert.match(yml, /output: out\/electron/, 'خروجی در پوشهٔ نادیده‌گرفته‌شدهٔ out/');
  assert.match(yml, /target: nsis/);
  assert.match(yml, /artifactName: TestYar-Setup-\$\{version\}\.\$\{ext\}/);
  assert.match(yml, new RegExp(`owner: ${OWNER}`));
  assert.match(yml, new RegExp(`repo: ${REPO}`));
  assert.match(yml, /provider: github/);

  // artifactName باید دقیقاً همان نامی را بسازد که release.js و manifest می‌گویند.
  const template = yml.match(/artifactName:\s*(\S+)/)[1];
  const rendered = template.replace('${version}', APP_VERSION).replace('${ext}', 'exe');
  assert.equal(rendered, installerFileName(APP_VERSION));
});

test('package.json: نقطهٔ ورود Electron و وابستگی‌های لازم', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.main, 'electron/main.js');
  assert.equal(typeof pkg.dependencies['electron-updater'], 'string', 'electron-updater باید dependency باشد');
  assert.equal(typeof pkg.devDependencies.electron, 'string');
  assert.equal(typeof pkg.devDependencies['electron-builder'], 'string');
  assert.match(pkg.scripts['electron:build'], /electron-builder --win nsis --publish never/);
});

test('CI: بیلد ویندوز، کپی latest.yml و آپلود exe/blockmap/latest.yml', () => {
  const workflow = read('.github/workflows/build-releases.yml');
  assert.ok(workflow.includes('runs-on: windows-latest'));
  assert.ok(workflow.includes('electron-builder --win nsis --publish never'), '--publish never');
  assert.match(workflow, /cp "\$EXE" "\$BLOCKMAP" "\$LATEST" out\/desktop\//, 'کپی exe/blockmap/latest.yml');
  assert.match(workflow, /gh release (upload|create)[^\n]*\$LATEST/, 'latest.yml در ریلیز آپلود شود');
  assert.match(workflow, /needs: \[version, android, desktop\]/);
  // اجباری بودن latest.yml: اگر نبود، job باید fail شود.
  assert.match(workflow, /فایل لازم بیلد پیدا نشد/);
});

test('manifest و قاعدهٔ لینک در یک راستا هستند (بدون ۴۰۴)', () => {
  const manifest = JSON.parse(read('update-manifest.json'));
  assert.equal(manifest.version, APP_VERSION);
  assert.equal(manifest.desktop.version, APP_VERSION);
  assert.equal(manifest.desktop.fileName, installerFileName(APP_VERSION));
  assert.equal(manifest.desktop.url, installerUrl(APP_VERSION));
  assert.ok(manifest.desktop.url.includes(`/releases/download/v${APP_VERSION}/`));
  assert.equal(manifest.desktop.url.includes(`v${APP_VERSION}.0/`), false);
  assert.equal(MANIFEST_URL, './update-manifest.json');
});
