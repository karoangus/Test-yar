import { canInstall, onInstallAvailable, promptInstall } from '../src/ui/pwa.js';
import { toast } from '../src/ui/components.js';
import { isDesktopShell } from './platform.js';

const LP_APP_VERSION = '4.6.1';
window.LP_APP_VERSION = LP_APP_VERSION;
const en = document.documentElement.lang.startsWith('en');
const t = (fa, english) => en ? english : fa;
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// پوستهٔ دسکتاپ (Electron): همهٔ فایل‌ها از قبل روی دستگاه نصب‌اند و سرویس‌ورکر
// عمداً خاموش است؛ پس دکمه‌های «ذخیرهٔ آفلاین» آنجا معنا ندارند و قبلاً با خطا
// («آماده‌سازی آفلاین کامل نشد») برمی‌گشتند — همین باگ اینجا رفع شده است.
const desktop = isDesktopShell(window);

const banner = document.getElementById('offlineBanner');
const settings = document.getElementById('offline-settings');

/** ثبت سرویس‌ورکرِ همین نشست (منبع دوم برای پیدا کردن worker فعال) */
let swRegistration = null;

function desktopCardHtml() {
  return `<details class="offline-card" open><summary>${t('⚙️ آفلاین و اینترنت ملی','⚙️ Offline and national internet')}</summary>
<p>${t('در نسخهٔ دسکتاپ همهٔ فایل‌های برنامه روی همین دستگاه نصب شده‌اند؛ تست‌یار بدون هیچ اینترنتی کار می‌کند و «ذخیرهٔ آفلاین» لازم نیست.','In the desktop build every app file is installed on this device; TestYar works without any internet and no offline saving is needed.')}</p>
<p>${t('داده‌های آزمون‌ها در حافظهٔ محلی همین کاربر ذخیره می‌شود. از صفحهٔ تاریخچه پشتیبان بگیرید؛ حذف برنامه داده‌ها را پاک نمی‌کند.','Exam data is stored in this user’s local storage. Export a backup from History; uninstalling does not delete your data.')}</p>
<p id="settingsVersion"></p></details>`;
}

function webCardHtml() {
  return `<details class="offline-card"><summary>${t('⚙️ آفلاین و اینترنت ملی','⚙️ Offline and national internet')}</summary>
<p>${t('در اینترنت ملی ممکن است github.io فیلتر باشد؛ تغییر دامنه به ایرانی از داخل برنامه ممکن نیست. پیش از قطع اینترنت برنامه را ذخیره و نصب کنید و سپس از آیکون آن باز کنید.','github.io may be blocked on the national network; the app cannot change its domain to an Iranian one. Save and install the app before disconnection, then open it from its icon.')}</p>
<p>${t('مرورگر می‌تواند داده‌ها را حذف کند، به‌خصوص در حالت خصوصی یا پس از پاک‌کردن داده‌ها. از تاریخچه پشتیبان بگیرید.','The browser may remove data, especially in private mode or after clearing site data. Export a backup from History.')}</p>
<p id="storage-status" class="offline-status"></p><p id="offlineStatusText" class="offline-status" role="status"></p><p id="install-status" class="offline-status"></p><p id="settingsVersion"></p>
<div class="offline-actions"><button class="btn btn-primary" id="save-offline">✅ ${t('ذخیره آفلاین','Save offline')}</button><button class="btn btn-ghost" id="test-offline">🧪 ${t('تست آفلاین','Test offline')}</button><button class="btn btn-ghost" id="install-offline">📲 ${t('نصب روی گوشی','Install on phone')}</button></div>
<p id="install-guide">${t('برای نصب: در اندروید از منوی مرورگر «نصب برنامه» و در آیفون از Share سپس Add to Home Screen استفاده کنید.','To install: use Install app in the Android browser menu, or Share then Add to Home Screen on iPhone.')}</p></details>`;
}

