// تست «راست‌کلیک + درگ = اسکرول» و «هیچ‌جا منوی راست‌کلیک».
//
// پوشش: اثر انگشت واقعی رویدادهای اصلی (mousedown/mousemove/mouseup/contextmenu)
// روی عناصر مختلف (دکمه و ناحیهٔ اسکرول‌شو)، آستانهٔ ۴ پیکسل، پایان درگ،
// رها شدن دکمه بیرون از پنجره، و پاک‌سازی کامل شنونده‌ها.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  `<!doctype html><html lang="fa" dir="rtl"><body>
     <button id="btn">دکمه</button>
     <div id="sheet" style="overflow-y:auto"><p id="inside">متن</p></div>
     <div id="plain"><span id="leaf">ساده</span></div>
     <input id="field" />
   </body></html>`,
  { url: 'https://example.test/', pretendToBeVisual: true },
);

global.window = dom.window;
global.document = dom.window.document;

const W = dom.window;
const D = W.document;

// اسکرول صفحه را قابل مشاهده می‌کنیم (jsdom layout ندارد)
const pageScroll = [];
W.scrollBy = (dx, dy) => pageScroll.push({ dx, dy });

// ناحیهٔ اسکرول‌شو با اندازه‌های ساختگی
const sheet = D.getElementById('sheet');
let sheetTop = 500;
Object.defineProperty(sheet, 'scrollHeight', { value: 3000, configurable: true });
Object.defineProperty(sheet, 'clientHeight', { value: 500, configurable: true });
Object.defineProperty(sheet, 'scrollWidth', { value: 500, configurable: true });
Object.defineProperty(sheet, 'clientWidth', { value: 500, configurable: true });
Object.defineProperty(sheet, 'scrollTop', {
  configurable: true,
  get: () => sheetTop,
  set: (value) => { sheetTop = value; },
});

const { createDragScroll, destroyDragScroll, findScrollTarget, scrollAbility, DRAG_CLASS } = await import('../js/drag-scroll.js');
// ماژول در مرورگر خودش یک‌بار نصب می‌شود؛ در تست آن نمونهٔ سراسری را برمی‌داریم
// تا هر تست فقط کنترلر خودش را بسنجد.
destroyDragScroll();

/** ساخت رویداد موشی با button/buttons دلخواه (jsdom هر دو را پشتیبانی می‌کند) */
function mouse(type, target, { button = 2, buttons = 2, x = 0, y = 0, cancelable = true } = {}) {
  const event = new W.MouseEvent(type, { bubbles: true, cancelable, clientX: x, clientY: y, button, buttons });
  target.dispatchEvent(event);
  return event;
}

const isDragging = () => D.documentElement.classList.contains(DRAG_CLASS);

test('هر عنصر غیرقابل‌اسکرول نادیده گرفته می‌شود و ناحیهٔ اسکرول‌شو پیدا می‌شود', () => {
  assert.deepEqual(scrollAbility(D.getElementById('plain'), W), { canY: false, canX: false });
  assert.equal(findScrollTarget(D.getElementById('plain'), W), null, 'بدون ناحیهٔ اسکرول‌شو → صفحه');
  assert.equal(findScrollTarget(D.getElementById('leaf'), W), null);
  assert.equal(findScrollTarget(D.getElementById('inside'), W), sheet, 'نزدیک‌ترین ناحیهٔ اسکرول‌شو');
});

test('راست‌کلیک + درگ روی دکمه صفحه را اسکرول می‌کند (معکوس جهت طبیعی)', (t) => {
  const drag = createDragScroll({ win: W, doc: D });
  t.after(() => drag.detach());
  pageScroll.length = 0;

  mouse('mousedown', D.getElementById('btn'), { x: 100, y: 100 });
  // حرکت کمتر از آستانه: نباید اسکرول شود
  mouse('mousemove', D.getElementById('btn'), { x: 102, y: 101 });
  assert.equal(pageScroll.length, 0, 'آستانهٔ ۴ پیکسل رعایت شود');
  assert.equal(isDragging(), false);

  // حرکت واقعی: کشیدن به پایین (y بزرگ‌تر) → صفحه به بالا (dy منفی) می‌رود
  mouse('mousemove', D.getElementById('btn'), { x: 100, y: 140 });
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -40 }, 'محتوای صفحه با درگ حرکت می‌کند');
  assert.equal(isDragging(), true, 'نشانگر «چنگ» فعال شود');
  assert.equal(drag.isActive(), true);

  // ادامهٔ درگ: فقط همان delta اعمال می‌شود (بدون پرش)
  mouse('mousemove', D.getElementById('btn'), { x: 100, y: 160 });
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -20 });

  mouse('mouseup', D.body, { y: 160 });
  assert.equal(isDragging(), false, 'کلاس درگ پس از رها کردن پاک شود');
  const count = pageScroll.length;
  mouse('mousemove', D.body, { x: 0, y: 0 });
  assert.equal(pageScroll.length, count, 'بعد از mouseup حرکتی اعمال نمی‌شود');
  drag.detach();
});

test('راست‌درگ روی ناحیهٔ اسکرول‌شو، همان ناحیه را اسکرول می‌کند', (t) => {
  const drag = createDragScroll({ win: W, doc: D });
  t.after(() => drag.detach());
  sheetTop = 500;
  pageScroll.length = 0;

  mouse('mousedown', D.getElementById('inside'), { x: 50, y: 50 });
  mouse('mousemove', D.getElementById('inside'), { x: 50, y: 90 }); // ۴۰px به پایین
  assert.equal(sheetTop, 460, 'scrollTop ناحیه کم می‌شود');
  assert.equal(pageScroll.length, 0, 'صفحه جابه‌جا نمی‌شود');

  // درگ افقی هم پشتیبانی می‌شود وقتی ناحیه افقی اسکرول‌شو باشد
  drag.detach();
});

test('کلیک چپ هیچ اسکرولی نمی‌دهد و انتخاب متن را نمی‌شکند', (t) => {
  const drag = createDragScroll({ win: W, doc: D });
  t.after(() => drag.detach());
  pageScroll.length = 0;
  mouse('mousedown', D.getElementById('btn'), { button: 0, buttons: 1, x: 10, y: 10 });
  mouse('mousemove', D.getElementById('btn'), { button: 0, buttons: 1, x: 10, y: 120 });
  assert.equal(pageScroll.length, 0);
  assert.equal(isDragging(), false);
  mouse('mouseup', D.getElementById('btn'), { button: 0, buttons: 0, x: 10, y: 120 });
  drag.detach();
});

test('منوی راست‌کلیک هیچ‌جا باز نمی‌شود (حتی روی دکمه و فیلد متنی بدون درگ)', (t) => {
  const drag = createDragScroll({ win: W, doc: D });
  t.after(() => drag.detach());
  for (const target of [D.body, D.getElementById('btn'), D.getElementById('field'), D.getElementById('leaf')]) {
    const event = mouse('contextmenu', target, { button: 2, buttons: 0 });
    assert.equal(event.defaultPrevented, true, `contextmenu روی ${target.id || target.tagName} مسدود شود`);
  }
  drag.detach();
});

test('رها شدن دکمهٔ راست بیرون از پنجره / از دست رفتن فوکوس، درگ را می‌بندد', (t) => {
  const drag = createDragScroll({ win: W, doc: D });
  t.after(() => drag.detach());
  pageScroll.length = 0;

  mouse('mousedown', D.getElementById('plain'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 30 });
  assert.equal(isDragging(), true);

  // سیستم می‌گوید دکمهٔ راست دیگر فشرده نیست
  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 60, buttons: 0 });
  assert.equal(isDragging(), false, 'وضعیت پاک شود');

  const before = pageScroll.length;
  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 90, buttons: 0 });
  assert.equal(pageScroll.length, before, 'بعد از رها شدن حرکت نادیده گرفته شود');

  // بلور پنجره هم درگ را می‌بندد
  mouse('mousedown', D.getElementById('plain'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 30 });
  assert.equal(isDragging(), true);
  W.dispatchEvent(new W.Event('blur'));
  assert.equal(isDragging(), false);
  drag.detach();
});

test('detach شنونده‌ها را کامل برمی‌دارد (بدون نشت)', () => {
  const drag = createDragScroll({ win: W, doc: D });
  drag.detach();
  pageScroll.length = 0;
  mouse('mousedown', D.getElementById('btn'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('btn'), { x: 0, y: 80 });
  assert.equal(pageScroll.length, 0, 'پس از detach هیچ اسکرولی نیست');
  assert.equal(D.documentElement.classList.contains(DRAG_CLASS), false);

  // منوی راست‌کلیک هم دیگر توسط این نمونه بسته نمی‌شود
  const event = mouse('contextmenu', D.body, { button: 2, buttons: 0 });
  assert.equal(event.defaultPrevented, false);
});
