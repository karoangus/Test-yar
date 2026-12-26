// ── پل امن (preload) — فقط چند متد مشخص، هرگز ipcRenderer کامل ───────────────
// این فایل CommonJS است چون preloadهای sandboxed در Electron فقط CommonJS را
// می‌پذیرند و در حالت sandbox اجازهٔ require فایل‌های محلی را ندارند؛ پس نام
// کانال‌ها اینجا هم آمده است. tests/desktop.test.js هم‌خوانی این فهرست با
// electron/ipc.js را به‌صورت استاتیک بررسی می‌کند.
//
// قرارداد: رندرر («window.testyarDesktop») هیچ‌وقت به ipcRenderer، require،
// process یا fs دسترسی ندارد.

const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = Object.freeze({
  getInfo: 'app:get-info',
  notify: 'notify:show',
  checkUpdate: 'update:check',
  downloadUpdate: 'update:download',
  installUpdate: 'update:install',
  openExternal: 'shell:open-external',
  updateState: 'update:state',
});

/** فقط دادهٔ سادهٔ مجاز از رندرر به main برود (بدون تابع/شیء ناشناس). */
function cleanNotification(payload) {
  if (!payload || typeof payload !== 'object') return { title: '', body: '' };
  return {
    title: typeof payload.title === 'string' ? payload.title.slice(0, 200) : '',
    body: typeof payload.body === 'string' ? payload.body.slice(0, 1200) : '',
    tag: typeof payload.tag === 'string' ? payload.tag.slice(0, 80) : '',
    silent: payload.silent === true,
  };
}

const stateListeners = new Set();

ipcRenderer.on(CHANNELS.updateState, (_event, state) => {
  // وضعیت‌ها در main ساخته می‌شوند؛ اینجا فقط پخش می‌شوند.
  for (const listener of [...stateListeners]) {
    try {
      listener(state);
    } catch {
      /* یک شنوندهٔ خراب بقیه را نمی‌شکند */
    }
  }
});

contextBridge.exposeInMainWorld('testyarDesktop', {
  isDesktop: true,
  platform: 'electron',

  getInfo: () => ipcRenderer.invoke(CHANNELS.getInfo),

  nativeNotify: (payload) => ipcRenderer.invoke(CHANNELS.notify, cleanNotification(payload)),

  checkUpdate: () => ipcRenderer.invoke(CHANNELS.checkUpdate),

  downloadUpdate: () => ipcRenderer.invoke(CHANNELS.downloadUpdate),

  installUpdate: () => ipcRenderer.invoke(CHANNELS.installUpdate),

  openExternal: (url) => ipcRenderer.invoke(CHANNELS.openExternal, String(url ?? '')),

  /** اشتراک در وضعیت به‌روزرسانی؛ تابع لغو اشتراک برمی‌گرداند. */
  onUpdateState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    stateListeners.add(callback);
    return () => stateListeners.delete(callback);
  },
});
