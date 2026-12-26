// تست‌های «ذخیرهٔ آفلاین» — باگ گزارش‌شده: دکمه خطا می‌داد.
// سه سناریو جدا با import تازه (query یکتا) و jsdom مستقل:
//  ۱) پوستهٔ دسکتاپ: هیچ دکمهٔ ذخیره/تست/نصب و هیچ خطایی نباید باشد.
//  ۲) مرورگر بدون controller ولی با worker فعال (clients.claim نرسیده):
//     پیام‌دادن باید به worker فعال برود، نه خطای no_controller.
//  ۳) مرورگر با شکست ثبت سرویس‌ورکر: پیام روشن، بدون استثنای ناخواسته.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

let importCounter = 0;

/** دنیای تازه + import مستقل offline.js (چون ماژول وضعیت سراسری دارد) */
async function makeWorld({ desktop = false, serviceWorker } = {}) {
  const dom = new JSDOM(
    '<!doctype html><html lang="fa" dir="rtl"><body><div id="offlineBanner" hidden></div><div id="app"><header class="app-header"></header></div><section id="offline-settings"></section></body></html>',
    { url: 'https://example.test/project/' },
  );
  const win = dom.window;
  win.matchMedia = () => ({ matches: false });
  if (desktop) win.testyarDesktop = { isDesktop: true };
  if (serviceWorker) Object.defineProperty(win.navigator, 'serviceWorker', { value: serviceWorker, configurable: true });

  global.window = win;
  global.document = win.document;
  global.Node = win.Node;
  global.MutationObserver = win.MutationObserver;
  global.localStorage = win.localStorage;
  Object.defineProperty(global, 'navigator', { value: win.navigator, configurable: true });

  importCounter += 1;
  await import(`../js/offline.js?case=${importCounter}`);
  return { win, doc: win.document, $: (id) => win.document.getElementById(id) };
}

const lastToast = (doc) => [...doc.querySelectorAll('.toast-text')].at(-1)?.textContent ?? '';
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

test('دسکتاپ: دکمه‌های آفلاین حذف شده‌اند و هیچ خطایی نمی‌دهد', async () => {
  let registerCalls = 0;
  const { win, doc, $ } = await makeWorld({
    desktop: true,
    serviceWorker: {
      controller: null,
      register: async () => { registerCalls += 1; return {}; },
      ready: Promise.resolve({}),
      addEventListener() {},
      removeEventListener() {},
    },
  });

  assert.equal($('save-offline'), null, 'دکمهٔ ذخیره در دسکتاپ نباید باشد');
  assert.equal($('test-offline'), null);
  assert.equal($('install-offline'), null);
  assert.match($('offline-settings').textContent, /نصب شده‌اند/, 'پیام «از قبل آفلاین است»');
  assert.match($('offline-settings').textContent, /«ذخیرهٔ آفلاین» لازم نیست/);

  assert.equal(await win.lpEnsureOfflineReady(), true, 'بدون خطا و بدون کار لازم');
  assert.equal(await win.lpTestOffline(), true);
  assert.equal(registerCalls, 0, 'در دسکتاپ سرویس‌ورکر ثبت نمی‌شود');
  // نصب/تم/پشتیبان از این کارت به صفحهٔ تنظیمات منتقل شده‌اند (v4.7.0)
  assert.equal($('install-offline'), null, 'دکمهٔ نصب از کارت آفلاین برداشته شد');
  assert.doesNotMatch(lastToast(doc), /کامل نشد|ناقص|خطا/);
});

test('مرورگر بدون controller: پیام به worker فعال می‌رود (بدون خطای no_controller)', async () => {
  const messages = [];
  const worker = {
    postMessage(data, ports) {
      messages.push(data.type);
      ports[0].postMessage({ version: JSON.parse(JSON.stringify(data.version)), missing: [] });
    },
  };
  const { win, doc, $ } = await makeWorld({
    serviceWorker: {
      controller: null,
      register: async () => ({ active: worker }),
      ready: Promise.resolve({ active: worker }),
      addEventListener() {},
      removeEventListener() {},
    },
  });

  assert.ok($('save-offline'), 'در مرورگر دکمهٔ ذخیره هست');
  const ok = await win.lpEnsureOfflineReady();
  assert.equal(ok, true, 'کاربر نباید خطای «کنترل‌کننده نیست» ببیند');
  assert.deepEqual(messages, ['OFFLINE_STATUS'], 'درخواست به worker فعال رسید');
  assert.match($('offlineStatusText').textContent, /آماده/);
  assert.doesNotMatch(lastToast(doc), /کامل نشد/);
});

test('مرورگر با شکست ثبت سرویس‌ورکر: پیام روشن و بازگشت false', async () => {
  const { win, doc, $ } = await makeWorld({
    serviceWorker: {
      controller: null,
      register: async () => { throw new Error('SecurityError'); },
      ready: Promise.resolve({}),
      addEventListener() {},
      removeEventListener() {},
    },
  });

  assert.equal(await win.lpEnsureOfflineReady(), false);
  assert.match(lastToast(doc), /سرویس آفلاین|مرورگر/, 'پیام باید علت را بگوید');
  assert.equal($('save-offline').disabled, false, 'دکمه پس از خطا آزاد می‌شود');
});

test('مرورگر بدون Service Worker API: خطای صریح، نه استثنای رهاشده', async () => {
  const { win, doc } = await makeWorld({ serviceWorker: null });
  assert.equal('serviceWorker' in win.navigator, false);
  assert.equal(await win.lpEnsureOfflineReady(), false);
  assert.match(lastToast(doc), /سرویس آفلاین|مرورگر/);
  await settle();
});
