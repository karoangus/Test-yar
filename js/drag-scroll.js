// ── اسکرول با «راست‌کلیک + درگ» — همه‌جا، حتی روی دکمه‌ها ─────────────────────
// درخواست کاربر: نگه‌داشتن راست‌کلیک و کشیدن = اسکرول؛ همهٔ کارهای دیگرِ
// راست‌کلیک (منوی مرورگر، هندلرهای برنامه، انتخاب متن، درگ بومی) خاموش باشد.
//
// درس‌های نسخهٔ قبل (v4.5.0) که این‌جا رفع شده‌اند:
//  • «بعضی جاها اسکرول نمی‌شد»: هدفِ اسکرول فقط یک‌بار و از نزدیک‌ترین «نیای»
//    عنصر انتخاب می‌شد. اگر آن ناحیه به انتهای خود رسیده بود یا مکانِ کلیک در
//    یک مودال/کارتِ ثابت روی یک ناحیهٔ اسکرول‌شوی *همسایه* بود، هیچ‌چیز حرکت
//    نمی‌کرد. اکنون هدف در هر حرکت با درنظرگرفتن «جهت» و «ظرفیت باقی‌مانده»
//    دوباره انتخاب می‌شود، و اگر ناحیهٔ درونی به انتها برسد درگ روی صفحه ادامه
//    می‌یابد. اگر هیچ نیای اسکرول‌شویی نبود، عناصر زیر نشانگر بررسی می‌شوند.
//  • «کند و سنگین»: CSS برنامه `html { scroll-behavior: smooth }` دارد؛ هر
//    scrollBy تدریجی اجرا و با حرکت بعدی از نو شروع می‌شد. حالا در طول درگ
//    `scroll-behavior: auto` اجباری است (css/scrollbar.css) و حرکت با ضریب
//    حساسیت ۲ برابر اعمال می‌شود.
//  • شنونده‌ها روی `window` و در فاز capture هستند؛ هیچ stopPropagation در
//    عناصر درونی نمی‌تواند اسکرول را بدزدد.
//  • در راست‌کلیک هیچ رویدادی به هندلرهای برنامه نمی‌رسد (mousedown/pointerdown/
//    mouseup/auxclick/contextmenu/click همه متوقف می‌شوند) تا فقط اسکرول بماند.

export const DRAG_THRESHOLD_PX = 4;
export const DRAG_CLASS = 'drag-scrolling';
/** ضریب حساسیت؛ ۱ = حرکت یک‌به‌یک با ماوس، ۲ = دو برابر (پیش‌فرض) */
export const DRAG_SENSITIVITY = 2;

