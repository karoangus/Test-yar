// ── فرآیند اصلی (main) اپ دسکتاپ ویندوز — تست‌یار ───────────────────────────
// این لایه فقط «پوسته» است: هیچ فایلی از وب تغییر نمی‌کند و همان dist/
// (خروجی scripts/stage-web.mjs) سرو می‌شود.
//
// تصمیم‌های حیاتی و دلیلشان:
//  • طرح app://testyar/ به‌جای file://  → ماژول‌های ES از file:// به‌خاطر CORS
//    رد می‌شوند و برنامه سفید می‌ماند؛ origin پایدار هم یعنی localStorage
//    بین اجراها نمی‌پرد.
//  • بستن پنجره = پنهان‌شدن در tray → یادآور پایان آزمون و تایمرها زنده می‌مانند.
//  • setBackgroundThrottling(false) → تایمر در پس‌زمینه کند/متوقف نشود.
//  • اعلان از همین‌جا (کلاس Notification الکترون) → اعلان وب در اپ بسته‌شده
//    قابل اعتماد نیست.
//  • app.setAppUserModelId(APP_ID) → هویت اعلان ویندوز و اتصالش به Shortcut.
//  • آپدیت: electron-updater با autoDownload=false + watchdog ۹۰ ثانیه‌ای.

import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  app,
  dialog,
  ipcMain,
  nativeImage,
  protocol,
  shell,
} from 'electron';
import electronUpdater from 'electron-updater';

import {
  APP_HOST,
  APP_ID,
  APP_SCHEME,
  APP_ENTRY_URL,
  PRODUCT_NAME_FA,
  RELEASES_LATEST_URL,
  assetUrlForVersion,
  isAllowedExternalUrl,
} from './lib/release.js';
import { contentTypeFor, resolveAssetPath } from './lib/protocol.js';
import { createNotifier } from './notifications.js';
import { createUpdaterController } from './updater.js';
import { registerIpcHandlers } from './ipc.js';

const { autoUpdater } = electronUpdater;

const DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(DIR, '..');
/** همان خروجی آمادهٔ وب (dist) — هیچ فایلی برای دسکتاپ بازنویسی نمی‌شود. */
const WEB_ROOT = path.join(APP_ROOT, 'dist');

const ICON_CANDIDATES = [
  path.join(WEB_ROOT, 'assets/icons/icon-512.png'),
  path.join(WEB_ROOT, 'assets/icons/icon-192.png'),
  path.join(APP_ROOT, 'assets/icons/icon-512.png'),
  path.join(APP_ROOT, 'assets/icons/icon-192.png'),
];

let mainWindow = null;
let tray = null;
let isQuitting = false;
let updater = null;
let iconCache;
let ipcDisposer = null;

// ── آیکون (از dist خوانده می‌شود تا داخل asar هم کار کند) ────────────────────
function appIcon() {
  if (iconCache !== undefined) return iconCache;
  iconCache = null;
  for (const candidate of ICON_CANDIDATES) {
    try {
      if (!existsSync(candidate)) continue;
      const image = nativeImage.createFromBuffer(readFileSync(candidate));
      if (!image.isEmpty()) {
        iconCache = image;
        break;
      }
    } catch {
      /* نامزد بعدی */
    }
  }
  return iconCache;
}

function trayIcon() {
  const image = appIcon();
  if (!image) return null;
  try {
    return image.resize({ width: 16, height: 16 });
  } catch {
    return image;
  }
}

function safeInstallerUrl(version) {
  try {
    return assetUrlForVersion(version);
  } catch {
    return '';
  }
}

// ── پنجره ───────────────────────────────────────────────────────────────────
function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function broadcastUpdateState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:state', state);
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 840,
    minWidth: 460,
    minHeight: 560,
    show: false,
    title: PRODUCT_NAME_FA,
    backgroundColor: '#0a0f1d',
    autoHideMenuBar: true,
    icon: appIcon() ?? undefined,
    webPreferences: {
      preload: path.join(DIR, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webviewTag: false,
      backgroundThrottling: false,
    },
  });

  // تایمرهای آزمون در پس‌زمینه (tray) کند نشوند.
  mainWindow.webContents.setBackgroundThrottling(false);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // بستن پنجره (X) = پنهان‌شدن در tray؛ خروج فقط از منوی tray.
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    // اگر tray ساخته نشده باشد (مثلاً آیکون در دسترس نبود)، پنهان‌کردن یعنی
    // برنامهٔ گم‌شده؛ در آن حالت بستن پنجره واقعاً برنامه را می‌بندد.
    if (!tray) {
      isQuitting = true;
      return;
    }
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // هر پنجرهٔ تازه/پنجرهٔ بیرونی مسدود؛ فقط لینک‌های مجاز در مرورگر سیستم.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(`${APP_SCHEME}://${APP_HOST}/`)) return;
    event.preventDefault();
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
  });

  // وضعیت فعلی آپدیت پس از هر بار بارگذاری (شامل reload) به رندرر می‌رود.
  mainWindow.webContents.on('did-finish-load', () => {
    if (updater) broadcastUpdateState(updater.getState());
  });

  mainWindow.loadURL(APP_ENTRY_URL);
}

