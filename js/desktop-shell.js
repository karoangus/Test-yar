// ── پوستهٔ دسکتاپ ویندوز (Electron): اعلان و به‌روزرسانی داخل برنامه ──────────
// قرارداد سخت مثل پوستهٔ اندروید: در مرورگر/PWA کاملاً بی‌اثر است؛ اگر پل
// window.testyarDesktop نباشد (یعنی Electron نیست) init همان اول false برمی‌گردد
// و هیچ تایمر، شنونده یا کارتی ساخته نمی‌شود.
//
// چه چیزی اضافه می‌کند (فقط لایهٔ پوسته، هیچ قابلیت وبی تغییر نمی‌کند):
//  ۱) اعلان پایان آزمون از main process الکترون (نه اعلان وب)، با پنجرهٔ رحمت
//     ۱۵ دقیقه‌ای، dedup هر رخداد، تیک ~۱۵ ثانیه‌ای و catch-up روی
//     focus/visibilitychange/pageshow؛ اپ در tray زنده می‌ماند تا این‌ها کار کنند.
//  ۲) کارت به‌روزرسانی با هفت وضعیت قراردادی:
//     idle / checking / available / downloading / ready / error / dl-failed
//     + دکمهٔ «دانلود نسخه جدید» (باز کردن لینک مستقیم) و
//     + دکمهٔ «آپدیت مستقیم و کم‌حجم» (دانلود/نصب توسط خود برنامه).
//  ۳) دکمهٔ «ارسال اعلان آزمایشی» برای تست اعلان ویندوز.
//
// باگ‌هایی که از اول رعایت شده‌اند: اعلان تکراری (dedup تگ + کلید هر رخداد)،
// تایمر تکراری (init یک‌بار + قفل اجرای هم‌زمان)، نشت شنونده (stop واقعی)،
// و گیر کردن روی ۰٪ (watchdog در main → وضعیت dl-failed).

import { createStorageAdapter, loadExams } from '../src/core/storage.js';
import { planExamNotifications } from './shell-notifications.js';

/** نام وضعیت‌ها؛ باید عیناً با electron/lib/update-state.js یکی باشد (تست دارد). */
export const DESKTOP_STATUS = Object.freeze({
  IDLE: 'idle',
  CHECKING: 'checking',
  AVAILABLE: 'available',
  DOWNLOADING: 'downloading',
  READY: 'ready',
  ERROR: 'error',
  DL_FAILED: 'dl-failed',
});

export const REMINDER_STORAGE_KEY = 'testyar.desktop.reminder.v1';
/** کلیدهای قدیمی‌تر از ۲ روز هر بار پاک می‌شوند (جلوگیری از باد کردن localStorage). */
export const REMINDER_TTL_MS = 2 * 24 * 60 * 60_000;
export const REMINDER_INTERVAL_MS = 15_000;
export const RELEASES_PAGE_URL = 'https://github.com/karoangus/Test-yar/releases/latest';
export const MANIFEST_URL = './update-manifest.json';

// ── کمک‌تابع‌های خالص (تست‌پذیر بدون Electron) ───────────────────────────────

/** کلید یکتا برای هر رخداد «پایان آزمون»: آزمون + لحظهٔ پایان. */
export function reminderKeyFor(examId, endsAt) {
  return `${REMINDER_STORAGE_KEY}:${endsAt}:${examId}`;
}

/** فقط کلیدهایی که پایانشان در بازهٔ مجاز است؛ بقیه (کلید قدیمی) حذف می‌شوند. */
export function pruneReminderKeys(keys, now = Date.now(), maxAgeMs = REMINDER_TTL_MS) {
  const out = [];
  for (const key of keys ?? []) {
    if (typeof key !== 'string' || !key.startsWith(`${REMINDER_STORAGE_KEY}:`)) continue;
    const endsAt = Number(key.slice(REMINDER_STORAGE_KEY.length + 1).split(':')[0]);
    if (!Number.isFinite(endsAt)) continue;
    if (now - endsAt > maxAgeMs) continue;
    out.push(key);
  }
  return out;
}

/** «آزمون:لحظهٔ پایان» (قالب برنامه‌ریزی) → کلید ذخیره‌شده با پیشوند و تاریخ */
export function storageKeyFromOccurrence(occurrence) {
  const text = String(occurrence ?? '');
  const sep = text.indexOf(':');
  if (sep < 0) return '';
  const examId = text.slice(0, sep);
  const endsAt = Number(text.slice(sep + 1));
  if (!examId || !Number.isFinite(endsAt)) return '';
  return reminderKeyFor(examId, endsAt);
}