/** آیا این عنصر واقعاً در جهتی قابل اسکرول است؟ (بر اساس overflow محاسبه‌شده) */
export function scrollAbility(element, win) {
  if (!element || element.nodeType !== 1) return { canY: false, canX: false };
  let style;
  try {
    style = win.getComputedStyle(element);
  } catch {
    return { canY: false, canX: false };
  }
  const scrollable = (value) => value === 'auto' || value === 'scroll' || value === 'overlay';
  const canY = scrollable(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
  const canX = scrollable(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
  return { canY, canX };
}

/** ظرفیت باقی‌مانده در هر جهت (۰ = همان جهت جا ندارد) */
function room(element) {
  return {
    up: Math.max(0, element.scrollTop),
    down: Math.max(0, element.scrollHeight - element.clientHeight - element.scrollTop),
    left: Math.max(0, element.scrollLeft),
    right: Math.max(0, element.scrollWidth - element.clientWidth - element.scrollLeft),
  };
}

/** آیا این عنصر در جهت خواسته‌شده (با علامت step) هنوز جا دارد؟ */
function canMove(element, stepX, stepY, view) {
  const ability = scrollAbility(element, view ?? windowOf(element));
  if (!ability.canX && !ability.canY) return false;
  const space = room(element);
  if (stepY < 0 && ability.canY && space.up > 0) return true;
  if (stepY > 0 && ability.canY && space.down > 0) return true;
  if (stepX < 0 && ability.canX && space.left > 0) return true;
  if (stepX > 0 && ability.canX && space.right > 0) return true;
  return false;
}

/** پنجرهٔ صاحب عنصر (برای getComputedStyle در تست‌ها هم امن است) */
function windowOf(element) {
  return element?.ownerDocument?.defaultView ?? globalThis.window;
}

/** آیا همان صفحه/ویوپورت در این جهت جا دارد؟ */
function pageCanMove(win, doc, stepX, stepY) {
  const scroller = doc?.scrollingElement ?? doc?.documentElement ?? null;
  if (!scroller) return true;
  // بدون چیدمان (jsdom یا موتورهای عجیب) هیچ اندازه‌ای معتبر نیست؛ در این حالت
  // مانع اسکرول نشو (وگرنه «بعضی جاها اسکرول نمی‌شود»).
  if ((scroller.scrollHeight ?? 0) === 0 && (scroller.clientHeight ?? 0) === 0) return true;
  const space = room(scroller);
  if (stepY < 0 && space.up > 0) return true;
  if (stepY > 0 && space.down > 0) return true;
  if (stepX < 0 && space.left > 0) return true;
  if (stepX > 0 && space.right > 0) return true;
  // در jsdom اندازهٔ چیدمان وجود ندارد؛ اگر هیچ ظرفیتی معلوم نیست، صفحه را
  // به‌عنوان مقصد پیش‌فرض می‌پذیریم تا رفتار مثل قبل قابل تست بماند.
  return space.up === 0 && space.down === 0 && space.left === 0 && space.right === 0;
}

/**
 * نزدیک‌ترین ناحیهٔ اسکرول‌شو از عنصر شروع به سمت بالا (بدون توجه به جهت).
 * خروجی null یعنی «خودِ صفحه اسکرول شود».
 */
export function findScrollTarget(start, win) {
  const view = win ?? (start?.ownerDocument?.defaultView ?? null);
  let node = start;
  while (node && node.nodeType === 1) {
    if (node === view?.document?.body || node === view?.document?.documentElement) break;
    const ability = scrollAbility(node, view);
    if (ability.canY || ability.canX) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * ساخت کنترلر. برای تست می‌توان win/doc/sensitivity تزریق کرد.
 * @returns {{detach: () => void, isActive: () => boolean, state: () => object|null}}
 */
export function createDragScroll(options = {}) {
  const win = options.win ?? (typeof window !== 'undefined' ? window : null);
  if (!win) return { detach() {}, isActive: () => false, state: () => null };
  const doc = options.doc ?? win.document;
  const threshold = Number.isFinite(options.threshold) ? options.threshold : DRAG_THRESHOLD_PX;
  const sensitivity = Number.isFinite(options.sensitivity) && options.sensitivity > 0
    ? options.sensitivity
    : DRAG_SENSITIVITY;
  const root = doc.documentElement;
  const view = doc.defaultView ?? win;
  // ریشهٔ باگ v4.6.1: با preventDefault روی `pointerdown` کروم رویداد
  // سازگاریِ `mousedown` را اصلاً نمی‌فرستد، پس درگ با ماوس هرگز شروع نمی‌شد
  // («کلا کار نمی‌کند»). اکنون خودِ رویدادهای pointer منبع اصلی درگ‌اند و
  // ماوس فقط پشتیبان و مسدودکننده است.
  const hasPointer = options.pointerEvents ?? (typeof win.PointerEvent === 'function');

  let drag = null; // { origin, startX, startY, lastX, lastY, active, target, carrying }
  const carry = { x: 0, y: 0 };

  // capture روی window: پیش از هر شنوندهٔ document/عنصر اجرا می‌شود.
  const add = (type, handler, target = win) => {
    target.addEventListener(type, handler, true);
    return () => target.removeEventListener(type, handler, true);
  };

  function setActive(active) {
    if (active) root.classList.add(DRAG_CLASS);
    else root.classList.remove(DRAG_CLASS);
  }

  function finish() {
    if (!drag) return;
    drag = null;
    carry.x = 0;
    carry.y = 0;
    setActive(false);
  }

  /** عناصر نامزدِ اسکرول: نیاکان مکان شروع، سپس هرچه زیر نشانگر است. */
  function candidates(origin, x, y) {
    const list = [];
    const seen = new Set();
    const push = (element) => {
      if (!element || seen.has(element)) return;
      seen.add(element);
      list.push(element);
    };
    for (let node = origin; node && node.nodeType === 1; node = node.parentElement) push(node);
    let fromPoint = [];
    try {
      fromPoint = typeof doc.elementsFromPoint === 'function' ? doc.elementsFromPoint(x, y) : [];
    } catch {
      fromPoint = [];
    }
    for (const element of fromPoint) {
      push(element);
      for (let node = element.parentElement; node && node.nodeType === 1; node = node.parentElement) push(node);
    }
    return list;
  }

  /** انتخاب هدف برای این delta؛ خروجی null = خودِ صفحه */
  function resolveTarget(stepX, stepY) {
    for (const element of candidates(drag.origin, drag.lastX, drag.lastY)) {
      if (element === root) continue;
      if (element === doc.body) {
        // body فقط وقتی هدف است که خودش بار اسکرول را بردارد.
        const ability = scrollAbility(element, view);
        if (!ability.canY && !ability.canX) continue;
      }
      if (canMove(element, stepX, stepY, view)) return element;
    }
    return pageCanMove(win, doc, stepX, stepY) ? null : false;
  }

  /** اسکرول واقعی؛ true اگر حرکتی رخ داد */
  function applyScroll(stepX, stepY) {
    // −0 را به 0 تبدیل کن تا مقادیر گزارش‌شده (و تست‌ها) گیج‌کننده نباشند.
    stepX = stepX === 0 ? 0 : stepX;
    stepY = stepY === 0 ? 0 : stepY;
    let target = drag.target;
    let remainingX = stepX;
    let remainingY = stepY;
    if (target === undefined || (target && !canMove(target, stepX, stepY, view))) {
      target = resolveTarget(stepX, stepY);
      if (target === false) return false;
      drag.target = target;
    }
    if (target) {
      const ability = scrollAbility(target, view);
      const space = room(target);
      // محدودهٔ مجاز هر محور را خودمان clamp می‌کنیم؛ وگرنه در jsdom/موتورهای
      // عجیب مقدار منفی ذخیره می‌شود و «۱۰ پیکسل اضافه» گم می‌شود.
      let nextTop = target.scrollTop;
      let nextLeft = target.scrollLeft;
      if (ability.canY) {
        nextTop = Math.min(Math.max(0, target.scrollTop + stepY), target.scrollTop + space.down);
      }
      if (ability.canX) {
        nextLeft = Math.min(Math.max(0, target.scrollLeft + stepX), target.scrollLeft + space.right);
      }
      const appliedY = nextTop - target.scrollTop;
      const appliedX = nextLeft - target.scrollLeft;
      if (ability.canY) target.scrollTop = nextTop;
      if (ability.canX) target.scrollLeft = nextLeft;
      remainingX = stepX - appliedX;
      remainingY = stepY - appliedY;
      if (remainingX === 0 && remainingY === 0) return true;
      // ناحیهٔ درونی به انتهایش رسید → بقیهٔ حرکت روی صفحه اعمال می‌شود.
      drag.target = null;
    }
    if (!pageCanMove(win, doc, remainingX, remainingY)) return remainingX !== stepX || remainingY !== stepY;
    const before = win.scrollY ?? root.scrollTop ?? 0;
    try {
      win.scrollBy(remainingX, remainingY);
    } catch {
      return false;
    }
    let after = win.scrollY ?? root.scrollTop ?? 0;
    if (after === before) {
      // موتورهایی که اسکرول پنجره را نمی‌پذیرند (یا overflow روی html قفل است).
      const scroller = doc.scrollingElement ?? root;
      if (scroller) {
        // clamp تا مقدار منفی در موتورهای بدون چیدمان ذخیره نشود (سرریز منفی
        // باعث می‌شد حرکت بعدی «جا ندارد» تصور شود و درگ قفل شود).
        scroller.scrollTop = Math.max(0, (scroller.scrollTop || 0) + remainingY);
        scroller.scrollLeft = Math.max(0, (scroller.scrollLeft || 0) + remainingX);
        after = win.scrollY ?? root.scrollTop ?? scroller.scrollTop ?? 0;
      }
    }
    return after !== before || remainingX !== 0 || remainingY !== 0;
  }

  function blockEvent(event) {
    if (event.cancelable) event.preventDefault();
    // هیچ هندلری در برنامه نباید راست‌کلیک را ببیند: فقط اسکرول.
    event.stopPropagation();
  }

  const isRightButton = (event) => event.button === 2 || (event.button === undefined && (event.buttons & 2) === 2);

  /** شروع درگ (منبع: pointer یا mouse) */
  function beginDrag(event, source) {
    if (event.button !== 2) return false; // فقط راست‌کلیک
    blockEvent(event);
    carry.x = 0;
    carry.y = 0;
    drag = {
      source,
      origin: event.target,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      active: false,
      target: undefined, // هنوز انتخاب نشده
    };
    return true;
  }

  /** حرکت درگ (مشترک بین pointer و mouse) */
  function moveDrag(event) {
    if (!drag) return;
    // اگر دکمهٔ راست در همین لحظه فشرده نیست (رها شده بیرون از پنجره) تمام کن.
    if (typeof event.buttons === 'number' && (event.buttons & 2) === 0) {
      finish();
      return;
    }
    if (!drag.active) {
      const totalX = event.clientX - drag.startX;
      const totalY = event.clientY - drag.startY;
      // زیر آستانه: هنوز اسکرول نیست و مبدأ حرکت هم جابه‌جا نمی‌شود تا
      // همان مسافت اولیه از دست نرود.
      if (Math.hypot(totalX, totalY) < threshold) return;
      drag.active = true;
      setActive(true);
    }
    const rawX = (event.clientX - drag.lastX) * sensitivity + carry.x;
    const rawY = (event.clientY - drag.lastY) * sensitivity + carry.y;
    const stepX = Math.trunc(rawX);
    const stepY = Math.trunc(rawY);
    carry.x = rawX - stepX;
    carry.y = rawY - stepY;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (stepX === 0 && stepY === 0) return;
    // جهت درگ معکوس است: کشیدن به پایین محتوا را پایین می‌برد (مثل دست‌ابزار).
    if (applyScroll(-stepX, -stepY)) {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    }
  }

  /** پایان درگ (مشترک) */
  function endDrag(event) {
    if (!drag) return;
    const isCancel = event?.type === 'pointercancel';
    if (!isCancel && event && typeof event.button === 'number' && event.button !== 2) return;
    blockEvent(event);
    finish();
  }

  // ── رویدادهای Pointer (مسیر اصلی در مرورگرها/الکترون) ──────────────────────
  function onPointerDown(event) {
    if (!hasPointer) return;
    beginDrag(event, 'pointer');
  }
  function onPointerMove(event) {
    if (drag?.source !== 'pointer') return;
    moveDrag(event);
  }
  function onPointerUp(event) {
    if (drag?.source !== 'pointer') return;
    endDrag(event);
  }

  // ── رویدادهای Mouse (پشتیبان؛ و مسدودکردن راست‌کلیک برای هندلرهای برنامه) ─
  function onMouseDown(event) {
    if (event.button !== 2) return; // فقط راست‌کلیک
    blockEvent(event);
    // اگر موتور pointer دارد ولی pointerdown نرسیده باشد (یا مرورگری آن را
    // نادیده بگیرد) با رویداد ماوس ادامه می‌دهیم: پشتیبان، بدون اسکرول تکراری
    // چون فقط یک درگ فعال هم‌زمان وجود دارد.
    if (hasPointer && drag) return;
    beginDrag(event, 'mouse');
  }
  function onMouseMove(event) {
    if (drag?.source !== 'mouse') return;
    moveDrag(event);
  }
  function onMouseUp(event) {
    if (drag?.source !== 'mouse') return;
    endDrag(event);
  }

  function onContextMenu(event) {
    // منوی راست‌کلیک هیچ‌جا باز نمی‌شود (به‌درخواست کاربر).
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
  }

  function onAuxClick(event) {
    if (!isRightButton(event)) return;
    blockEvent(event);
  }

  function onClick(event) {
    // کلیک راست (اگر مرورگری بسازد) هم نباید به برنامه برسد.
    if (event.button === 2) blockEvent(event);
  }

  function onSelectStart(event) {
    if (drag) event.preventDefault();
  }

  function onDragStart(event) {
    // درگ بومی عناصر (مثل لینک/تصویر) با دکمهٔ راست نباید وسط کار بیاید.
    if (drag) event.preventDefault();
  }

  const removers = [
    add('pointerdown', onPointerDown),
    add('pointermove', onPointerMove),
    add('pointerup', onPointerUp),
    add('pointercancel', onPointerUp),
    add('mousedown', onMouseDown),
    add('mousemove', onMouseMove),
    add('mouseup', onMouseUp),
    add('auxclick', onAuxClick),
    add('click', onClick),
    add('contextmenu', onContextMenu),
    add('selectstart', onSelectStart),
    add('dragstart', onDragStart),
    add('mouseleave', () => finish(), root),
  ];
  const onBlur = () => finish();
  win.addEventListener('blur', onBlur);

  return {
    detach() {
      for (const remove of removers) remove();
      win.removeEventListener('blur', onBlur);
      finish();
    },
    isActive: () => drag?.active === true,
    state: () => (drag ? { ...drag } : null),
    setActive,
  };
}

let controller = null;

/** نصب یک‌باره (init تکراری شنوندهٔ اضافه نمی‌سازد) */
export function initDragScroll(options = {}) {
  if (controller) return controller;
  controller = createDragScroll(options);
  return controller;
}

export function destroyDragScroll() {
  controller?.detach();
  controller = null;
}

// در مرورگر/PWA/اندروید/دسکتاپ یکسان و بی‌خطر؛ در Node (تست) اجرا نمی‌شود.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  initDragScroll();
}
