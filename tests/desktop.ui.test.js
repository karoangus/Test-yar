// تست سرتاسری پوستهٔ دسکتاپ با jsdom — همان ماژول واقعی مرورگر، بدون Electron.
// پوشش: بی‌اثری در مرورگر، ساخت کارت‌ها، هفت وضعیت آپدیت، دکمهٔ دانلود دستی،
// دکمهٔ آپدیت مستقیم، دکمهٔ اعلان آزمایشی (+fallback اعلان وب)، و موتور
// یادآور پایان آزمون با پنجرهٔ رحمت/dedup/پاک‌سازی کلیدهای قدیمی.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  `<!doctype html><html lang="fa" dir="rtl"><body>
     <div id="app"></div>
     <section id="offline-settings" class="offline-settings"><details open></details></section>
   </body></html>`,
  { url: 'https://example.test/', pretendToBeVisual: true },
);

global.window = dom.window;
global.document = dom.window.document;
global.localStorage = dom.window.localStorage;
global.HTMLElement = dom.window.HTMLElement;
global.Event = dom.window.Event;

const W = dom.window;
const $ = (selector) => document.querySelector(selector);
const click = (el) => el.dispatchEvent(new W.Event('click', { bubbles: true, cancelable: true }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const mod = await import('../js/desktop-shell.js');

const MIN = 60_000;
const T0 = 1_700_000_000_000;
let clock = T0;

function exam({ id = 'e1', name = 'آزمون ریاضی', startedAt = clock, durationMinutes = 30, status = 'in_progress' } = {}) {
  return { id, name, status, startedAt, durationMinutes, pausedAt: null, pausedTotalMs: 0 };
}

function fakeBridge(options = {}) {
  const calls = { openExternal: [], nativeNotify: [], checks: 0, downloads: 0, installs: 0 };
  let stateCallback = null;
  const api = {
    isDesktop: true,
    getInfo: async () => ({ version: '1.2.3', installerUrl: 'https://github.com/karoangus/Test-yar/releases/download/v1.2.3/TestYar-Setup-1.2.3.exe' }),
    nativeNotify: async (payload) => {
      calls.nativeNotify.push(payload);
      return options.notifyResult ?? { shown: true };
    },
    checkUpdate: async () => {
      calls.checks += 1;
      return { status: 'checking' };
    },
    downloadUpdate: async () => {
      calls.downloads += 1;
      return { status: 'downloading', percent: 0 };
    },
    installUpdate: async () => {
      calls.installs += 1;
      return { ok: true };
    },
    openExternal: async (url) => {
      calls.openExternal.push(url);
      return { ok: true };
    },
    onUpdateState: (cb) => {
      stateCallback = cb;
      return () => {
        stateCallback = null;
      };
    },
  };
  return { api, calls, pushState: (state) => stateCallback?.(state), hasSubscriber: () => typeof stateCallback === 'function' };
}

let handle = null;
let bridge = null;

test('در مرورگر (بدون پل) کاملاً بی‌اثر است و هیچ کارتی نمی‌سازد', () => {
  assert.equal(mod.initDesktopShell({ win: W, api: null }), false);
  assert.equal($('#shell-desktop-update-card'), null);
  assert.equal($('#shell-desktop-notify-card'), null);
});

test('با پل دسکتاپ کارت‌ها ساخته می‌شوند و init دوباره کارت/تایمر تکراری نمی‌سازد', async () => {
  bridge = fakeBridge();
  handle = mod.initDesktopShell({
    win: W,
    api: bridge.api,
    storage: W.localStorage,
    loadExams: () => [],
  });
  assert.ok(handle && typeof handle.stop === 'function');
  await settle();

  assert.ok($('#shell-desktop-update-card'), 'کارت به‌روزرسانی');
  assert.ok($('#shell-desktop-notify-card'), 'کارت اعلان');
  assert.ok($('#desktop-notify-test'), 'دکمهٔ اعلان آزمایشی');
  assert.equal(bridge.hasSubscriber(), true, 'رندرر در وضعیت آپدیت مشترک می‌شود');
  assert.match($('#desktop-update-version').textContent, /1\.2\.3/, 'نسخهٔ نصب‌شده نمایش داده شود');

  const second = mod.initDesktopShell({ win: W, api: bridge.api });
  assert.equal(second, false, 'init دوباره بی‌اثر است');
  assert.equal(document.querySelectorAll('#shell-desktop-update-card').length, 1, 'کارت تکراری ساخته نمی‌شود');
});

test('هفت وضعیت آپدیت درست رندر می‌شوند (شامل dl-failed)', async () => {
  const statusEl = $('#desktop-update-status');
  const downloadBtn = $('#desktop-update-download');
  const directBtn = $('#desktop-update-direct');
  const installBtn = $('#desktop-update-install');
  const progress = $('#desktop-update-progress');

  bridge.pushState({ status: 'available', version: '9.9.9', manualUrl: '' });
  await settle();
  assert.match(statusEl.textContent, /نسخه جدید موجود است/);
  assert.match(statusEl.textContent, /v9\.9\.9/);
  assert.equal(downloadBtn.hidden, false, 'دکمهٔ دانلود نسخه جدید');
  assert.equal(directBtn.hidden, false, 'دکمهٔ آپدیت مستقیم');
  assert.equal(installBtn.hidden, true);

  bridge.pushState({ status: 'downloading', version: '9.9.9', percent: 42 });
  await settle();
  assert.match(statusEl.textContent, /42٪/);
  assert.equal(progress.hidden, false);
  assert.equal(progress.getAttribute('aria-valuenow'), '42');
  assert.equal($('#desktop-update-progress-bar').style.width, '42%');

  bridge.pushState({ status: 'ready', percent: 100 });
  await settle();
  assert.match(statusEl.textContent, /نصب و راه‌اندازی مجدد/);
  assert.equal(installBtn.hidden, false);
  assert.equal($('#desktop-update-progress-bar').style.width, '100%');

  bridge.pushState({ status: 'dl-failed', error: 'شبکه قطع شد' });
  await settle();
  assert.match(statusEl.textContent, /۹۰ ثانیه/);
  assert.match(statusEl.textContent, /شبکه قطع شد/);
  assert.equal(downloadBtn.hidden, false, 'در dl-failed دانلود دستی باید دیده شود');
  assert.equal(directBtn.hidden, false, 'تلاش دوبارهٔ آپدیت مستقیم مجاز است');
  assert.equal(installBtn.hidden, true);

  bridge.pushState({ status: 'checking' });
  await settle();
  assert.equal($('#desktop-update-check').disabled, true, 'در حین بررسی دکمه غیرفعال است');

  bridge.pushState({ status: 'error', error: 'فید آپدیت پیدا نشد' });
  await settle();
  assert.match(statusEl.textContent, /فید آپدیت پیدا نشد/);
  assert.equal(downloadBtn.hidden, false);
});

test('دکمه‌ها: بررسی، آپدیت مستقیم، دانلود نسخه جدید و نصب', async () => {
  bridge.pushState({ status: 'available', version: '9.9.9', manualUrl: 'https://github.com/karoangus/Test-yar/releases/download/v9.9.9/TestYar-Setup-9.9.9.exe' });
  await settle();

  click($('#desktop-update-check'));
  await settle();
  assert.equal(bridge.calls.checks, 1, 'بررسی به‌روزرسانی صدا زده شود');

  click($('#desktop-update-direct'));
  await settle();
  assert.equal(bridge.calls.downloads, 1, 'آپدیت مستقیم صدا زده شود');

  bridge.pushState({ status: 'ready' });
  await settle();
  click($('#desktop-update-install'));
  await settle();
  assert.equal(bridge.calls.installs, 1, 'نصب صدا زده شود');

  bridge.pushState({ status: 'available', version: '9.9.9', manualUrl: 'https://github.com/karoangus/Test-yar/releases/download/v9.9.9/TestYar-Setup-9.9.9.exe' });
  await settle();
  click($('#desktop-update-download'));
  await settle();
  assert.deepEqual(bridge.calls.openExternal, [
    'https://github.com/karoangus/Test-yar/releases/download/v9.9.9/TestYar-Setup-9.9.9.exe',
  ]);
});

test('دانلود دستی بدون لینک، به صفحهٔ انتشارها می‌رود (نه سکوت)', async () => {
  bridge.calls.openExternal.length = 0;
  bridge.pushState({ status: 'dl-failed', error: 'بی‌شبکه', manualUrl: '' });
  await settle();
  click($('#desktop-update-download'));
  await settle();
  assert.deepEqual(bridge.calls.openExternal, [mod.RELEASES_PAGE_URL]);
});

test('دکمهٔ اعلان آزمایشی: اول nativeNotify، بدون آن fallback اعلان وب', async () => {
  bridge.calls.nativeNotify.length = 0;
  click($('#desktop-notify-test'));
  await settle();
  assert.equal(bridge.calls.nativeNotify.length, 1);
  assert.match(bridge.calls.nativeNotify[0].title, /اعلان آزمایشی/);

  // حالت دوم: main اعلان نمی‌دهد (مثلاً اجازهٔ ویندوز بسته است) → اعلان وب
  const blocked = fakeBridge({ notifyResult: { shown: false, reason: 'unsupported' } });
  const created = [];
  class FakeNotification {
    static permission = 'granted';
    constructor(title, options) {
      created.push({ title, options });
    }
  }
  W.Notification = FakeNotification;

  const result = await mod.notifyWithFallback({
    api: blocked.api,
    win: W,
    payload: { title: 'x', body: 'y', tag: 't' },
  });
  assert.equal(result.ok, true);
  assert.equal(result.channel, 'web');
  assert.equal(created.length, 1);
  assert.equal(created[0].title, 'x');
  delete W.Notification;
});

test('یادآور: پنجرهٔ رحمت، dedup هر رخداد و پاک‌سازی کلیدهای قدیمی', async () => {
  const storage = { data: new Map(), getItem(k) { return this.data.get(k) ?? null; }, setItem(k, v) { this.data.set(k, v); } };
  const sent = [];
  const notify = async (payload, item) => {
    sent.push({ payload, item });
    return { ok: true };
  };

  // آزمون ۳۰ دقیقه‌ای که ۵ دقیقه پیش تمام شده → اعلان دیرهنگام
  const ended = exam({ startedAt: T0, durationMinutes: 30 });
  const first = await mod.runReminderPass({ exams: [ended], now: T0 + 35 * MIN, storage, notify });
  assert.equal(first.sent.length, 1, 'رخداد داخل پنجرهٔ ۱۵ دقیقه‌ای باید اعلان بدهد');
  assert.match(sent[0].payload.title, /پایان زمان آزمون/);
  assert.match(sent[0].payload.body, /۵ دقیقه پیش تمام شد/);
  assert.match(sent[0].payload.tag, /^exam-end:/, 'تگ یکتا برای dedup در main');

  const second = await mod.runReminderPass({ exams: [ended], now: T0 + 36 * MIN, storage, notify });
  assert.equal(second.sent.length, 0, 'همان رخداد دوباره اعلان نمی‌شود');
  assert.equal(sent.length, 1);

  // رخداد خیلی قدیمی (بیش از ۱۵ دقیقه) نباید زنگ بزند
  const stale = await mod.runReminderPass({ exams: [exam({ id: 'e2', startedAt: T0 })], now: T0 + 30 * MIN + 60 * MIN, storage, notify });
  assert.equal(stale.sent.length, 0);

  // آزمون در جریان با پایان آینده: فقط شمارش می‌شود، نه اعلان
  const future = await mod.runReminderPass({ exams: [exam({ id: 'e3', startedAt: T0 + 60 * MIN })], now: T0 + 60 * MIN + MIN, storage, notify });
  assert.equal(future.sent.length, 0);
  assert.equal(future.upcoming, 1, 'آزمون در حال اجرا باید در فهرست انتظار باشد');

  // پاک‌سازی کلیدهای کهنه
  const keys = [
    mod.reminderKeyFor('old', T0 - 3 * 24 * 60 * MIN),
    mod.reminderKeyFor('recent', T0 - 60 * MIN),
    'کلید-نامربوط',
    'testyar.desktop.reminder.v1:notanumber:x',
  ];
  const pruned = mod.pruneReminderKeys(keys, T0);
  assert.deepEqual(pruned, [mod.reminderKeyFor('recent', T0 - 60 * MIN)]);

  // ذخیره‌سازی: کلیدها JSON می‌مانند و بین پاس‌ها حفظ می‌شوند
  const raw = storage.getItem(mod.REMINDER_STORAGE_KEY);
  assert.ok(Array.isArray(JSON.parse(raw)), 'کلیدها در localStorage ذخیره شوند');
});

test('پایان کار: توقف موتور، پاک‌شدن شنونده‌ها و امکان init دوباره', async () => {
  handle.stop();
  await settle();
  const restart = mod.initDesktopShell({ win: W, api: fakeBridge().api, storage: W.localStorage, loadExams: () => [] });
  assert.ok(restart && typeof restart.stop === 'function', 'پس از stop، init دوباره ممکن است');
  restart.stop();
});