function renderOfflineCard() {
  if (!settings) return;
  settings.innerHTML = desktop ? desktopCardHtml() : webCardHtml();
  const versionEl = document.getElementById('settingsVersion');
  if (versionEl) versionEl.textContent = `${t('نسخه','Version')}: ${LP_APP_VERSION}`;
  if (desktop) return;

  const details = settings.querySelector('details');
  details?.addEventListener('toggle', event => {
    if (event.target.open) { ensurePersist(false); refreshCacheStatus(); }
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', refreshCacheStatus);
  bindWebButtons();
}

function connectivity() {
  const offline = navigator.onLine === false;
  if (banner) {
    banner.hidden = !offline;
    banner.textContent = t('📴 آفلاین هستید؛ تغییرات روی همین دستگاه ذخیره می‌شوند.', '📴 You are offline; changes are stored on this device.');
  }
  const header = document.querySelector('.app-header');
  if (header && !header.querySelector('.offline-badge')) {
    const badge = document.createElement('span');
    badge.id = 'offlineBadge';
    badge.className = 'offline-badge';
    badge.textContent = t('آفلاین','Offline');
    header.append(badge);
  }
  document.querySelectorAll('.offline-badge').forEach(b => { b.hidden = !offline; });
}
window.addEventListener('online', () => { connectivity(); toast(t('اتصال شبکه برقرار شد.', 'Network connection restored.'), 'info'); });
window.addEventListener('offline', () => { connectivity(); toast(t('اتصال شبکه قطع شد.', 'Network connection lost.'), 'info'); });
window.addEventListener('hashchange', () => setTimeout(connectivity, 0));
// نمای خانه هنگام تغییر تم نیز بازسازی می‌شود.
const appRoot = document.getElementById('app');
if (appRoot && typeof MutationObserver === 'function') {
  new MutationObserver(() => {
    const header = document.querySelector('.app-header');
    if (header && !header.querySelector('.offline-badge')) connectivity();
  }).observe(appRoot, { childList: true, subtree: true });
}
connectivity();

// ── حافظهٔ پایدار ────────────────────────────────────────────────────────────
async function ensurePersist(request = false) {
  let persistent = false;
  try {
    if (request && navigator.storage?.persist) await navigator.storage.persist();
    persistent = !!(await navigator.storage?.persisted?.());
  } catch { persistent = false; }
  try { localStorage.setItem('testyar.storage.persisted', String(persistent)); } catch { /* storage unavailable */ }
  const statusEl = document.getElementById('storage-status');
  if (statusEl) {
    statusEl.textContent = persistent
      ? t('حافظهٔ پایدار توسط مرورگر تأیید شده است.','Persistent storage granted by the browser.')
      : t('حافظهٔ پایدار تأیید نشده است؛ مرورگر ممکن است داده‌ها را پاک کند.','Persistent storage not granted; the browser may remove data.');
  }
  return persistent;
}

// ── پیام‌دادن به سرویس‌ورکر ───────────────────────────────────────────────────
/** worker فعال: کنترل‌کنندهٔ صفحه، وگرنه worker فعالِ ثبت همین نشست. */
function activeWorker() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.controller || swRegistration?.active || null;
}

function withTimeout(promise, timeout, code) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(code ?? 'timeout')), timeout);
    Promise.resolve(promise).then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); },
    );
  });
}

async function workerMessage(type, timeout = 5000, worker = null) {
  const target = worker ?? activeWorker();
  // پیام به worker فعال فرستاده می‌شود؛ نبودِ «controller» به‌تنهایی خطا نیست.
  if (!target) throw Error('no_worker');
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); reject(Error('timeout')); }, timeout);
    channel.port1.onmessage = e => { clearTimeout(timer); channel.port1.close(); resolve(e.data); };
    try {
      target.postMessage({ type, version: LP_APP_VERSION }, [channel.port2]);
    } catch (err) { clearTimeout(timer); channel.port1.close(); reject(err); }
  });
}

function validate(result) {
  if (!result || result.error === 'version' || result.version !== LP_APP_VERSION) throw Error('version');
  if (result.error || !Array.isArray(result.missing)) throw Error('repair_failed');
  return result.missing;
}

function setCacheStatus(message) {
  const el = document.getElementById('offlineStatusText');
  if (el) el.textContent = message;
}

async function refreshCacheStatus() {
  if (desktop) return;
  try {
    const missing = validate(await workerMessage('OFFLINE_STATUS'));
    setCacheStatus(missing.length ? t('کش آفلاین ناقص است.', 'Offline cache is incomplete.') : t('فایل‌های آفلاین آماده‌اند.', 'Offline files are ready.'));
  } catch (error) {
    setCacheStatus(cacheErrorMessage(error));
  }
}

