// ── کنترلر به‌روزرسانی: اتصال electron-updater به ماشین حالت خالص ────────────
// این فایل خودِ Electron را import نمی‌کند (autoUpdater از بیرون تزریق می‌شود)؛
// پس با یک autoUpdater تقلبی در Node کامل تست می‌شود.
//
// باگ‌هایی که این طرح جلویشان را می‌گیرد (از گزارش کاربر):
//  • «دانلود مستقیم روی ۰٪ گیر می‌کند»: electron-updater تشخیص stall ندارد.
//    اینجا watchdog داریم: اگر ۹۰ ثانیه پیشرفتی نبود → وضعیت dl-failed با
//    پیام روشن و لینک دانلود دستی.
//  • نبود latest.yml در ریلیز: سمت CI حل شده (کپی latest.yml) و اینجا خطای
//    «فید آپدیت پیدا نشد» به‌جای سکوت، پیام و لینک دستی می‌دهد.
//  • گوش‌دادن تکراری به رویدادها و تایمرهای تکراری: کنترلر یک‌بار ساخته
//    می‌شود و watchdog فقط یکی در هر زمان زنده است.

import {
  STALL_TIMEOUT_MS,
  UPDATE_STATUS,
  createUpdateState,
  isStalled,
  reduceUpdateState,
} from './lib/update-state.js';
import { RELEASES_LATEST_URL } from './lib/release.js';

const MAX_ERROR_LENGTH = 300;

function shortMessage(value, fallback) {
  const text = typeof value === 'string' ? value : value?.message;
  const clean = String(text ?? '').trim() || fallback;
  return clean.length > MAX_ERROR_LENGTH ? `${clean.slice(0, MAX_ERROR_LENGTH)}…` : clean;
}

/**
 * @param {object} options
 * @param {object} options.autoUpdater  نمونهٔ electron-updater (تزریق‌شده)
 * @param {string} options.currentVersion نسخهٔ در حال اجرا
 * @param {(state: object) => void} [options.onState] هر تغییر وضعیت
 * @param {boolean} [options.enabled] اگر false باشد (نسخهٔ توسعه) بررسی انجام نمی‌شود
 * @param {number} [options.stallTimeoutMs]
 * @param {number} [options.watchdogIntervalMs]
 */
