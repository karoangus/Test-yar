// ── پوستهٔ اندروید (Capacitor): یادآور سیستمی پایان آزمون ────────────────────
// قرارداد سخت: در مرورگر/PWA کاملاً بی‌اثر است (همان خط اول برمی‌گردیم) و
// کش/رفتار وب دست‌نخورده می‌ماند. فقط داخل WebView اندروید فعال می‌شود و
// اعلان‌ها را با LocalNotifications در سطح سیستم زمان‌بندی می‌کند تا وقتی اپ
// بسته است هم به‌وقت زده شوند.
//
// معادل این اپ از «رویداد»: پایان زمان‌دار هر آزمون (شروع + مدت + توقف‌ها)
// که با همان منطق خالص تایمر برنامه حساب می‌شود.
//
// قواعد (هرکدام از یک باگ واقعی):
//  • پنجرهٔ رحمت ۱۵ دقیقه‌ای: اگر پایان آزمون گذشت و اپ تازه باز/جلوی صفحه آمد،
//    اعلان دیررس («… دقیقه پیش تمام شد») می‌زند؛ هرگز برای همیشه گم نمی‌شود.
//  • dedup هر رخداد (آزمون+لحظهٔ پایان): هر رخداد حداکثر یک‌بار، حتی با re-schedule.
//  • زمان‌بندی سیستمی (schedule سمت اندروید) + محاسبهٔ دوباره و cancel/schedule
//    با همان requestID هنگام برگشت به foreground.
//  • اجازه فقط از کلیک کاربر روی «فعال‌سازی اعلان» خواسته می‌شود.

import { createStorageAdapter, loadExams } from '../src/core/storage.js';
import { scheduledEndOfExam, isPaused, isTimed } from '../src/core/timer.js';
import { STATUS } from '../src/core/model.js';

export const GRACE_MS = 15 * 60_000;
export const NOTIFIED_KEY = 'testyar.shell.notified.v1';
export const CHANNEL_ID = 'testyar-exam-end';
export const SMALL_ICON = 'ic_stat_testyar';
export const LARGE_ICON = 'ic_launcher';

/** تشخیص پوستهٔ اندروید: فقط وقتی پل Capacitor روی صفحه است. در وب false. */
export function isNativeAndroid(win = typeof window !== 'undefined' ? window : null) {
  try {
    const cap = win?.Capacitor;
    if (!cap) return false;
    if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) return false;
    if (typeof cap.getPlatform === 'function') return cap.getPlatform() === 'android';
    return false;
  } catch {
    return false;
  }
}

/** شناسهٔ ثابت سیستمی برای هر رخداد (آزمون + لحظهٔ پایان)؛ با refresh عوض نمی‌شود. */
export function notificationIdFor(examId, endsAt) {
  const text = `${examId}|${endsAt}`;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash | 0) % 2_000_000_000) + 1;
}

export function occurrenceKey(examId, endsAt) {
  return `${examId}:${endsAt}`;
}