/** پیام‌های دقیق به‌جای خطای عمومی؛ هر کد علت خودش را می‌گوید. */
function cacheErrorMessage(error) {
  const code = String(error?.message ?? '');
  if (code === 'version') {
    return t('نسخهٔ صفحه و سرویس آفلاین متفاوت است.', 'Page and offline service versions differ.');
  }
  if (code === 'no_worker' || code === 'timeout' || code === 'no_controller') {
    return t('سرویس آفلاین هنوز فعال نشده است؛ یک‌بار برنامه را ببندید و دوباره باز کنید.', 'The offline service is not active yet; close and reopen the app once.');
  }
  if (code === 'register_failed' || code === 'unsupported' || code === 'no_service_worker') {
    return t('این مرورگر/حالت اجازهٔ ذخیرهٔ آفلاین نمی‌دهد (مثلاً حالت خصوصی).', 'This browser/mode does not allow offline saving (e.g. private mode).');
  }
  return t('وضعیت کش در دسترس نیست.', 'Offline cache status unavailable.');
}

/** انتظار برای کنترل‌شدن صفحه؛ شکست آن کشنده نیست (worker فعال کافی است). */
function waitForController(timeout = 5000) {
  if (navigator.serviceWorker?.controller) return Promise.resolve(true);
  if (!navigator.serviceWorker) return Promise.reject(Error('unsupported'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { navigator.serviceWorker.removeEventListener('controllerchange', onController); reject(Error('timeout')); }, timeout);
    function onController() {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('controllerchange', onController);
      resolve(true);
    }
    navigator.serviceWorker.addEventListener('controllerchange', onController);
  });
}

function reportError(error) {
  const code = String(error?.message ?? '');
  const message = code === 'version'
    ? t('نسخهٔ صفحه و سرویس آفلاین متفاوت است. با اینترنت متصل برنامه را ببندید و دوباره باز کنید.', 'Page and offline service versions differ. Close and reopen the app while online.')
    : code === 'incomplete'
      ? t('کش هنوز ناقص است. اتصال اینترنت و فضای خالی دستگاه را بررسی و دوباره تلاش کنید.', 'The cache is still incomplete. Check your connection and free space, then retry.')
      : code === 'register_failed' || code === 'unsupported' || code === 'no_service_worker'
        ? t('این مرورگر/حالت اجازهٔ سرویس آفلاین نمی‌دهد. در نسخهٔ دسکتاپ نیازی به «ذخیرهٔ آفلاین» نیست.', 'This browser/mode does not allow the offline service. The desktop build needs no offline saving.')
        : code === 'no_worker' || code === 'timeout'
          ? t('سرویس آفلاین هنوز فعال نشده است. صفحه را یک‌بار بازخوانی کنید و دوباره «ذخیره آفلاین» را بزنید.', 'The offline service is not active yet. Reload once and press Save offline again.')
          : t('آماده‌سازی آفلاین کامل نشد. اتصال به سایت و فضای خالی دستگاه را بررسی و دوباره تلاش کنید.', 'Offline preparation failed. Check access to the site and free device space, then retry.');
  setCacheStatus(message);
  toast(message, 'error');
}

window.lpEnsureOfflineReady = async () => {
  if (desktop) {
    // در دسکتاپ همه‌چیز آفلاین است؛ نه خطا، نه کار لازم.
    toast(t('در نسخهٔ دسکتاپ همهٔ فایل‌ها روی دستگاه هستند؛ نیازی به ذخیرهٔ آفلاین نیست.', 'In the desktop build all files are on this device; no offline saving is needed.'), 'success');
    return true;
  }
  const button = document.getElementById('save-offline');
  if (button?.disabled) return false;
  if (button) button.disabled = true;
  try {
    await ensurePersist(true);
    if (!('serviceWorker' in navigator)) throw Error('no_service_worker');
    try {
      // ثبت بدون پاک‌کردن کش قبلی یا داده‌های کاربر.
      swRegistration = await navigator.serviceWorker.register('./sw.js');
    } catch {
      throw Error('register_failed');
    }
    // انتظار برای آماده‌شدن؛ اگر «ready» نرسد ولی worker فعال داشته باشیم ادامه می‌دهیم.
    try { await withTimeout(navigator.serviceWorker.ready, 10000); } catch { /* پایین بررسی می‌شود */ }
    // اگر worker فعالی داریم (registration.active) نیازی به انتظار نیست؛
    // فقط وقتی هیچ worker‌ای نیست برای گرفتن کنترل صبر می‌کنیم.
    if (!activeWorker()) await waitForController(5000).catch(() => {});
    const worker = activeWorker();
    if (!worker) throw Error('no_worker');
    let missing = validate(await workerMessage('OFFLINE_STATUS', 5000, worker));
    if (missing.length) missing = validate(await workerMessage('OFFLINE_REPAIR', 60000, worker));
    if (missing.length) throw Error('incomplete');
    setCacheStatus(t('فایل‌های آفلاین آماده‌اند.', 'Offline files are ready.'));
    toast(t('فایل‌های آفلاین آماده‌اند. برای اطمینان اینترنت را قطع و برنامه را از آیکون باز کنید.','Offline files are ready. Disconnect and reopen from the icon to verify.'), 'success');
    return true;
  } catch (error) {
    reportError(error);
    return false;
  } finally {
    if (button) button.disabled = false;
  }
};

