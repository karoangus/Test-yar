// تست «راست‌کلیک + درگ = اسکرول» و «هیچ کار دیگری با راست‌کلیک انجام نمی‌شود».
//
// پوشش (v4.7.0):
//  • اسکرول در همه‌جا: روی دکمه، روی متن، روی ناحیهٔ اسکرول‌شو، و وقتی ناحیهٔ
//    درونی به انتهایش رسیده باشد (ادامه روی صفحه) — همان شکایت «بعضی جاها
//    نمی‌شود اسکرول کرد».
//  • ضریب حساسیت (۲ برابر) و جمع‌شدن باقی‌ماندهٔ پیکسلی؛ همان شکایت «کند است».
//  • خاموش‌بودن همهٔ رفتارهای راست‌کلیک: منو، هندلرهای mousedown/pointerdown/
//    auxclick/click برنامه، و resistencia در برابر stopPropagation عناصر درونی.
//  • CSS: در طول درگ باید `scroll-behavior: auto` اجباری باشد (وگرنه smooth
//    هر حرکت را از نو انیمیت می‌کند و اسکرول کند/بی‌اثر می‌شود).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  `<!doctype html><html lang="fa" dir="rtl"><body>
     <button id="btn">دکمه</button>
     <div id="sheet" style="overflow-y:auto"><p id="inside">متن</p></div>
     <div id="plain"><span id="leaf">ساده</span></div>
     <input id="field" />
     <div id="overlay"><header id="overlay-head">سرصفحه</header><div id="overlay-body" style="overflow-y:auto"><p id="overlay-text">بدنه</p></div></div>
   </body></html>`,
  { url: 'https://example.test/', pretendToBeVisual: true },
);

global.window = dom.window;
global.document = dom.window.document;

const W = dom.window;
const D = W.document;

// اسکرول صفحه را قابل مشاهده می‌کنیم (jsdom چیدمان ندارد)
const pageScroll = [];
W.scrollBy = (dx, dy) => pageScroll.push({ dx, dy });

/** ناحیهٔ اسکرول‌شو با اندازه‌های ساختگی و scrollTop قابل نوشتن */
function makeScrollable(id, { scrollTop = 500, height = 500, scrollHeight = 3000 } = {}) {
  const element = D.getElementById(id);
  let top = scrollTop;
  Object.defineProperty(element, 'scrollHeight', { value: scrollHeight, configurable: true });
  Object.defineProperty(element, 'clientHeight', { value: height, configurable: true });
  Object.defineProperty(element, 'scrollWidth', { value: 500, configurable: true });
  Object.defineProperty(element, 'clientWidth', { value: 500, configurable: true });
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value) => { top = value; },
  });
  return { element, get top() { return top; }, set top(value) { top = value; } };
}

const sheet = makeScrollable('sheet');
const overlayBody = makeScrollable('overlay-body', { scrollTop: 300 });

const {
  createDragScroll,
  destroyDragScroll,
  findScrollTarget,
  scrollAbility,
  DRAG_CLASS,
  DRAG_SENSITIVITY,
} = await import('../js/drag-scroll.js');
// ماژول در مرورگر خودش یک‌بار نصب می‌شود؛ در تست آن نمونهٔ سراسری را برمی‌داریم
// تا هر تست فقط کنترلر خودش را بسنجد.
destroyDragScroll();

/** رویداد موشی با button/buttons دلخواه */
function mouse(type, target, { button = 2, buttons = 2, x = 0, y = 0, cancelable = true } = {}) {
  const event = new W.MouseEvent(type, { bubbles: true, cancelable, clientX: x, clientY: y, button, buttons });
  target.dispatchEvent(event);
  return event;
}

const isDragging = () => D.documentElement.classList.contains(DRAG_CLASS);

/** کنترلر با حساسیت ۱ برای سنجش دقیق هندسه */
function controller(t, options = {}) {
  const drag = createDragScroll({ win: W, doc: D, sensitivity: 1, ...options });
  t.after(() => drag.detach());
  return drag;
}

test('هر عنصر غیرقابل‌اسکرول نادیده گرفته می‌شود و ناحیهٔ اسکرول‌شو پیدا می‌شود', () => {
  assert.deepEqual(scrollAbility(D.getElementById('plain'), W), { canY: false, canX: false });
  assert.equal(findScrollTarget(D.getElementById('plain'), W), null, 'بدون ناحیهٔ اسکرول‌شو → صفحه');
  assert.equal(findScrollTarget(D.getElementById('leaf'), W), null);
  assert.equal(findScrollTarget(D.getElementById('inside'), W), sheet.element, 'نزدیک‌ترین ناحیهٔ اسکرول‌شو');
});

test('راست‌کلیک + درگ روی دکمه صفحه را اسکرول می‌کند (معکوس جهت طبیعی)', (t) => {
  controller(t);
  pageScroll.length = 0;

  mouse('mousedown', D.getElementById('btn'), { x: 100, y: 100 });
  mouse('mousemove', D.getElementById('btn'), { x: 102, y: 101 });
  assert.equal(pageScroll.length, 0, 'آستانهٔ ۴ پیکسل رعایت شود');
  assert.equal(isDragging(), false);

  mouse('mousemove', D.getElementById('btn'), { x: 100, y: 140 });
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -40 }, 'محتوای صفحه با درگ حرکت می‌کند');
  assert.equal(isDragging(), true, 'نشانگر «چنگ» فعال شود');

  mouse('mousemove', D.getElementById('btn'), { x: 100, y: 160 });
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -20 }, 'هر حرکت فقط delta خودش را اعمال می‌کند');

  mouse('mouseup', D.body, { y: 160 });
  assert.equal(isDragging(), false, 'کلاس درگ پس از رها کردن پاک شود');
  const count = pageScroll.length;
  mouse('mousemove', D.body, { x: 0, y: 0 });
  assert.equal(pageScroll.length, count, 'بعد از mouseup حرکتی اعمال نمی‌شود');
});

test('حساسیت پیش‌فرض ۲ برابر است و باقی‌ماندهٔ پیکسلی از دست نمی‌رود', (t) => {
  assert.equal(DRAG_SENSITIVITY, 2, 'پیش‌فرض تازه: دو برابر برای حس سبک‌بودن');

  const fast = createDragScroll({ win: W, doc: D }); // بدون sensitivity → پیش‌فرض
  t.after(() => fast.detach());
  pageScroll.length = 0;
  mouse('mousedown', D.getElementById('btn'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('btn'), { x: 0, y: 20 });
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -40 }, '۲۰px درگ = ۴۰px اسکرول');
  mouse('mouseup', D.body, { y: 20 });
  fast.detach(); // وگرنه کنترلر قبلی هم همان رویدادها را می‌گیرد

  // باقی‌مانده: حساسیت ۱٫۵، حرکت‌های ۱ پیکسلی؛ ۱۵ + ۱(٫۵) + ۲(٫۵+٫۵) = ۱۸
  const fractional = createDragScroll({ win: W, doc: D, sensitivity: 1.5 });
  t.after(() => fractional.detach());
  pageScroll.length = 0;
  mouse('mousedown', D.getElementById('btn'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('btn'), { x: 0, y: 10 }); // فعال‌شدن: ۱۵ پیکسل
  mouse('mousemove', D.getElementById('btn'), { x: 0, y: 11 }); // ۱٫۵ → ۱ (+۰٫۵ ذخیره)
  mouse('mousemove', D.getElementById('btn'), { x: 0, y: 12 }); // ۱٫۵+۰٫۵ → ۲
  const total = pageScroll.reduce((sum, step) => sum - step.dy, 0);
  assert.equal(total, 18, 'باقی‌ماندهٔ اعشاری بین حرکت‌ها منتقل می‌شود');
  mouse('mouseup', D.body, { y: 12 });
});

test('راست‌درگ روی ناحیهٔ اسکرول‌شو، همان ناحیه را اسکرول می‌کند', (t) => {
  controller(t);
  sheet.top = 500;
  pageScroll.length = 0;

  mouse('mousedown', D.getElementById('inside'), { x: 50, y: 50 });
  mouse('mousemove', D.getElementById('inside'), { x: 50, y: 90 }); // ۴۰px به پایین
  assert.equal(sheet.top, 460, 'scrollTop ناحیه کم می‌شود');
  assert.equal(pageScroll.length, 0, 'صفحه جابه‌جا نمی‌شود');
});

test('اگر ناحیهٔ درونی به انتها برسد، همان درگ روی صفحه ادامه پیدا می‌کند', (t) => {
  controller(t);
  sheet.top = 30; // فقط ۳۰ پیکسل بالای ناحیه مانده
  pageScroll.length = 0;

  mouse('mousedown', D.getElementById('inside'), { x: 50, y: 200 });
  mouse('mousemove', D.getElementById('inside'), { x: 50, y: 240 }); // ۴۰px پایین → بالا رفتن
  assert.equal(sheet.top, 0, 'ناحیه تا انتها رفت');
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -10 }, '۱۰ پیکسل باقی‌مانده روی صفحه اعمال شد');

  // ادامهٔ درگ: ناحیه جا ندارد، پس مستقیم صفحه اسکرول می‌شود
  mouse('mousemove', D.getElementById('inside'), { x: 50, y: 260 });
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -20 });
  mouse('mouseup', D.body, { y: 260 });
});

test('اگر مکان کلیک روی نیای اسکرول‌شو نباشد، ناحیهٔ اسکرول‌شوی زیر نشانگر استفاده می‌شود', (t) => {
  controller(t);
  // jsdom چیدمان ندارد؛ نتیجهٔ elementsFromPoint را شبیه‌سازی می‌کنیم:
  // کلیک روی «سرصفحه» است ولی بدنهٔ اسکرول‌شو زیر نشانگر قرار دارد.
  const original = D.elementsFromPoint;
  D.elementsFromPoint = () => [D.getElementById('overlay-head'), overlayBody.element];
  t.after(() => { if (original) D.elementsFromPoint = original; else delete D.elementsFromPoint; });

  overlayBody.top = 300;
  pageScroll.length = 0;
  mouse('mousedown', D.getElementById('overlay-head'), { x: 10, y: 10 });
  mouse('mousemove', D.getElementById('overlay-head'), { x: 10, y: 50 });
  assert.equal(overlayBody.top, 260, 'بدنهٔ اسکرول‌شو (همسایه) حرکت می‌کند');
  assert.equal(pageScroll.length, 0, 'صفحه دست‌نخورده می‌ماند');
  mouse('mouseup', D.body, { y: 50 });
});

test('stopPropagation عناصر درونی نمی‌تواند اسکرول را بدزدد', (t) => {
  controller(t);
  pageScroll.length = 0;
  const stop = (event) => event.stopPropagation();
  for (const type of ['mousedown', 'mousemove', 'mouseup']) D.body.addEventListener(type, stop, true);
  t.after(() => {
    for (const type of ['mousedown', 'mousemove', 'mouseup']) D.body.removeEventListener(type, stop, true);
  });

  mouse('mousedown', D.getElementById('btn'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('btn'), { x: 0, y: 30 });
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -30 }, 'شنوندهٔ window در capture زودتر اجرا می‌شود');
  mouse('mouseup', D.body, { y: 30 });
});

test('کلیک چپ هیچ اسکرولی نمی‌دهد و به هندلرهای برنامه هم دست نمی‌زند', (t) => {
  controller(t);
  pageScroll.length = 0;
  const seen = [];
  const btn = D.getElementById('btn');
  const onClick = (event) => seen.push(event.type);
  btn.addEventListener('click', onClick);
  t.after(() => btn.removeEventListener('click', onClick));

  mouse('mousedown', btn, { button: 0, buttons: 1, x: 10, y: 10 });
  mouse('mousemove', btn, { button: 0, buttons: 1, x: 10, y: 120 });
  assert.equal(pageScroll.length, 0, 'درگ با دکمهٔ چپ اسکرول نمی‌کند');
  assert.equal(isDragging(), false);
  mouse('mouseup', btn, { button: 0, buttons: 0, x: 10, y: 120 });
  mouse('click', btn, { button: 0, buttons: 0, x: 10, y: 120 });
  assert.deepEqual(seen, ['click'], 'کلیک چپ مثل قبل به برنامه می‌رسد');
});

test('راست‌کلیک: هیچ رویدادی به هندلرهای برنامه نمی‌رسد و منو باز نمی‌شود', (t) => {
  controller(t);
  const btn = D.getElementById('btn');
  const seen = [];
  const record = (event) => seen.push(event.type);
  for (const type of ['mousedown', 'mouseup', 'auxclick', 'click', 'contextmenu']) {
    btn.addEventListener(type, record);
  }
  t.after(() => {
    for (const type of ['mousedown', 'mouseup', 'auxclick', 'click', 'contextmenu']) {
      btn.removeEventListener(type, record);
    }
  });

  mouse('mousedown', btn, { x: 0, y: 0 });
  mouse('mouseup', btn, { button: 2, buttons: 0, x: 0, y: 0 });
  mouse('auxclick', btn, { button: 2, buttons: 0 });
  const menu = mouse('contextmenu', btn, { button: 2, buttons: 0 });
  mouse('click', btn, { button: 2, buttons: 0 });

  assert.deepEqual(seen, [], 'شنونده‌های برنامه هیچ‌کدام اجرا نشدند');
  assert.equal(menu.defaultPrevented, true, 'منوی راست‌کلیک مسدود شد');
});

test('منوی راست‌کلیک هیچ‌جا باز نمی‌شود (حتی روی فیلد متنی و بدنه)', (t) => {
  controller(t);
  for (const target of [D.body, D.getElementById('field'), D.getElementById('leaf'), D.documentElement]) {
    const event = mouse('contextmenu', target, { button: 2, buttons: 0 });
    assert.equal(event.defaultPrevented, true, `contextmenu روی ${target.id || target.tagName} مسدود شود`);
  }
});

test('رها شدن دکمهٔ راست بیرون از پنجره / از دست رفتن فوکوس، درگ را می‌بندد', (t) => {
  controller(t);
  pageScroll.length = 0;

  mouse('mousedown', D.getElementById('plain'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 30 });
  assert.equal(isDragging(), true);

  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 60, buttons: 0 });
  assert.equal(isDragging(), false, 'وضعیت پاک شود');

  const before = pageScroll.length;
  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 90, buttons: 0 });
  assert.equal(pageScroll.length, before, 'بعد از رها شدن حرکت نادیده گرفته شود');

  mouse('mousedown', D.getElementById('plain'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('plain'), { x: 0, y: 30 });
  assert.equal(isDragging(), true);
  W.dispatchEvent(new W.Event('blur'));
  assert.equal(isDragging(), false);
});

test('detach شنونده‌ها را کامل برمی‌دارد (بدون نشت)', (t) => {
  const drag = createDragScroll({ win: W, doc: D });
  drag.detach();
  pageScroll.length = 0;
  mouse('mousedown', D.getElementById('btn'), { x: 0, y: 0 });
  mouse('mousemove', D.getElementById('btn'), { x: 0, y: 80 });
  assert.equal(pageScroll.length, 0, 'پس از detach هیچ اسکرولی نیست');
  assert.equal(D.documentElement.classList.contains(DRAG_CLASS), false);

  const event = mouse('contextmenu', D.body, { button: 2, buttons: 0 });
  assert.equal(event.defaultPrevented, false, 'منو هم دیگر بسته نمی‌شود');
});

test('موتور Pointer: درگ با pointerdown/pointermove کار می‌کند حتی اگر mousedown نیاید', (t) => {
  // بازسازی ریشهٔ باگ: کروم با preventDefault روی pointerdown، رویداد سازگاری
  // mousedown را نمی‌فرستد. درگ نباید به mousedown وابسته باشد.
  class FakePointerEvent extends W.MouseEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  }
  W.PointerEvent = FakePointerEvent;
  t.after(() => { delete W.PointerEvent; });

  const drag = createDragScroll({ win: W, doc: D, sensitivity: 1 });
  t.after(() => drag.detach());
  pageScroll.length = 0;

  const btn = D.getElementById('btn');
  const down = new FakePointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 0 });
  btn.dispatchEvent(down);
  assert.equal(drag.state()?.source, 'pointer', 'درگ با pointerdown شروع می‌شود');
  assert.equal(down.defaultPrevented, true, 'راست‌کلیک برای برنامه مسدود می‌شود');

  btn.dispatchEvent(new FakePointerEvent('pointermove', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 30 }));
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -30 }, 'حرکت pointer اسکرول می‌کند');

  // ماوسِ سازگاری نباید دوباره همان حرکت را اعمال کند (اسکرول مضاعف)
  btn.dispatchEvent(new W.MouseEvent('mousemove', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 30 }));
  assert.equal(pageScroll.length, 1, 'بدون اسکرول تکراری');

  btn.dispatchEvent(new FakePointerEvent('pointerup', { bubbles: true, cancelable: true, button: 2, buttons: 0, clientX: 0, clientY: 30 }));
  assert.equal(drag.isActive(), false, 'pointerup درگ را می‌بندد');
});

test('موتور Pointer: pointercancel هم درگ را می‌بندد و نشت نمی‌گذارد', (t) => {
  class FakePointerEvent extends W.MouseEvent {}
  W.PointerEvent = FakePointerEvent;
  t.after(() => { delete W.PointerEvent; });

  const drag = createDragScroll({ win: W, doc: D });
  t.after(() => drag.detach());
  pageScroll.length = 0;
  const btn = D.getElementById('btn');
  btn.dispatchEvent(new FakePointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 0 }));
  btn.dispatchEvent(new FakePointerEvent('pointermove', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 40 }));
  btn.dispatchEvent(new FakePointerEvent('pointercancel', { bubbles: true, cancelable: false, button: 2, buttons: 0, clientX: 0, clientY: 40 }));
  assert.equal(drag.isActive(), false);
  const count = pageScroll.length;
  btn.dispatchEvent(new FakePointerEvent('pointermove', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 80 }));
  assert.equal(pageScroll.length, count, 'پس از pointercancel حرکتی اعمال نمی‌شود');
});

test('پشتیبان: اگر pointerdown نرسد ولی موتور Pointer داشته باشد، ماوس درگ را انجام می‌دهد', (t) => {
  class FakePointerEvent extends W.MouseEvent {}
  W.PointerEvent = FakePointerEvent;
  t.after(() => { delete W.PointerEvent; });

  const drag = createDragScroll({ win: W, doc: D, sensitivity: 1 });
  t.after(() => drag.detach());
  pageScroll.length = 0;

  const btn = D.getElementById('btn');
  // هیچ pointerdown‌ای نمی‌آید؛ فقط ماوس
  btn.dispatchEvent(new W.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 0 }));
  assert.equal(drag.state()?.source, 'mouse', 'پشتیبان فعال شد');
  btn.dispatchEvent(new W.MouseEvent('mousemove', { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: 0, clientY: 25 }));
  assert.deepEqual(pageScroll.at(-1), { dx: 0, dy: -25 }, 'اسکرول انجام می‌شود');
  btn.dispatchEvent(new W.MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 2, buttons: 0, clientX: 0, clientY: 25 }));
  assert.equal(drag.isActive(), false);
});

test('CSS: در طول درگ اسکرول لحظه‌ای است (خنثی‌کردن scroll-behavior: smooth)', () => {
  const css = readFileSync(new URL('../css/scrollbar.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('.drag-scrolling'));
  assert.ok(block.length > 0, 'قواعد درگ در css/scrollbar.css باشد');
  assert.match(block, /scroll-behavior:\s*auto\s*!important/, 'smooth باید در درگ خاموش شود');
  assert.match(block, /cursor:\s*grabbing/, 'نشانگر چنگ');
  assert.match(block, /user-select:\s*none/, 'انتخاب متن خاموش');
});