/** مجموعهٔ رخدادهایی که قبلاً اعلانشان زده شده (از localStorage، مقاوم به خرابی). */
export function readNotifiedKeys(storage = null) {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem?.(NOTIFIED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function rememberNotified(keys, storage = null) {
  try {
    const merged = [...new Set([...readNotifiedKeys(storage), ...keys])].slice(-500);
    (storage ?? globalThis.localStorage)?.setItem?.(NOTIFIED_KEY, JSON.stringify(merged));
  } catch {
    /* حافظه در دسترس نیست؛ dedup سیستمی با همان requestID همچنان برقرار است */
  }
}

/**
 * برنامهٔ اعلان‌ها از روی آزمون‌ها.
 * schedule: پایان‌های آینده (زمان‌بندی سیستمی سمت اندروید)
 * immediate: پایان‌های گذشته در پنجرهٔ ۱۵ دقیقه‌ای رحمت — فقط وقتی allowGrace
 *            باشد (یعنی اپ همین حالا باز/به foreground برگشته است).
 */
export function planExamNotifications(exams, now = Date.now(), options = {}) {
  const allowGrace = options.allowGrace === true;
  const notified = options.notifiedKeys instanceof Set ? options.notifiedKeys : new Set(options.notifiedKeys ?? []);
  const deliveredIds = new Set(options.deliveredIds ?? []);
  const schedule = [];
  const immediate = [];

  for (const exam of exams ?? []) {
    if (!exam?.id || !isTimed(exam) || isPaused(exam)) continue;
    if (exam.status !== STATUS.IN_PROGRESS && exam.status !== STATUS.TIME_UP) continue;
    const endsAt = scheduledEndOfExam(exam);
    if (endsAt == null || !Number.isFinite(endsAt)) continue;

    const key = occurrenceKey(exam.id, endsAt);
    const id = notificationIdFor(exam.id, endsAt);
    const item = { id, key, examId: exam.id, name: exam.name ?? '', at: endsAt };

    if (endsAt > now) {
      schedule.push(item);
    } else if (allowGrace && endsAt >= now - GRACE_MS && !notified.has(key) && !deliveredIds.has(id)) {
      immediate.push({ ...item, at: now + 1500, lateMinutes: Math.max(1, Math.round((now - endsAt) / 60_000)) });
    }
  }
  return { schedule, immediate };
}

function buildNotification(item, late) {
  const name = item.name || 'آزمون';
  return {
    id: item.id,
    title: '⏰ پایان زمان آزمون',
    body: late
      ? `آزمون «${name}» ${item.lateMinutes} دقیقه پیش تمام شد. برای مشاهدهٔ نتیجه برنامه را باز کنید.\nExam "${name}" ended ${item.lateMinutes} min ago.`
      : `زمان آزمون «${name}» تمام شد. برای مشاهده و تصحیح، برنامه را باز کنید.\nExam "${name}" time is up.`,
    channelId: CHANNEL_ID,
    smallIcon: SMALL_ICON,
    largeIcon: LARGE_ICON,
    schedule: { at: new Date(item.at), allowWhileIdle: true },
    extra: { examId: item.examId, occurrenceKey: item.key },
  };
}

// ── بخش اجرایی داخل پوسته (در مرورگر هرگز صدا زده نمی‌شود) ──────────────────

let pluginsPromise = null;

function loadPlugins() {
  pluginsPromise ??= (async () => {
    // نشانی vendor فقط در dist (خروجی stage) وجود دارد؛ با URL ساخته می‌شود تا
    // ابزار بررسی وب آن را import ایستا فرض نکند. در مرورگر به اینجا نمی‌رسیم.
    const lnUrl = new URL('../vendor/local-notifications/index.js', import.meta.url);
    const appUrl = new URL('../vendor/app/index.js', import.meta.url);
    const ln = await import(lnUrl.href);
    let App = null;
    try { App = (await import(appUrl.href)).App; } catch { /* پلاگین App اختیاری است */ }
    return { LocalNotifications: ln.LocalNotifications, App };
  })();
  return pluginsPromise;
}

function settingsSection() {
  return document.getElementById('offline-settings');
}

function renderNotificationCard(statusEl) {
  const section = settingsSection();
  if (!section || document.getElementById('shell-notification-card')) return;
  const details = section.querySelector('details') ?? section;
  const card = document.createElement('div');
  card.className = 'shell-card';
  card.id = 'shell-notification-card';
  card.innerHTML = `
    <h3>🔔 اعلان پایان آزمون</h3>
    <p class="shell-status" id="shell-notif-status">${statusEl ?? ''}</p>
    <div class="offline-actions">
      <button type="button" class="btn btn-primary" id="shell-notif-enable">🔔 فعال‌سازی اعلان</button>
    </div>
    <p class="shell-status" id="shell-notif-help" hidden>
      اجازهٔ اعلان رد شده است. برای فعال‌کردن: تنظیمات گوشی ← برنامه‌ها ← «تست‌یار» ← اعلان‌ها ← مجاز کردن اعلان‌ها.
      (Settings ← Apps ← TestYar ← Notifications ← Allow)
    </p>`;
  details.append(card);
}

function setStatus(text) {
  const el = document.getElementById('shell-notif-status');
  if (el) el.textContent = text;
}

async function syncNotifications(trigger) {
  const { LocalNotifications } = await loadPlugins();
  if (!LocalNotifications) return;

  let permission = 'denied';
  try {
    permission = (await LocalNotifications.checkPermissions())?.display ?? 'denied';
  } catch { /* پایین‌تر مثل denied رفتار می‌شود */ }

  if (permission !== 'granted') {
    setStatus('اعلان‌ها هنوز فعال نیستند؛ روی «فعال‌سازی اعلان» بزنید.');
    const help = document.getElementById('shell-notif-help');
    if (help) help.hidden = permission !== 'denied';
    return;
  }

  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'پایان آزمون‌ها',
      description: 'یادآور سیستمی پایان زمان آزمون',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: false,
    });
  } catch { /* کانال اگر ساخته شده باشد خطا می‌دهد؛ بی‌اثر است */ }

  const exams = (() => {
    try { return loadExams(createStorageAdapter()); } catch { return []; }
  })();

  let delivered = [];
  try {
    delivered = (await LocalNotifications.getDeliveredNotifications())?.notifications ?? [];
  } catch { /* فهرست تحویل‌شده اختیاری است */ }

  // رخدادهایی که تحویل شده‌اند را dedup کن تا پنجرهٔ رحمت دوباره نزند.
  const extraKeys = delivered.map((n) => n?.extra?.occurrenceKey).filter((v) => typeof v === 'string');
  if (extraKeys.length) rememberNotified(extraKeys);

  const plan = planExamNotifications(exams, Date.now(), {
    allowGrace: trigger === 'init' || trigger === 'resume',
    notifiedKeys: readNotifiedKeys(),
    deliveredIds: delivered.map((n) => n?.id).filter((v) => Number.isFinite(v)),
  });

  const desired = [...plan.schedule, ...plan.immediate];
  let pending = [];
  try {
    pending = (await LocalNotifications.getPending())?.notifications ?? [];
  } catch { /* بدون فهرست pending هم schedule با همان ID تکرار نمی‌سازد */ }

  const cancelIds = new Set([
    ...pending.map((n) => n?.id).filter((v) => Number.isFinite(v)),
    ...desired.map((d) => d.id),
  ]);
  if (cancelIds.size) {
    try {
      await LocalNotifications.cancel({ notifications: [...cancelIds].map((id) => ({ id })) });
    } catch { /* cancel اختیاری؛ schedule با همان ID جایگزین می‌شود */ }
  }

  if (desired.length) {
    const lateIds = new Set(plan.immediate.map((d) => d.id));
    await LocalNotifications.schedule({
      notifications: desired.map((d) => buildNotification(d, lateIds.has(d.id))),
    });
  }

  if (plan.immediate.length) rememberNotified(plan.immediate.map((d) => d.key));

  setStatus(
    desired.length
      ? `اعلان پایان آزمون فعال است؛ ${plan.schedule.length} آزمون زمان‌بندی شده‌اند.`
      : 'اعلان پایان آزمون فعال است؛ آزمون زمان‌دارِ در حال برگزاری وجود ندارد.'
  );
}

