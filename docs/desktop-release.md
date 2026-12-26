# انتشار دسکتاپ ویندوز (EXE با Electron)

این پروژه همان وب‌اپ/PWA قبلی است. برای ویندوز فقط یک **لایهٔ پوسته** اضافه شده و
هیچ فایلی از برنامهٔ وب تغییر نکرده است: همان `dist/` (خروجی
`scripts/stage-web.mjs`) داخل پنجرهٔ Electron سرو می‌شود.

## معماری در یک نگاه

| فایل | نقش |
|------|-----|
| `electron/main.js` | پنجره، tray، `app://` protocol، اعلان از main، آپدیت، IPC |
| `electron/preload.cjs` | پل امن (`contextBridge`) — فقط ۷ متد مشخص |
| `electron/updater.js` | اتصال electron-updater به ماشین حالت (watchdog ۹۰ ثانیه) |
| `electron/lib/update-state.js` | ماشین حالت خالص آپدیت (بدون Electron، تست‌پذیر) |
| `electron/lib/release.js` | قاعدهٔ واحد نسخه/تگ/نام فایل/لینک |
| `electron/lib/protocol.js` | نگاشت `app://testyar/...` به فایل‌های `dist/` با گارد مسیر |
| `electron/notifications.js` | اعلان با `Notification` الکترون (نه اعلان وب) |
| `electron/ipc.js` | کانال‌های IPC و اعتبارسنجی `openExternal` |
| `js/desktop-shell.js` | کارت تنظیمات + موتور یادآور در رندرر (در مرورگر بی‌اثر) |
| `electron-builder.yml` | بیلد NSIS + فید آپدیت GitHub |

### چرا `app://` و نه `file://`

برنامه همه‌اش ماژول ES است؛ از `file://` مرورگر ماژول‌ها را با CORS رد می‌کند
(origin برابر `null`) و صفحه سفید می‌ماند. `app://testyar/` مبدأ پایدار و امن
می‌دهد، پس `localStorage` هم بین اجراها نمی‌پرد (همان داده‌های آزمون).

> نکته: در پوستهٔ دسکتاپ عمداً `allowServiceWorkers: false` است. فایل‌ها محلی‌اند و
> یک سرویس‌ورکر می‌تواند نسخهٔ کش‌شدهٔ قدیمی را روی نسخهٔ نصب‌شده سوار کند.
> مسیر وب/PWA مثل قبل سرویس‌ورکر کامل دارد.

## رفتار tray

- بستن پنجره (X) = **پنهان‌شدن در tray**؛ برنامه نمی‌بندد تا تایمر آزمون و
  یادآور پایان آزمون زنده بمانند.
- خروج واقعی فقط از منوی tray → «خروج».
- `win.webContents.setBackgroundThrottling(false)` تا تایمرها در پس‌زمینه کند نشوند.
- اجرای دوم برنامه پنجرهٔ همان اجرای اول را جلو می‌آورد (`requestSingleInstanceLock`).

## قاعدهٔ واحد نسخه (باگ ۴۰۴ برنگردد)

| مورد | قاعده | مثال |
|------|-------|------|
| تگ ریلیز | `v` + نسخهٔ کامل | `v4.4.0` |
| نام فایل | `TestYar-Setup-<نسخهٔ کامل>.exe` | `TestYar-Setup-4.4.0.exe` |
| لینک | `/releases/download/<تگ>/<نام فایل>` | `.../download/v4.4.0/TestYar-Setup-4.4.0.exe` |

هر سه جا از یک قاعده پیروی می‌کنند: `electron/lib/release.js`،
`electron-builder.yml` (`artifactName`) و `update-manifest.json`.
`tests/desktop.test.js` هم‌خوانی این سه و نبود `v4.4.0.0/` را تضمین می‌کند.

## به‌روزرسانی داخل برنامه

هفت وضعیت: `idle`، `checking`، `available`، `downloading`، `ready`، `error`، `dl-failed`.

- **نسخه جدید موجود است** → متن + دکمهٔ «دانلود نسخه جدید» (باز کردن لینک در مرورگر)
  و دکمهٔ «آپدیت مستقیم و کم‌حجم» (دانلود با خود برنامه از فید `latest.yml`).
- `autoDownload = false` است؛ هیچ دانلودی بدون کلیک کاربر شروع نمی‌شود.
- **watchdog**: اگر ۹۰ ثانیه هیچ پیشرفتی ثبت نشود → `dl-failed` با پیام روشن و
  دکمهٔ دانلود دستی. (electron-updater خودش تشخیص stall ندارد.)
- بعد از پایان دانلود → `ready` و دکمهٔ «نصب و راه‌اندازی مجدد» (`quitAndInstall`).
- در نسخهٔ توسعه (`npm run electron:dev`) وضعیت صادقانه «پشتیبانی نمی‌شود» است،
  چون `app-update.yml` فقط در بستهٔ نصب‌شده وجود دارد.

### اجرای آپدیت

`electron-updater` با provider گیت‌هاب و فایل `latest.yml` همان Release.
**اگر `latest.yml` در Release نباشد، آپدیت مستقیم روی ۰٪ می‌ماند** — به همین دلیل
CI نبود آن را خطا می‌داند (`فایل لازم بیلد پیدا نشد`) و آن را همراه exe و blockmap
آپلود می‌کند.

## اعلان‌ها

اعلان از **main process** با `new Notification()` الکترون زده می‌شود
(`app.setAppUserModelId('com.karoangus.testyar')` برای هویت اعلان ویندوز).
رندرر اول `nativeNotify` را می‌خواهد و اگر نشد به اعلان وب برمی‌گردد.
دکمهٔ «ارسال اعلان آزمایشی» در تنظیمات ← «اعلان ویندوز» هست.

## CI

`.github/workflows/build-releases.yml`:

1. `test` → `npm test` + `npm run check`
2. `version` → اگر Release تگ `v<version>` وجود داشته باشد، بیلد رد می‌شود
   (`workflow_dispatch` با `force` اجباری می‌شود).
3. `desktop` (windows-latest): `npm ci` → `node scripts/stage-web.mjs` →
   `npx electron-builder --win nsis --publish never` → کپی `exe` و `blockmap` و
   `latest.yml` در `out/desktop/` → آپلود artifact.
4. `release`: APK + EXE + blockmap + `latest.yml` در یک Release.

## بیلد محلی

```bash
npm ci
npm run electron:dev     # اجرای محلی (نیازمند دانلود باینری Electron)
npm run electron:build   # ساخت TestYar-Setup-<version>.exe در out/electron
```

## محدودیت‌های صادقانه

- **امضای کد (Code Signing) وجود ندارد**؛ ویندوز SmartScreen ممکن است هشدار بدهد
  («More info ← Run anyway»). آپدیت مستقیم با هش صلح‌آمیز `latest.yml` کار می‌کند
  ولی هشدار SmartScreen برای فایل نصب‌کننده باقی می‌ماند.
- تست‌های این رپو منطق و پیکربندی را می‌سنجند؛ **نمایش واقعی اعلان/نصب‌کننده روی
  ویندوز باید یک‌بار روی دستگاه واقعی تست شود** (sandbox پروژه Electron را اجرا
  نمی‌کند).
- نسخه‌های قدیمی‌تر از ۴.۴.۰ فایل `latest.yml` ندارند؛ آپدیت مستقیم فقط از نسخه‌ای
  کار می‌کند که فایل‌های آپدیت را داشته باشد. برای اولین بار، نصب‌کنندهٔ کامل را
  دستی دانلود کنید.