export function createUpdaterController(options = {}) {
  const {
    autoUpdater,
    currentVersion = '0.0.0',
    onState = () => {},
    enabled = true,
    stallTimeoutMs = STALL_TIMEOUT_MS,
    watchdogIntervalMs = 15_000,
    now = () => Date.now(),
    setIntervalFn = (fn, ms) => setInterval(fn, ms),
    clearIntervalFn = (handle) => clearInterval(handle),
    log = () => {},
  } = options;

  let state = createUpdateState({ currentVersion, releaseUrl: RELEASES_LATEST_URL });
  let lastProgressAt = 0;
  let watchdog = null;
  let busy = false;

  function publish() {
    try {
      onState({ ...state });
    } catch (error) {
      log(error);
    }
  }

  function transition(event) {
    state = reduceUpdateState(state, event);
    publish();
    return { ...state };
  }

  function stopWatchdog() {
    if (watchdog !== null) {
      clearIntervalFn(watchdog);
      watchdog = null;
    }
  }

  function startWatchdog() {
    stopWatchdog();
    lastProgressAt = now();
    watchdog = setIntervalFn(() => {
      if (state.status !== UPDATE_STATUS.DOWNLOADING) {
        stopWatchdog();
        return;
      }
      if (isStalled(lastProgressAt, now(), stallTimeoutMs)) {
        stopWatchdog();
        transition({
          type: 'stalled',
          message: 'دانلود مستقیم ۹۰ ثانیه پیشرفت نکرد؛ شبکه یا دسترسی به GitHub را بررسی کنید و از دکمهٔ «دانلود نسخه جدید» استفاده کنید.',
        });
      }
    }, watchdogIntervalMs);
  }

  // ── گوش‌دادن یک‌باره به رویدادهای electron-updater ──────────────────────
  if (autoUpdater && typeof autoUpdater.on === 'function') {
    autoUpdater.on('checking-for-update', () => {
      transition({ type: 'check-started' });
    });

    autoUpdater.on('update-available', (info) => {
      transition({ type: 'check-available', version: info?.version ?? '' });
    });

    autoUpdater.on('update-not-available', () => {
      transition({ type: 'check-none' });
    });

    autoUpdater.on('download-progress', (progress) => {
      lastProgressAt = now();
      transition({
        type: 'download-progress',
        transferred: progress?.transferred,
        total: progress?.total,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      stopWatchdog();
      if (info?.version) state = { ...state, version: String(info.version) };
      transition({ type: 'download-done' });
    });

    autoUpdater.on('error', (error) => {
      stopWatchdog();
      const downloading =
        state.status === UPDATE_STATUS.DOWNLOADING || state.status === UPDATE_STATUS.READY;
      transition({
        type: downloading ? 'download-error' : 'check-error',
        message: shortMessage(error, 'خطای به‌روزرسانی'),
      });
    });
  }

  function checkForUpdates() {
    if (!enabled) {
      state = { ...state, unsupported: true };
      return transition({
        type: 'check-unsupported',
        message: 'بررسی خودکار به‌روزرسانی فقط در نسخهٔ نصب‌شدهٔ ویندوز فعال است؛ در نسخهٔ توسعه دستی تست کنید.',
      });
    }
    if (busy) return { ...state };
    if (state.status === UPDATE_STATUS.DOWNLOADING || state.status === UPDATE_STATUS.READY) {
      return { ...state };
    }
    busy = true;
    transition({ type: 'check-started' });
    try {
      const result = autoUpdater.checkForUpdates?.();
      // electron-updater یک Promise برمی‌گرداند؛ خطایش هم رویداد error می‌دهد،
      // ولی برای اطمینان همین‌جا هم می‌گیریم تا هرگز unhandled rejection نمانیم.
      if (result && typeof result.catch === 'function') {
        result.catch((error) => {
          transition({ type: 'check-error', message: shortMessage(error, 'بررسی ناموفق') });
        });
      }
    } catch (error) {
      transition({ type: 'check-error', message: shortMessage(error, 'بررسی ناموفق') });
    } finally {
      busy = false;
    }
    return { ...state };
  }

  function downloadUpdate() {
    if (!enabled) {
      return transition({
        type: 'check-unsupported',
        message: 'آپدیت مستقیم فقط در نسخهٔ نصب‌شدهٔ ویندوز فعال است.',
      });
    }
    if (state.status === UPDATE_STATUS.DOWNLOADING || state.status === UPDATE_STATUS.READY) {
      return { ...state };
    }
    transition({ type: 'download-started' });
    startWatchdog();
    try {
      const result = autoUpdater.downloadUpdate?.();
      if (result && typeof result.catch === 'function') {
        result.catch((error) => {
          stopWatchdog();
          transition({ type: 'download-error', message: shortMessage(error, 'دانلود ناموفق') });
        });
      }
    } catch (error) {
      stopWatchdog();
      transition({ type: 'download-error', message: shortMessage(error, 'دانلود ناموفق') });
    }
    return { ...state };
  }

  function installUpdate() {
    if (state.status !== UPDATE_STATUS.READY) {
      return { ok: false, reason: 'not-ready', state: { ...state } };
    }
    try {
      // false = نصب در همان مسیر، true = اجرای برنامه پس از نصب
      autoUpdater.quitAndInstall(false, true);
      return { ok: true, state: { ...state } };
    } catch (error) {
      return {
        ok: false,
        reason: 'error',
        message: shortMessage(error, 'نصب ناموفق'),
        state: { ...state },
      };
    }
  }

  /** برای فراخوانی از tray یا بستن برنامه */
  function dispose() {
    stopWatchdog();
  }

  function getState() {
    return { ...state };
  }

  return { checkForUpdates, downloadUpdate, installUpdate, getState, dispose };
}
