// ── کانال‌های IPC — فهرست بستهٔ قرارداد پل (preload) و main ──────────────────
// هر کانال اینجا ثبت می‌شود؛ preload فقط همین‌ها را expose می‌کند و هرگز
// ipcRenderer کامل را به رندرر نمی‌دهد.

import { isAllowedExternalUrl } from './lib/release.js';

export const IPC = Object.freeze({
  getInfo: 'app:get-info',
  notify: 'notify:show',
  checkUpdate: 'update:check',
  downloadUpdate: 'update:download',
  installUpdate: 'update:install',
  openExternal: 'shell:open-external',
  updateState: 'update:state',
});

/** نام متدهایی که preload روی window.testyarDesktop می‌گذارد (تست استاتیک هم از همین می‌خواند). */
export const BRIDGE_METHODS = Object.freeze([
  'getInfo',
  'nativeNotify',
  'checkUpdate',
  'downloadUpdate',
  'installUpdate',
  'openExternal',
  'onUpdateState',
]);

/**
 * ثبت هندلرها. ipcMain تزریق می‌شود تا در تست با یک شیء تقلبی صدا زده شود.
 * @returns {() => void} پاک‌ساز (برای جلوگیری از ثبت تکراری هنگام reload)
 */
export function registerIpcHandlers(deps) {
  const {
    ipcMain,
    notifier,
    updater,
    getInfo = () => ({}),
    openExternal = async () => {},
    isAllowedUrl = isAllowedExternalUrl,
  } = deps ?? {};

  if (!ipcMain?.handle) throw new Error('ipcMain لازم است');

  const disposers = [];
  const handle = (channel, fn) => {
    ipcMain.handle(channel, fn);
    disposers.push(() => ipcMain.removeHandler?.(channel));
  };

  handle(IPC.getInfo, async () => getInfo());

  handle(IPC.notify, async (_event, payload) => notifier?.show?.(payload) ?? { shown: false, reason: 'no-notifier' });

  handle(IPC.checkUpdate, async () => updater?.checkForUpdates?.() ?? { status: 'error' });

  handle(IPC.downloadUpdate, async () => updater?.downloadUpdate?.() ?? { status: 'error' });

  handle(IPC.installUpdate, async () => updater?.installUpdate?.() ?? { ok: false, reason: 'unavailable' });

  handle(IPC.openExternal, async (_event, url) => {
    // فقط https و میزبان‌های مجاز؛ javascript:/file:/http: مسدود می‌شود.
    if (!isAllowedUrl(url)) return { ok: false, reason: 'blocked' };
    try {
      await openExternal(String(url));
      return { ok: true };
    } catch (message) {
      return { ok: false, reason: 'error', message: String(message?.message ?? message) };
    }
  });

  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* نادیده */
      }
    }
  };
}