/** کلید ذخیره‌شده → «آزمون:لحظهٔ پایان» تا برنامه‌ریز بتواند dedup کند */
export function occurrenceFromStorageKey(storageKey) {
  const prefix = `${REMINDER_STORAGE_KEY}:`;
  if (typeof storageKey !== 'string' || !storageKey.startsWith(prefix)) return '';
  const rest = storageKey.slice(prefix.length); // «<endsAt>:<examId>»
  const sep = rest.indexOf(':');
  if (sep < 0) return '';
  const endsAt = Number(rest.slice(0, sep));
  const examId = rest.slice(sep + 1);
  if (!Number.isFinite(endsAt) || !examId) return '';
  return `${examId}:${endsAt}`;
}

export function readReminderKeys(storage) {
  try {
    const raw = storage?.getItem?.(REMINDER_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function writeReminderKeys(keys, storage) {
  try {
    const unique = [...new Set(keys)].slice(-400);
    storage?.setItem?.(REMINDER_STORAGE_KEY, JSON.stringify(unique));
    return unique;
  } catch {
    return [];
  }
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
/** ارقام فارسی برای متن‌های RTL (مثل «۵ دقیقه پیش») */
export function toPersianDigits(value) {
  return String(value ?? '').replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)]);
}

/** متن اعلان پایان آزمون برای یک رخداد (زودرس یا دیررس). */
export function reminderPayload(item) {
  const name = item?.name || 'آزمون';
  const late = Number(item?.lateMinutes) > 0 ? Number(item.lateMinutes) : 0;
  return {
    title: '⏰ پایان زمان آزمون',
    body: late
      ? `آزمون «${name}» ${toPersianDigits(late)} دقیقه پیش تمام شد. برای مشاهدهٔ نتیجه، تست‌یار را باز کنید.\nExam "${name}" ended ${late} min ago.`
      : `زمان آزمون «${name}» تمام شد. برای مشاهده و تصحیح، تست‌یار را باز کنید.\nExam "${name}" time is up.`,
    tag: `exam-end:${item?.key ?? `${item?.examId ?? ''}:${item?.at ?? ''}`}`,
  };
}

/**
 * یک پاس کامل یادآورها: برنامه‌ریزی، ارسال موارد تازه، ثبت کلید و پاک‌سازی.
 * تابع notify تزریق می‌شود تا در تست بدون سیستم اعلان اجرا شود.
 */
export async function runReminderPass(options = {}) {
  const { exams = [], now = Date.now(), storage = null, notify } = options;
  // کلیدهای ذخیره‌شده (با پیشوند) → کلید رخداد برای برنامه‌ریز، و پاک‌سازی کهنه‌ها.
  const stored = pruneReminderKeys(readReminderKeys(storage), now);
  const notified = new Set(stored.map(occurrenceFromStorageKey).filter(Boolean));
  const plan = planExamNotifications(exams, now, { allowGrace: true, notifiedKeys: notified });

  const sent = [];
  for (const item of plan.immediate) {
    const payload = reminderPayload(item);
    let ok = true;
    if (typeof notify === 'function') {
      const result = await notify(payload, item);
      ok = result?.ok !== false;
    }
    if (ok) {
      notified.add(item.key);
      const storageKey = storageKeyFromOccurrence(item.key);
      if (storageKey) stored.push(storageKey);
      sent.push(item.key);
    }
  }
  writeReminderKeys(stored, storage);
  return { sent, upcoming: plan.schedule.length, total: plan.schedule.length + plan.immediate.length };
}

/**
 * اعلان: اول از main process الکترون (nativeNotify)، اگر نشد اعلان وب.
 * همان قرارداد باگ #۱: هرگز فقط به اعلان وب وابسته نمی‌شویم.
 */
export async function notifyWithFallback({ api, win, payload }) {
  let reason = 'no-bridge';
  try {
    const result = await api?.nativeNotify?.(payload);
    if (result?.shown) return { ok: true, channel: 'native', reason: '' };
    reason = result?.reason ?? 'native-failed';
  } catch {
    reason = 'native-error';
  }

  try {
    const NotificationCtor = win?.Notification;
    if (typeof NotificationCtor === 'function') {
      let permission = NotificationCtor.permission ?? 'default';
      if (permission === 'default' && typeof NotificationCtor.requestPermission === 'function') {
        permission = await NotificationCtor.requestPermission();
      }
      if (permission === 'granted') {
        new NotificationCtor(payload.title, { body: payload.body, tag: payload.tag });
        return { ok: true, channel: 'web', reason };
      }
    }
  } catch {
    /* fallback شکست خورد؛ پایین گزارش می‌شود */
  }
  return { ok: false, channel: 'none', reason };
}

/** لینک دانلود دستی: وضعیت آپدیت → manifest دسکتاپ → رشتهٔ خالی. */
export function pickManualUrl(state, manifest) {
  const fromState = typeof state?.manualUrl === 'string' ? state.manualUrl : '';
  if (/^https:\/\//.test(fromState)) return fromState;
  const fromManifest = manifest?.desktop?.url;
  if (typeof fromManifest === 'string' && /^https:\/\//.test(fromManifest)) return fromManifest;
  return '';
}

export function canOpenManual(state) {
  const status = state?.status;
  return (
    status === DESKTOP_STATUS.AVAILABLE ||
    status === DESKTOP_STATUS.DOWNLOADING ||
    status === DESKTOP_STATUS.DL_FAILED ||
    status === DESKTOP_STATUS.ERROR
  );
}

export function canDirectDownload(state) {
  return state?.status === DESKTOP_STATUS.AVAILABLE || state?.status === DESKTOP_STATUS.DL_FAILED;
}

export function canInstall(state) {
  return state?.status === DESKTOP_STATUS.READY;
}

// ── اجرای واقعی داخل پوستهٔ دسکتاپ ─────────────────────────────────────────

let initialized = false;

/** بخش تنظیمات؛ اگر index.html آن را نداشت، خودش می‌سازد (تست‌ها هم همین را می‌خواهند). */
function ensureSettingsSection(doc) {
  let section = doc.getElementById('offline-settings');
  if (section) return section;
  section = doc.createElement('section');
  section.id = 'offline-settings';
  section.className = 'offline-settings';
  doc.body.append(section);
  return section;
}

function detailsHost(doc) {
  const section = ensureSettingsSection(doc);
  const details = section.querySelector('details');
  if (details) return details;
  const wrapper = doc.createElement('details');
  wrapper.open = true;
  section.append(wrapper);
  return wrapper;
}

export function initDesktopShell(options = {}) {
  const win = options.win ?? (typeof window !== 'undefined' ? window : null);
  const doc = options.doc ?? win?.document ?? (typeof document !== 'undefined' ? document : null);
  const api = options.api ?? win?.testyarDesktop ?? null;
  if (initialized) return false;
  if (!win || !doc || !api || api.isDesktop !== true) return false;
  initialized = true;

  const en = String(doc.documentElement?.lang ?? '').startsWith('en');
  const t = (fa, english) => (en ? english : fa);
  const storage = options.storage ?? safeStorage(win);

  // ── کارت اعلان ───────────────────────────────────────────────────────────
  const notifyCard = doc.createElement('div');
  notifyCard.className = 'shell-card';
  notifyCard.id = 'shell-desktop-notify-card';
  notifyCard.innerHTML = `
    <h3>🔔 ${t('اعلان ویندوز', 'Windows notifications')}</h3>
    <p class="shell-status" id="desktop-notify-status">${t(
      'یادآور پایان آزمون با اعلان ویندوز کار می‌کند؛ پنجرهٔ برنامه در tray زنده می‌ماند تا یادآورها از دست نروند.',
      'Exam-end reminders use Windows notifications; the window stays alive in the tray so reminders are not lost.',
    )}</p>
    <div class="offline-actions">
      <button type="button" class="btn btn-ghost" id="desktop-notify-test">🔔 ${t('ارسال اعلان آزمایشی', 'Send test notification')}</button>
    </div>`;
  detailsHost(doc).append(notifyCard);

  // ── کارت به‌روزرسانی ────────────────────────────────────────────────────
  const updateCard = doc.createElement('div');
  updateCard.className = 'shell-card';
  updateCard.id = 'shell-desktop-update-card';
  updateCard.innerHTML = `
    <h3>🖥️ ${t('نسخهٔ دسکتاپ (ویندوز)', 'Desktop build (Windows)')}</h3>
    <p class="shell-status" id="desktop-update-status"></p>
    <div class="shell-progress" id="desktop-update-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden>
      <div class="shell-progress-bar" id="desktop-update-progress-bar"></div>
    </div>
    <div class="offline-actions">
      <button type="button" class="btn btn-ghost" id="desktop-update-check">🔍 ${t('بررسی به‌روزرسانی', 'Check for updates')}</button>
      <button type="button" class="btn btn-ghost" id="desktop-update-download" hidden>⬇️ ${t('دانلود نسخه جدید', 'Download new version')}</button>
      <button type="button" class="btn btn-primary" id="desktop-update-direct" hidden>⚡ ${t('آپدیت مستقیم و کم‌حجم', 'Direct lightweight update')}</button>
      <button type="button" class="btn btn-primary" id="desktop-update-install" hidden>🔁 ${t('نصب و راه‌اندازی مجدد', 'Install and restart')}</button>
      <button type="button" class="btn btn-ghost" id="desktop-update-releases">📄 ${t('صفحهٔ انتشارها', 'Releases page')}</button>
    </div>
    <p class="shell-status" id="desktop-update-version"></p>`;
  detailsHost(doc).append(updateCard);

  const $ = (id) => doc.getElementById(id);
  const statusEl = $('desktop-update-status');
  const versionEl = $('desktop-update-version');
  const progressWrap = $('desktop-update-progress');
  const progressBar = $('desktop-update-progress-bar');
  const checkBtn = $('desktop-update-check');
  const downloadBtn = $('desktop-update-download');
  const directBtn = $('desktop-update-direct');
  const installBtn = $('desktop-update-install');
  const releasesBtn = $('desktop-update-releases');
  const notifyStatusEl = $('desktop-notify-status');
  const notifyTestBtn = $('desktop-notify-test');

  let state = { status: DESKTOP_STATUS.IDLE, version: '', percent: 0, error: '', message: '', manualUrl: '' };
  let manifestCache = null;
  let currentInfo = { version: '' };

  const setNotifyStatus = (text) => {
    if (notifyStatusEl) notifyStatusEl.textContent = text;
  };

  const setStatus = (text) => {
    if (statusEl) statusEl.textContent = text;
  };

  function statusText(next) {
    switch (next.status) {
      case DESKTOP_STATUS.CHECKING:
        return t('در حال بررسی نسخهٔ جدید…', 'Checking for a new version…');
      case DESKTOP_STATUS.AVAILABLE:
        return t(
          `🆕 نسخه جدید موجود است: v${next.version} — «آپدیت مستقیم و کمحجم» را بزنید یا نسخهٔ کامل را دانلود کنید.`,
          `🆕 A new version is available: v${next.version}. Use the direct update or download the full installer.`,
        );
      case DESKTOP_STATUS.DOWNLOADING:
        return t(
          `در حال دانلود نسخهٔ جدید… ${next.percent}٪`,
          `Downloading the new version… ${next.percent}%`,
        );
      case DESKTOP_STATUS.READY:
        return t(
          'دانلود کامل شد؛ «نصب و راه‌اندازی مجدد» را بزنید (چند ثانیه).',
          'Download finished. Use Install and restart (a few seconds).',
        );
      case DESKTOP_STATUS.DL_FAILED:
        return t(
          `⚠️ دانلود مستقیم پیشرفت نکرد (۹۰ ثانیه). ${next.error} از دکمهٔ «دانلود نسخه جدید» استفاده کنید.`,
          `⚠️ The direct download stalled for 90 seconds. ${next.error} Use Download new version instead.`,
        );
      case DESKTOP_STATUS.ERROR:
        return t(
          `⚠️ بهروزرسانی ممکن نشد: ${next.error || '—'} می‌توانید از «دانلود نسخه جدید» استفاده کنید.`,
          `⚠️ Update failed: ${next.error || '—'}. Try Download new version.`,
        );
      default:
        return t(
          'برای دیدن نسخهٔ تازه، «بررسی بهروزرسانی» را بزنید.',
          'Use Check for updates to look for a new version.',
        );
    }
  }

  function render(next) {
    state = { ...state, ...next };
    setStatus(statusText(state));
    if (versionEl) {
      versionEl.textContent = t(
        `نسخهٔ نصبشده: ${currentInfo.version || '—'}${state.version ? ` · نسخهٔ موجود: ${state.version}` : ''}`,
        `Installed: ${currentInfo.version || '—'}${state.version ? ` · available: ${state.version}` : ''}`,
      );
    }
    const showProgress =
      state.status === DESKTOP_STATUS.DOWNLOADING || state.status === DESKTOP_STATUS.READY;
    if (progressWrap) {
      progressWrap.hidden = !showProgress;
      progressWrap.setAttribute('aria-valuenow', String(state.status === DESKTOP_STATUS.READY ? 100 : state.percent || 0));
    }
    if (progressBar) {
      progressBar.style.width = `${state.status === DESKTOP_STATUS.READY ? 100 : state.percent || 0}%`;
    }
    if (downloadBtn) downloadBtn.hidden = !canOpenManual(state);
    if (directBtn) {
      directBtn.hidden = !canDirectDownload(state);
      directBtn.disabled = !canDirectDownload(state);
    }
    if (installBtn) {
      installBtn.hidden = !canInstall(state);
      installBtn.disabled = !canInstall(state);
    }
    if (checkBtn) checkBtn.disabled = state.status === DESKTOP_STATUS.CHECKING || state.status === DESKTOP_STATUS.DOWNLOADING;
  }

  async function loadManifest() {
    if (manifestCache !== null) return manifestCache;
    manifestCache = {};
    try {
      const fetchImpl = typeof win.fetch === 'function' ? win.fetch.bind(win) : null;
      if (!fetchImpl) return manifestCache;
      const response = await fetchImpl(MANIFEST_URL, { cache: 'no-store' });
      if (!response?.ok) return manifestCache;
      const data = await response.json();
      manifestCache = data && typeof data === 'object' ? data : {};
    } catch {
      manifestCache = {};
    }
    return manifestCache;
  }

  async function openExternal(url) {
    try {
      const result = await api.openExternal?.(url);
      return result?.ok !== false;
    } catch {
      return false;
    }
  }

  // ── دکمه‌ها ─────────────────────────────────────────────────────────────
  checkBtn?.addEventListener('click', async () => {
    render({ status: DESKTOP_STATUS.CHECKING, error: '' });
    try {
      const result = await api.checkUpdate?.();
      if (result && typeof result.status === 'string') render(result);
    } catch {
      render({ status: DESKTOP_STATUS.ERROR, error: t('بررسی ناموفق بود.', 'The check failed.') });
    }
  });

  directBtn?.addEventListener('click', async () => {
    try {
      const result = await api.downloadUpdate?.();
      if (result && typeof result.status === 'string') render(result);
    } catch {
      render({ status: DESKTOP_STATUS.ERROR, error: t('شروع دانلود ناموفق بود.', 'Could not start the download.') });
    }
  });

  installBtn?.addEventListener('click', async () => {
    try {
      const result = await api.installUpdate?.();
      if (result?.ok === false && result.reason === 'not-ready') {
        render({ status: DESKTOP_STATUS.ERROR, error: t('نسخهٔ تازه هنوز دانلود نشده است.', 'The new version is not downloaded yet.') });
      }
    } catch {
      render({ status: DESKTOP_STATUS.ERROR, error: t('نصب ناموفق بود.', 'Install failed.') });
    }
  });

  downloadBtn?.addEventListener('click', async () => {
    const manifest = await loadManifest();
    const url = pickManualUrl(state, manifest);
    if (!url) {
      setStatus(t('لینک دانلود در دسترس نیست؛ صفحهٔ انتشارها باز می‌شود.', 'The download link is unavailable; opening the releases page.'));
      await openExternal(RELEASES_PAGE_URL);
      return;
    }
    const ok = await openExternal(url);
    if (!ok) {
      setStatus(t('باز کردن لینک دانلود ممکن نشد؛ صفحهٔ انتشارها را ببینید.', 'Could not open the download link; see the releases page.'));
    }
  });

  releasesBtn?.addEventListener('click', async () => {
    const manifest = await loadManifest();
    const url = typeof manifest?.desktop?.releasesUrl === 'string' ? manifest.desktop.releasesUrl : RELEASES_PAGE_URL;
    await openExternal(/^https:\/\//.test(url) ? url : RELEASES_PAGE_URL);
  });

  notifyTestBtn?.addEventListener('click', async () => {
    const result = await notifyWithFallback({
      api,
      win,
      payload: {
        title: 'تست‌یار — اعلان آزمایشی',
        body: 'اگر این پیام را می‌بینید، اعلان‌های ویندوز درست کار می‌کنند.',
        tag: `test-notification:${Date.now()}`,
      },
    });
    setNotifyStatus(
      result.ok
        ? t('اعلان آزمایشی ارسال شد. اگر چیزی ندیدید: تنظیمات ویندوز ← سیستم ← اعلان‌ها ← تست‌یار.', 'Test notification sent. If nothing appeared: Windows Settings → System → Notifications → TestYar.')
        : t('ارسال اعلان ممکن نشد؛ اجازهٔ اعلان ویندوز را بررسی کنید.', 'Could not send a notification; check the Windows notification permission.'),
    );
  });

  // ── یادآور پایان آزمون ──────────────────────────────────────────────────
  let passRunning = false;
  async function reminderPass() {
    if (passRunning) return; // جلوگیری از اجرای هم‌زمان و اعلان تکراری
    passRunning = true;
    try {
      const exams = options.loadExams ? options.loadExams() : safeLoadExams();
      const result = await runReminderPass({
        exams,
        now: Date.now(),
        storage,
        notify: (payload) => notifyWithFallback({ api, win, payload }),
      });
      if (result.sent.length) {
        setNotifyStatus(
          t(
            `اعلان پایان آزمون ارسال شد؛ ${result.upcoming} آزمون در انتظار زمان‌بندی است.`,
            `Exam-end notification sent; ${result.upcoming} exam(s) pending.`,
          ),
        );
      }
    } catch {
      /* یادآور نباید هیچ‌وقت برنامه را بشکند */
    } finally {
      passRunning = false;
    }
  }

  const timer = win.setInterval(() => {
    void reminderPass();
  }, REMINDER_INTERVAL_MS);
  timer?.unref?.();

  const onVisible = () => {
    // catch-up: بازگشت از tray/پس‌زمینه نباید یادآور را گم کند
    if (doc.visibilityState === 'visible') void reminderPass();
  };
  const onPageShow = () => void reminderPass();
  doc.addEventListener('visibilitychange', onVisible);
  win.addEventListener('focus', onPageShow);
  win.addEventListener('pageshow', onPageShow);
  void reminderPass();

  // ── اشتراک در وضعیت به‌روزرسانی ─────────────────────────────────────────
  const unsubscribe = api.onUpdateState?.((next) => {
    if (next && typeof next === 'object') render(next);
  });

  // نسخهٔ نصب‌شده از main (منبع حقیقت: package.json در بستهٔ نصب‌شده)
  void (async () => {
    try {
      const info = await api.getInfo?.();
      if (info && typeof info === 'object') {
        // فقط نسخهٔ نصب‌شده؛ لینک دانلود باید از وضعیت آپدیت یا manifest بیاید
        // (وگرنه ممکن است لینک «همین نسخهٔ نصب‌شده» باز شود).
        currentInfo = { version: String(info.version ?? '') };
        render({});
      }
    } catch {
      /* اطلاعات نسخه اختیاری است */
    }
  })();

  render({});

  // تابع توقف برای تست/پاک‌سازی (نشت شنونده و تایمر)
  return {
    stop() {
      win.clearInterval(timer);
      doc.removeEventListener('visibilitychange', onVisible);
      win.removeEventListener('focus', onPageShow);
      win.removeEventListener('pageshow', onPageShow);
      try {
        unsubscribe?.();
      } catch {
        /* نادیده */
      }
      initialized = false;
    },
    getState: () => ({ ...state }),
  };
}

function safeStorage(win) {
  try {
    const candidate = win?.localStorage;
    if (candidate && typeof candidate.getItem === 'function') return candidate;
  } catch {
    /* دسترسی مسدود (مثلاً حالت خصوصی) */
  }
  return null;
}

function safeLoadExams() {
  try {
    return loadExams(createStorageAdapter());
  } catch {
    return [];
  }
}

// فقط پوستهٔ دسکتاپ؛ در مرورگر/PWA همان ابتدا بی‌اثر است.
if (typeof window !== 'undefined' && window.testyarDesktop?.isDesktop === true) {
  void initDesktopShell();
}
