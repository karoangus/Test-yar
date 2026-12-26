// تست صفحهٔ تنظیمات (درخواست کاربر: همهٔ گزینه‌ها یک‌جا، نه پراکنده در برنامه).
//
// پوشش: مسیر #/settings، وجود همهٔ بخش‌ها، «انتقال» کارت آفلاین و کارت‌های
// به‌روزرسانی به داخل صفحه و برگشتشان به جای اول، تغییر تم از تنظیمات و
// ماندگاری آن، انتقال پشتیبان‌گیری از تاریخچه به تنظیمات، و اینکه سربرگ خانه
// دیگر دکمهٔ تم/نصب پراکنده ندارد.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  `<!doctype html><html lang="fa" dir="rtl"><body>
     <div id="offlineBanner" hidden></div>
     <div id="app"></div>
     <div id="settings-park" hidden><section id="offline-settings" class="offline-settings"><details class="offline-card"><summary>آفلاین</summary><p>متن آفلاین</p></details></section></div>
   </body></html>`,
  { url: 'http://localhost:8080/' },
);

dom.window.scrollTo = () => {};
dom.window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};

global.window = dom.window;
global.document = dom.window.document;
global.Node = dom.window.Node;
global.Event = dom.window.Event;
global.HTMLElement = dom.window.HTMLElement;
global.localStorage = dom.window.localStorage;

const { parseHash } = await import('../src/ui/router.js');
const { createAppStore } = await import('../src/core/store.js');
const { createApp } = await import('../src/ui/app.js');
const { THEME_KEY, PREF } = await import('../src/ui/theme.js');

const W = dom.window;
const click = (el) => el.dispatchEvent(new W.Event('click', { bubbles: true, cancelable: true }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 15));
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const text = (sel) => ($(sel)?.textContent ?? '').trim();
const buttonWith = (sel, label) => $$(sel).find((b) => b.textContent.includes(label));
const titles = () => $$('.settings-card-title').map((el) => el.textContent.trim());

W.LP_APP_VERSION = '9.9.9';
W.localStorage.clear();
const store = createAppStore();
const app = createApp({ rootEl: document.getElementById('app'), store });

/** رفتن به یک مسیر و صبر برای بازسازی ویو */
async function go(hash) {
  W.location.hash = hash;
  await settle();
}

/** بازکردن تازهٔ صفحهٔ تنظیمات (اگر همان مسیر باشیم hashchange رخ نمی‌دهد) */
async function openSettings() {
  await go('#/');
  await go('#/settings');
}

test('مسیریاب: #/settings یک مسیر مستقل است', () => {
  assert.deepEqual(parseHash('#/settings'), { name: 'settings' });
  assert.deepEqual(parseHash('#/settings/'), { name: 'settings' });
  assert.deepEqual(parseHash('#/nope'), { name: 'home' });
});

test('صفحهٔ تنظیمات همهٔ بخش‌ها را یک‌جا نشان می‌دهد', async () => {
  await openSettings();
  const list = titles();
  for (const expected of ['ظاهر و تم', 'پشتیبان‌گیری و بازگردانی', 'آفلاین و اینترنت ملی', 'به‌روزرسانی', 'نصب برنامه', 'دربارهٔ تست‌یار']) {
    assert.ok(list.some((title) => title.includes(expected)), `بخش «${expected}» موجود است — ${list.join(' | ')}`);
  }
  assert.match(text('.page-header h2'), /تنظیمات/);
  assert.match(text('.settings-version-chip'), /9\.9\.9/, 'نسخه در سربرگ تنظیمات');
  const updatesCard = $$('.settings-card').find((c) => c.textContent.includes('به‌روزرسانی'));
  assert.match(updatesCard.textContent, /9\.9\.9/, 'نسخه در بخش به‌روزرسانی');
});

test('کارت آفلاین از «پارکینگ» به تنظیمات منتقل و باز است', async () => {
  await openSettings();
  const section = document.getElementById('offline-settings');
  assert.ok(section, 'بخش آفلاین وجود دارد');
  assert.equal(section.closest('.settings-view') !== null, true, 'داخل صفحهٔ تنظیمات است');
  assert.equal(document.getElementById('settings-park').contains(section), false, 'از پارکینگ بیرون آمده');
  assert.equal(section.querySelector('details')?.open, true, 'بدون کلیک باز است');
  assert.match(text('.settings-widget'), /متن آفلاین/, 'محتوای اصلی دست‌نخورده است');
});

test('کارت به‌روزرسانی پوسته به بخش «به‌روزرسانی» می‌رود و با خروج برمی‌گردد', async () => {
  // پوسته (اندروید/دسکتاپ) کارتش را داخل بخش آفلاین می‌گذارد
  const card = document.createElement('div');
  card.id = 'shell-desktop-update-card';
  card.className = 'shell-card';
  card.textContent = 'کارت به‌روزرسانی دسکتاپ';
  document.getElementById('offline-settings').append(card);

  await openSettings();
  assert.equal(card.closest('.settings-updates') !== null, true, 'در بخش به‌روزرسانی است');

  await go('#/');
  const section = document.getElementById('offline-settings');
  assert.equal(document.getElementById('settings-park').contains(section), true, 'بخش آفلاین به پارکینگ برگشت');
  assert.equal(card.closest('#offline-settings') !== null, true, 'کارت به‌روزرسانی به جای اولش برگشت');
  assert.equal(card.closest('.settings-updates'), null);
});

test('تم از تنظیمات تغییر می‌کند و ماندگار می‌شود', async () => {
  await openSettings();
  const options = $$('.settings-card .segmented-btn');
  assert.ok(options.length >= 3, 'سه گزینهٔ خودکار/روشن/تیره');
  click(options.find((b) => b.dataset.value === PREF.DARK));
  await settle();
  assert.equal(document.documentElement.dataset.theme, 'dark');
  assert.equal(W.localStorage.getItem(THEME_KEY), PREF.DARK, 'انتخاب ذخیره شد');

  click($$('.settings-card .segmented-btn').find((b) => b.dataset.value === PREF.LIGHT));
  await settle();
  assert.equal(document.documentElement.dataset.theme, 'light');
  assert.equal(W.localStorage.getItem(THEME_KEY), PREF.LIGHT);
});

test('پشتیبان‌گیری در تنظیمات است (و از تاریخچه برداشته شده)', async () => {
  await openSettings();
  let calls = 0;
  const original = store.exportBackup;
  store.exportBackup = () => {
    calls += 1;
    return original.call(store);
  };
  const exportBtn = buttonWith('.settings-card .btn', 'پشتیبان‌گیری');
  assert.ok(exportBtn, 'دکمهٔ پشتیبان‌گیری در تنظیمات');
  assert.ok(buttonWith('.settings-card .btn', 'بازگردانی پشتیبان'), 'دکمهٔ بازگردانی در تنظیمات');
  click(exportBtn);
  await settle();
  assert.equal(calls, 1, 'کلیک، خروجی پشتیبان را صدا می‌زند');
  store.exportBackup = original;

  await go('#/history');
  assert.equal(buttonWith('.toolbar button', 'پشتیبان‌گیری'), undefined, 'در تاریخچه دیگر دکمهٔ پشتیبان نیست');
  assert.ok($('.toolbar a[href="#/settings"]'), 'راهنمای رفتن به تنظیمات در تاریخچه');
});

test('سربرگ خانه: فقط یک دکمهٔ تنظیمات (تم و نصب پراکنده نیستند)', async () => {
  await go('#/');
  const settingsLink = $('.app-header a[href="#/settings"]');
  assert.ok(settingsLink, 'دکمهٔ تنظیمات در سربرگ');
  assert.equal(settingsLink.getAttribute('aria-label'), 'تنظیمات');
  assert.equal($$('.app-header .btn-icon').length, 1, 'فقط همان یک دکمهٔ آیکونی');
  assert.equal(buttonWith('.app-header button', 'نصب'), undefined, 'دکمهٔ نصب از سربرگ برداشته شد');
  assert.equal(document.querySelector('.app-header [aria-label*="ظاهر"]'), null, 'کلید تم از سربرگ برداشته شد');
});

test('آبونده: خروج از تنظیمات ویجت‌ها را جا نمی‌گذارد', async () => {
  await openSettings();
  app.destroy();
  await settle();
  const section = document.getElementById('offline-settings');
  assert.equal(document.getElementById('settings-park').contains(section), true, 'در پارکینگ بازگردانده شد');
  assert.equal(document.querySelector('.settings-view'), null, 'ویو پاک شد');
  // دوباره بالا آوردن برنامه برای تست‌های بعدی لازم نیست؛ همین‌جا تمام است.
});
