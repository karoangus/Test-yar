// نگهبان نوار پیمایش «شبیه فایرفاکس».
//
// این تست دو کار می‌کند:
//  ۱) فایل CSS را با یک پارسر واقعی (jsdom → cssRules) می‌خواند تا مطمئن شود
//     قواعد ::-webkit-scrollbar واقعاً وجود دارند و مقدارهایشان همان است
//     (نه فقط رشتهٔ متنی در فایل).
//  ۲) بررسی می‌کند فایل جدا در index.html لینک شده و در فهرست precache
//     سرویس‌ورکر هست تا آفلاین هم اعمال شود.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const css = read('css/scrollbar.css');

const dom = new JSDOM(`<!doctype html><html dir="rtl"><head><style>${css}</style></head><body></body></html>`);
const sheet = dom.window.document.styleSheets[0];

/** همهٔ قواعد برگ (شامل داخل @media) به‌شکل شیء CSSStyleRule */
function rules(list = sheet.cssRules, out = []) {
  for (const rule of list) {
    if (rule.selectorText) out.push(rule);
    else if (rule.cssRules) rules(rule.cssRules, out);
  }
  return out;
}

/** اولین قاعده‌ای که یکی از انتخابگرهایش دقیقاً برابر selector است */
function bySelector(selector, list = rules()) {
  return list.find((rule) =>
    String(rule.selectorText)
      .split(',')
      .map((part) => part.trim())
      .includes(selector),
  );
}

test('قواعد واقعاً در CSSOM وجود دارند (پارسر، نه رشتهٔ خام)', () => {
  assert.ok(sheet.cssRules.length > 0, 'استایل‌شیت باید parse شود');
  assert.ok(bySelector('::-webkit-scrollbar'), 'قاعدهٔ ::-webkit-scrollbar پیدا شود');
  assert.ok(bySelector('::-webkit-scrollbar-track'), 'قاعدهٔ track پیدا شود');
  assert.ok(bySelector('::-webkit-scrollbar-thumb'), 'قاعدهٔ thumb پیدا شود');
  assert.ok(bySelector('::-webkit-scrollbar-thumb:hover'), 'حالت hover لازم است');
  assert.ok(bySelector('::-webkit-scrollbar-thumb:active'), 'حالت active لازم است');
  assert.ok(bySelector('::-webkit-scrollbar-corner'), 'گوشهٔ شفاف');
});

test('عرض ۱۰px، کانال شفاف، دستهٔ گرد', () => {
  const prop = (rule, name) => rule.style.getPropertyValue(name).trim();
  const bar = bySelector('::-webkit-scrollbar');
  assert.equal(prop(bar, 'width'), '10px', 'عرض نوار ۱۰px');
  assert.equal(prop(bar, 'height'), '10px', 'نوار افقی هم ۱۰px');

  const track = bySelector('::-webkit-scrollbar-track');
  assert.match(prop(track, 'background') || 'transparent', /transparent/, 'کانال شفاف باشد');

  const thumb = bySelector('::-webkit-scrollbar-thumb');
  assert.match(prop(thumb, 'border-radius'), /999px/, 'دستهٔ گرد');
  assert.match(prop(thumb, 'background-color'), /var\(--scrollbar-thumb\)/, 'رنگ از متغیر تم');
  assert.equal(prop(thumb, 'border'), '2px solid transparent', 'فاصلهٔ شفاف از لبه');
  assert.equal(prop(thumb, 'background-clip'), 'content-box');
  assert.equal(prop(thumb, 'min-height'), '40px');

  assert.match(prop(bySelector('::-webkit-scrollbar-thumb:hover'), 'background-color'), /--scrollbar-thumb-hover/);
  assert.match(prop(bySelector('::-webkit-scrollbar-thumb:active'), 'background-color'), /--scrollbar-thumb-active/);
});

test('تم روشن: هم انتخاب کاربر (data-theme) هم prefers-color-scheme', () => {
  // قاعدهٔ انتخاب کاربر در CSSOM
  const lightRule = rules().find((rule) => /data-theme/.test(rule.selectorText ?? ''));
  assert.ok(lightRule, 'قاعدهٔ html[data-theme=light] پیدا شود');
  assert.match(lightRule.style.getPropertyValue('--scrollbar-thumb'), /rgba\(100, 116, 139/);
  assert.match(lightRule.style.getPropertyValue('--scrollbar-thumb-active'), /rgba\(51, 65, 85/);

  // پوشش حالت سیستمی روشن
  assert.match(css, /@media \(prefers-color-scheme: light\)/);
  assert.match(css, /html:not\(\[data-theme='dark'\]\)/);

  // اعمال واقعی: با data-theme=light مقدار محاسبه‌شده باید عوض شود (cascade واقعی)
  const doc = dom.window.document;
  const html = doc.documentElement;
  const before = dom.window.getComputedStyle(html).getPropertyValue('--scrollbar-thumb').trim();
  html.dataset.theme = 'light';
  const after = dom.window.getComputedStyle(html).getPropertyValue('--scrollbar-thumb').trim();
  assert.match(after, /rgba\(100, 116, 139/, `مقدار تم روشن اعمال شود (before=${before})`);
  assert.notEqual(before, after, 'تم روشن نباید همان مقدار تم تیره باشد');
});

test('در فهرست آفلاین و index.html هست، و متغیرهای پیش‌فرض تعریف شده‌اند', () => {
  assert.equal(existsSync(path.join(ROOT, 'css/scrollbar.css')), true);
  assert.match(read('index.html'), /css\/scrollbar\.css\?v=/);
  assert.match(read('sw.js'), /`\.\/css\/scrollbar\.css\?v=\$\{LP_APP_VERSION\}`/, 'precache سرویس‌ورکر');
  assert.match(css, /--scrollbar-size:\s*10px/);
  assert.match(css, /--scrollbar-track:\s*transparent/);
  // فایرفاکس واقعی: دو ویژگی استاندارد هم لازم است
  assert.match(css, /scrollbar-width:\s*thin/);
  assert.match(css, /scrollbar-color:/);
});
