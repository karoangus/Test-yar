// ── پوستهٔ دسکتاپ ویندوز (Electron): کارت به‌روزرسانی داخل برنامه ─────────────
// قرارداد سخت مثل پوستهٔ اندروید: در مرورگر/PWA کاملاً بی‌اثر است؛ اگر پل
// window.testyarDesktop نباشد (یعنی Electron نیست) init همان اول false برمی‌گردد
// و هیچ تایمر، شنونده یا کارتی ساخته نمی‌شود.
//
// به‌درخواست کاربر، سیستم اعلان (ویندوز و اندروید) کامل حذف شده است؛ این ماژول
// فقط کارت «نسخهٔ دسکتاپ» را می‌سازد:
//   • هفت وضعیت: idle / checking / available / downloading / ready / error / dl-failed
//   • دکمهٔ «دانلود نسخه جدید» (باز کردن لینک مستقیم EXE)
//   • دکمهٔ «آپدیت مستقیم و کم‌حجم» (دانلود/نصب توسط خود برنامه)
//   • پیام «نسخه جدید موجود است» و پیام صریح در حالت dl-failed (watchdog در main)

import { createStorageAdapter } from '../src/core/storage.js';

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

export const RELEASES_PAGE_URL = 'https://github.com/karoangus/Test-yar/releases/latest';
export const MANIFEST_URL = './update-manifest.json';

// ── کمک‌تابع‌های خالص (تست‌پذیر بدون Electron) ───────────────────────────────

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

  let state = { status: DESKTOP_STATUS.IDLE, version: '', percent: 0, error: '', message: '', manualUrl: '' };
  let manifestCache = null;
  let currentInfo = { version: '' };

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
          `⚠️ به‌روزرسانی ممکن نشد: ${next.error || '—'} می‌توانید از «دانلود نسخه جدید» استفاده کنید.`,
          `⚠️ Update failed: ${next.error || '—'}. Try Download new version.`,
        );
      default:
        return t(
          'برای دیدن نسخهٔ تازه، «بررسی به‌روزرسانی» را بزنید.',
          'Use Check for updates to look for a new version.',
        );
    }
  }

  function render(next) {
    state = { ...state, ...next };
    setStatus(statusText(state));
    if (versionEl) {
      versionEl.textContent = t(
        `نسخهٔ نصب‌شده: ${currentInfo.version || '—'}${state.version ? ` · نسخهٔ موجود: ${state.version}` : ''}`,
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

  // تابع توقف برای تست/پاک‌سازی (نشت شنونده)
  return {
    stop() {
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

// ابزار ساخت آداپتور ذخیره‌سازی برای مصرف‌کننده‌های دیگر پوسته (بدون اعلان).
export function createShellStorage(win = null) {
  try {
    const backend = win?.localStorage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    return createStorageAdapter(backend ?? undefined);
  } catch {
    return createStorageAdapter();
  }
}

// فقط پوستهٔ دسکتاپ؛ در مرورگر/PWA همان ابتدا بی‌اثر است.
if (typeof window !== 'undefined' && window.testyarDesktop?.isDesktop === true) {
  void initDesktopShell();
}
