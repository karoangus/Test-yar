// ── ماشین حالت به‌روزرسانی (خالص، بدون Electron) ─────────────────────────────
// هفت وضعیت قراردادی: idle، checking، available، downloading، ready، error، dl-failed
// دلیل وجود این فایل جدا: منطق آپدیت باید بدون اجرای Electron قابل تست باشد
// (sandbox و CI ویندوز هر دو محدودیت دارند). main process فقط رویدادها را
// به این ماشین حالت می‌دهد و خروجی را برای رندرر می‌فرستد.

import { assetUrlForVersion, RELEASES_LATEST_URL } from './release.js';

export const UPDATE_STATUS = Object.freeze({
  IDLE: 'idle',
  CHECKING: 'checking',
  AVAILABLE: 'available',
  DOWNLOADING: 'downloading',
  READY: 'ready',
  ERROR: 'error',
  DL_FAILED: 'dl-failed',
});

/** اگر ۹۰ ثانیه هیچ پیشرفتی در دانلود نبود، دانلود را شکست‌خورده اعلام می‌کنیم. */
export const STALL_TIMEOUT_MS = 90_000;

const STATUS_SET = new Set(Object.values(UPDATE_STATUS));

export function isUpdateStatus(value) {
  return STATUS_SET.has(value);
}

/** حالت اولیه؛ خروجی همیشه یک شیء ساده و قابل ارسال با IPC است. */
export function createUpdateState(init = {}) {
  return {
    status: UPDATE_STATUS.IDLE,
    currentVersion: String(init.currentVersion ?? ''),
    version: '',
    percent: 0,
    message: '',
    error: '',
    manualUrl: String(init.manualUrl ?? ''),
    releaseUrl: String(init.releaseUrl ?? RELEASES_LATEST_URL),
    unsupported: false,
  };
}

export function progressPercent(transferred, total) {
  const done = Number(transferred);
  const size = Number(total);
  if (!Number.isFinite(done) || !Number.isFinite(size) || size <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((done / size) * 100)));
}

/** آیا از آخرین پیشرفت دانلود، زمان «timeoutMs» گذشته است؟ */
export function isStalled(lastProgressAt, now, timeoutMs = STALL_TIMEOUT_MS) {
  if (!Number.isFinite(lastProgressAt) || lastProgressAt <= 0) return false;
  if (!Number.isFinite(now)) return false;
  return now - lastProgressAt >= timeoutMs;
}

/**
 * گذار حالت. همیشه یک شیء تازه برمی‌گرداند (بدون تغییر حالت قبلی) تا
 * رندرر و main هرگز روی یک شیء مشترک تغییر نکنند.
 *
 * رویدادها:
 *   { type: 'check-started' }
 *   { type: 'check-none' }
 *   { type: 'check-available', version }
 *   { type: 'check-error', message }
 *   { type: 'check-unsupported', message }
 *   { type: 'download-started' }
 *   { type: 'download-progress', transferred, total }
 *   { type: 'download-done' }
 *   { type: 'download-error', message }
 *   { type: 'stalled', message }
 *   { type: 'manual-url', url }
 */
export function reduceUpdateState(state, event) {
  const base = state ?? createUpdateState();
  const next = { ...base };
  const type = event?.type;

  switch (type) {
    case 'check-started':
      // بررسی تازه هرگز دانلود در جریان را قطع نمی‌کند.
      if (next.status === UPDATE_STATUS.DOWNLOADING || next.status === UPDATE_STATUS.READY) return next;
      next.status = UPDATE_STATUS.CHECKING;
      next.error = '';
      next.message = '';
      return next;

    case 'check-none':
      if (next.status === UPDATE_STATUS.DOWNLOADING || next.status === UPDATE_STATUS.READY) return next;
      next.status = UPDATE_STATUS.IDLE;
      next.error = '';
      next.message = '';
      next.percent = 0;
      return next;

    case 'check-available': {
      if (next.status === UPDATE_STATUS.DOWNLOADING || next.status === UPDATE_STATUS.READY) return next;
      const version = String(event?.version ?? '');
      next.status = UPDATE_STATUS.AVAILABLE;
      next.version = version;
      next.percent = 0;
      next.error = '';
      next.message = '';
      next.manualUrl = safeInstallerUrl(version) || next.manualUrl;
      return next;
    }

    case 'check-error':
      if (next.status === UPDATE_STATUS.DOWNLOADING) return next;
      next.status = UPDATE_STATUS.ERROR;
      next.error = String(event?.message ?? 'بررسی به‌روزرسانی ناموفق بود.');
      return next;

    case 'check-unsupported':
      if (next.status === UPDATE_STATUS.DOWNLOADING) return next;
      next.status = UPDATE_STATUS.ERROR;
      next.unsupported = true;
      next.error = String(event?.message ?? 'به‌روزرسانی خودکار در این نسخه پشتیبانی نمی‌شود.');
      return next;

    case 'download-started':
      next.status = UPDATE_STATUS.DOWNLOADING;
      next.percent = 0;
      next.error = '';
      next.message = '';
      return next;

    case 'download-progress': {
      if (next.status === UPDATE_STATUS.READY) return next;
      next.status = UPDATE_STATUS.DOWNLOADING;
      next.percent = progressPercent(event?.transferred, event?.total);
      return next;
    }

    case 'download-done':
      next.status = UPDATE_STATUS.READY;
      next.percent = 100;
      next.error = '';
      next.message = '';
      return next;

    case 'download-error':
      next.status = UPDATE_STATUS.ERROR;
      next.error = String(event?.message ?? 'دانلود نسخه جدید ناموفق بود.');
      // همیشه یک راه خروج برای کاربر: اگر لینک مستقیم ساخته نشده، صفحهٔ انتشارها.
      if (!next.manualUrl) next.manualUrl = next.releaseUrl || RELEASES_LATEST_URL;
      return next;

    case 'stalled':
      // وضعیت جدا از error تا رابط کاربری دکمهٔ «دانلود دستی» را پررنگ نشان دهد.
      next.status = UPDATE_STATUS.DL_FAILED;
      next.error = String(event?.message ?? 'دانلود در ۹۰ ثانیه پیشرفت نکرد.');
      // اگر نسخهٔ مقصد معلوم نبود، حداقل صفحهٔ انتشارها در دسترس باشد.
      if (!next.manualUrl) next.manualUrl = next.releaseUrl || RELEASES_LATEST_URL;
      return next;

    case 'manual-url':
      if (event?.url) next.manualUrl = String(event.url);
      return next;

    default:
      return next;
  }
}

function safeInstallerUrl(version) {
  try {
    return assetUrlForVersion(version);
  } catch {
    return '';
  }
}

/** آیا در این وضعیت دکمهٔ «دانلود مستقیم نسخه جدید» باید فعال باشد؟ */
export function canOpenManualDownload(state) {
  const status = state?.status;
  return (
    status === UPDATE_STATUS.AVAILABLE ||
    status === UPDATE_STATUS.DOWNLOADING ||
    status === UPDATE_STATUS.DL_FAILED ||
    status === UPDATE_STATUS.ERROR
  );
}

/** آیا دکمهٔ «آپدیت مستقیم و کم‌حجم» (دانلود توسط خود برنامه) قابل زدن است؟ */
export function canStartDirectDownload(state) {
  return state?.status === UPDATE_STATUS.AVAILABLE || state?.status === UPDATE_STATUS.DL_FAILED;
}

/** آیا دکمهٔ «نصب و راه‌اندازی مجدد» قابل زدن است؟ */
export function canInstallNow(state) {
  return state?.status === UPDATE_STATUS.READY;
}