window.lpTestOffline = async () => {
  if (desktop) {
    toast(t('در نسخهٔ دسکتاپ همهٔ فایل‌ها روی دستگاه هستند؛ برنامه همیشه آفلاین کار می‌کند.', 'In the desktop build all files are on this device; the app always works offline.'), 'success');
    return true;
  }
  try {
    const missing = validate(await workerMessage('OFFLINE_STATUS'));
    if (missing.length) {
      setCacheStatus(t('کش آفلاین ناقص است.', 'Offline cache is incomplete.'));
      toast(t('فایل‌های آفلاین ناقص‌اند؛ با اینترنت متصل «ذخیره آفلاین» را بزنید.', 'Offline files are missing; connect and select Save offline.'), 'error');
      return false;
    }
    setCacheStatus(t('فایل‌های آفلاین آماده‌اند.', 'Offline files are ready.'));
    toast(t('فایل‌های لازم در کش هستند؛ آزمون واقعی: اینترنت را قطع و از آیکون باز کنید.','Required files are cached; for a real test disconnect and reopen from the icon.'), 'success');
    return true;
  } catch (error) { reportError(error); return false; }
};

function updateInstall() {
  if (desktop) return;
  const install = document.getElementById('install-offline');
  const status = document.getElementById('install-status');
  if (install) install.hidden = standalone();
  if (status) {
    status.textContent = standalone()
      ? t('برنامه در حالت نصب‌شده باز است.', 'The app is running installed.')
      : t('برنامه در حالت مرورگر باز است؛ از راهنمای نصب استفاده کنید.', 'The app is running in the browser; see the installation guide.');
  }
}

window.lpCanInstall = () => !desktop && !standalone() && canInstall();

window.lpTriggerInstall = async () => {
  const guide = document.getElementById('install-guide');
  if (desktop || standalone()) return;
  if (!canInstall()) {
    guide?.scrollIntoView({ block: 'nearest' });
    toast(t('از راهنمای نصب زیر استفاده کنید.','Use the installation guide below.'), 'info');
    return;
  }
  const ok = await promptInstall();
  toast(ok ? t('درخواست نصب پذیرفته شد.','Install request accepted.') : t('نصب انجام نشد.','Installation was not completed.'), ok ? 'success' : 'info');
  updateInstall();
};

function bindWebButtons() {
  const save = document.getElementById('save-offline');
  const test = document.getElementById('test-offline');
  const install = document.getElementById('install-offline');
  if (save) save.onclick = () => window.lpEnsureOfflineReady();
  if (test) test.onclick = () => window.lpTestOffline();
  if (install) install.onclick = () => window.lpTriggerInstall();
  onInstallAvailable(updateInstall);
  window.addEventListener('appinstalled', updateInstall);
  updateInstall();
  ensurePersist(true);
}

if (desktop) {
  // هیچ دکمه‌ای برای ذخیره/تست/نصب وجود ندارد؛ پس هیچ خطایی هم ممکن نیست.
  window.lpCanInstall = () => false;
} else {
  // پشتیبان برای حالتی که سرویس‌ورکر بعد از بارگذاری کنترل را بگیرد.
  window.addEventListener('pageshow', () => { if (!desktop) refreshCacheStatus(); });
}

// کارت آخر ساخته می‌شود تا همهٔ توابع/دکمه‌ها آماده باشند (ترتیب import مهم است).
renderOfflineCard();