// ── tray ────────────────────────────────────────────────────────────────────
function createTray() {
  const image = trayIcon();
  if (!image) return;
  try {
    tray = new Tray(image);
  } catch (error) {
    console.error('[tray]', error);
    return;
  }
  tray.setToolTip(PRODUCT_NAME_FA);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `نمایش ${PRODUCT_NAME_FA}`, click: () => showMainWindow() },
      {
        label: 'بررسی به‌روزرسانی',
        click: () => {
          showMainWindow();
          updater?.checkForUpdates();
        },
      },
      { type: 'separator' },
      {
        label: 'خروج',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  // دوبار کلیک روی آیکون tray = نمایش پنجره
  tray.on('double-click', () => showMainWindow());
}

// ── سرو فایل‌های dist روی app:// ────────────────────────────────────────────
async function handleAppRequest(request) {
  const notFound = () =>
    new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const filePath = resolveAssetPath(request.url, WEB_ROOT, APP_HOST);
  if (!filePath) return notFound();
  try {
    const data = await readFile(filePath);
    return new Response(data, {
      status: 200,
      headers: {
        'content-type': contentTypeFor(filePath),
        // فایل‌ها محلی‌اند؛ کش HTTP لازم نیست و کش کهنه بعد از آپدیت دردسر می‌سازد.
        'cache-control': 'no-store',
      },
    });
  } catch {
    return notFound();
  }
}

// ── راه‌اندازی ─────────────────────────────────────────────────────────────
async function bootstrap() {
  Menu.setApplicationMenu(null);

  if (!existsSync(path.join(WEB_ROOT, 'index.html'))) {
    dialog.showErrorBox(
      'فایل‌های برنامه پیدا نشد',
      'پوشهٔ dist خالی است. پیش از اجرا «npm run stage» را بزنید تا فایل‌های وب در dist/ آماده شوند.',
    );
    app.quit();
    return;
  }

  protocol.handle(APP_SCHEME, handleAppRequest);

  const notifier = createNotifier({
    Notification,
    getWindow: () => mainWindow,
    getIcon: () => appIcon() ?? undefined,
    isSupported: () => Notification.isSupported(),
    log: (error) => console.error('[notify]', error),
  });

  updater = createUpdaterController({
    autoUpdater,
    currentVersion: app.getVersion(),
    // در نسخهٔ توسعه (بدون نصب‌کننده) electron-updater فید ندارد؛ صادقانه اعلام می‌شود.
    enabled: app.isPackaged,
    onState: (state) => broadcastUpdateState(state),
    log: (error) => console.error('[update]', error),
  });

  createMainWindow();
  createTray();

  ipcDisposer?.();
  ipcDisposer = registerIpcHandlers({
    ipcMain,
    notifier,
    updater,
    getInfo: () => ({
      name: PRODUCT_NAME_FA,
      version: app.getVersion(),
      packaged: app.isPackaged,
      platform: process.platform,
      appId: APP_ID,
      releasesUrl: RELEASES_LATEST_URL,
      installerUrl: safeInstallerUrl(app.getVersion()),
    }),
    openExternal: (url) => shell.openExternal(url),
    isAllowedUrl: isAllowedExternalUrl,
  });

  // بررسی خودکار پس از راه‌اندازی (نه در مسیر سردِ باز شدن پنجره) و هر ۶ ساعت.
  if (app.isPackaged) {
    setTimeout(() => updater?.checkForUpdates(), 10_000);
    setInterval(() => updater?.checkForUpdates(), 6 * 60 * 60_000);
  }
}

// ── چرخهٔ عمر برنامه ───────────────────────────────────────────────────────
app.setAppUserModelId(APP_ID); // هویت اعلان ویندوز

// باید پیش از ready ثبت شود؛ service worker برای اپ محلی لازم نیست و عمداً
// خاموش است تا نسخهٔ کش‌شدهٔ قدیمی روی نسخهٔ نصب‌شده سوار نشود.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      allowServiceWorkers: false,
      stream: true,
    },
  },
]);

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  // اجرای دوم فقط پنجرهٔ اجرای قبلی را جلو می‌آورد (وضعیت و تایمرها یکی می‌مانند).
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());

  app.on('before-quit', () => {
    isQuitting = true;
    updater?.dispose();
  });

  // با بستن پنجره برنامه نمی‌میرد (tray)؛ پس window-all-closed هم برنامه را نمی‌بندد.
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) app.quit();
  });

  app.on('activate', () => showMainWindow());

  app
    .whenReady()
    .then(bootstrap)
    .catch((error) => {
      console.error('[bootstrap]', error);
      dialog.showErrorBox('خطای راه‌اندازی', String(error?.message ?? error));
      app.quit();
    });

  // اعمال تنظیمات updater در سطح ماژول (نه داخل کنترلر) تا رفتار پیش‌فرض مشخص باشد.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
}