async function initShellNotifications() {
  let LocalNotifications = null;
  let App = null;
  try {
    ({ LocalNotifications, App } = await loadPlugins());
  } catch {
    return; // vendor در دسترس نیست (مثلاً اجرای dist بدون stage)؛ ساکت می‌مانیم
  }
  if (!LocalNotifications) return;

  renderNotificationCard('برای دریافت یادآور پایان آزمون روی «فعال‌سازی اعلان» بزنید.');

  // کلیک روی اعلان: اپ جلو می‌آید (رفتار پیش‌فرض پلتفرم) و به خانه برمی‌گردد.
  try {
    await LocalNotifications.addListener('localNotificationActionPerformed', () => {
      try { window.location.hash = '#/'; } catch { /* ignore */ }
    });
    await LocalNotifications.addListener('localNotificationDelivered', (n) => {
      const key = n?.notification?.extra?.occurrenceKey;
      if (typeof key === 'string') rememberNotified([key]);
    });
  } catch { /* شنونده‌ها اختیاری‌اند */ }

  // اجازه فقط از ژست کاربر (کلیک همین دکمه) خواسته می‌شود — نه هنگام بارگذاری.
  document.getElementById('shell-notif-enable')?.addEventListener('click', async () => {
    let result = 'denied';
    try {
      result = (await LocalNotifications.requestPermissions())?.display ?? 'denied';
    } catch { result = 'denied'; }
    if (result === 'granted') {
      const help = document.getElementById('shell-notif-help');
      if (help) help.hidden = true;
      await syncNotifications('init').catch(() => {});
    } else {
      setStatus('اجازهٔ اعلان داده نشد.');
      const help = document.getElementById('shell-notif-help');
      if (help) help.hidden = false;
    }
  });

  // برگشت به foreground: محاسبه و زمان‌بندی دوباره (تایمر پس‌زمینه معنا ندارد).
  try {
    App?.addListener?.('appStateChange', ({ isActive } = {}) => {
      if (isActive) syncNotifications('resume').catch(() => {});
    });
  } catch { /* fallback پایین */ }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNotifications('resume').catch(() => {});
  });
  window.addEventListener('focus', () => syncNotifications('resume').catch(() => {}));

  await syncNotifications('init').catch(() => {});
  // آزمون تازه‌ای که در foreground شروع می‌شود حداکثر تا یک دقیقهٔ بعد زمان‌بندی می‌شود؛
  // هنگام بسته بودن اپ، زمان‌بندی سیستمیِ قبلی کار را انجام می‌دهد.
  setInterval(() => {
    if (document.visibilityState === 'visible') syncNotifications('tick').catch(() => {});
  }, 60_000);
}

// فقط پوستهٔ اندروید؛ در مرورگر/PWA همان ابتدا برمی‌گردیم.
if (typeof window !== 'undefined' && isNativeAndroid(window)) {
  void initShellNotifications();
}
