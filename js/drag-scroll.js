// ── اسکرول با «راست‌کلیک + درگ» — همه‌جا، حتی روی دکمه‌ها ─────────────────────
// درخواست کاربر: نگه‌داشتن راست‌کلیک و کشیدن = اسکرول؛ و منوی راست‌کلیک
// هیچ‌جا باز نشود (کپی/چسباندن با Ctrl+C/Ctrl+V).
//
// نکته‌های پیاده‌سازی (هرکدام از یک تلهٔ واقعی):
//  • شنونده‌ها در فاز capture و روی خودِ document هستند تا کلیک روی دکمه/لینک
//    هم اسکرول شود و هیچ handler برنامه جلوی ما را نگیرد.
//  • آستانهٔ ۴ پیکسل: راست‌کلیکِ ساده اسکرول نمی‌کند؛ فقط درگ واقعی.
//  • اگر نشانگر روی یک ناحیهٔ اسکرول‌شو (مثل پاسخ‌برگ) باشد، همان ناحیه
//    اسکرول می‌شود؛ وگرنه صفحه.
//  • هر move فقط همان delta را اعمال می‌کند؛ اسکرول دوباره/پرشی رخ نمی‌دهد.
//  • در پایان درگ (mouseup/blur/رها شدن دکمه) وضعیت کامل پاک می‌شود؛ بدون
//    نشت شنونده و بدون کلاس چسبیده روی html.
//  • این ماژول تابع خالص‌سازی ندارد که با Electron قفل شود؛ در مرورگر، PWA،
//    اندروید و دسکتاپ یکسان کار می‌کند.

export const DRAG_THRESHOLD_PX = 4;
export const DRAG_CLASS = 'drag-scrolling';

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

/**
 * نزدیک‌ترین ناحیهٔ اسکرول‌شو از عنصر شروع به سمت بالا.
 * خروجی null یعنی «خودِ صفحه اسکرول شود».
 */
export function findScrollTarget(start, win) {
  let node = start;
  while (node && node.nodeType === 1) {
    const ability = scrollAbility(node, win);
    if (ability.canY || ability.canX) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * ساخت کنترلر. برای تست می‌توان win/doc/scrollBy تزریق کرد.
 * @returns {{detach: () => void, isActive: () => boolean, state: () => object|null}}
 */
export function createDragScroll(options = {}) {
  const win = options.win ?? (typeof window !== 'undefined' ? window : null);
  if (!win) return { detach() {}, isActive: () => false, state: () => null };
  const doc = options.doc ?? win.document;
  const threshold = Number.isFinite(options.threshold) ? options.threshold : DRAG_THRESHOLD_PX;
  const root = doc.documentElement;

  let drag = null; // { startX, startY, lastX, lastY, active, target }

  const add = (type, handler, target = doc) => {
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
    setActive(false);
  }

  /** اسکرول ناحیهٔ انتخاب‌شده با همان delta؛ خروجی true اگر واقعاً اسکرول شد */
  function scrollBy(dx, dy) {
    const target = drag?.target ?? null;
    // نشانهٔ منفی صفر ندهیم (−0) تا خروجی/گزارش‌ها گیج‌کننده نشود.
    const stepX = dx === 0 ? 0 : -dx;
    const stepY = dy === 0 ? 0 : -dy;
    if (!target) {
      // صفحه (یا ریشهٔ سند)
      if (typeof win.scrollBy === 'function') {
        win.scrollBy(stepX, stepY);
        return true;
      }
      return false;
    }
    const ability = scrollAbility(target, win);
    const before = { top: target.scrollTop, left: target.scrollLeft };
    if (ability.canY) target.scrollTop = before.top + stepY;
    if (ability.canX) target.scrollLeft = before.left + stepX;
    return target.scrollTop !== before.top || target.scrollLeft !== before.left;
  }

  function onMouseDown(event) {
    if (event.button !== 2) return; // فقط راست‌کلیک
    // شروع انتخاب متن/درگ بومی را می‌بندیم تا درگ اسکرول تمیز بماند.
    if (event.cancelable) event.preventDefault();
    drag = {
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      active: false,
      target: null,
      origin: event.target,
    };
  }

  function onMouseMove(event) {
    if (!drag) return;
    // اگر دکمهٔ راست در همین لحظه فشرده نیست (رها شده بیرون از پنجره) تمام کن.
    if (typeof event.buttons === 'number' && (event.buttons & 2) === 0) {
      finish();
      return;
    }
    const dx = event.clientX - drag.lastX;
    const dy = event.clientY - drag.lastY;
    if (!drag.active) {
      const totalX = event.clientX - drag.startX;
      const totalY = event.clientY - drag.startY;
      if (Math.hypot(totalX, totalY) < threshold) return; // هنوز اسکرول نیست
      drag.active = true;
      drag.target = findScrollTarget(drag.origin, win) ?? null;
      setActive(true);
    }
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (dx === 0 && dy === 0) return;
    if (scrollBy(dx, dy)) {
      event.preventDefault?.();
    }
  }

  function onMouseUp(event) {
    if (!drag) return;
    if (event && typeof event.button === 'number' && event.button !== 2) return;
    finish();
  }

  function onContextMenu(event) {
    // منوی راست‌کلیک هیچ‌جا باز نمی‌شود (به‌درخواست کاربر).
    event.preventDefault();
    event.stopPropagation();
  }

  function onSelectStart(event) {
    if (drag) event.preventDefault();
  }

  function onDragStart(event) {
    // درگ بومی عناصر (مثل لینک/تصویر) با دکمهٔ راست نباید وسط کار بیاید.
    if (drag) event.preventDefault();
  }

  const removers = [
    add('mousedown', onMouseDown),
    add('mousemove', onMouseMove),
    add('mouseup', onMouseUp),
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
