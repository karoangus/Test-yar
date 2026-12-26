# انتشار اندروید (APK با Capacitor)

این پروژه همان وب‌اپ/PWA قبلی است؛ داخل پوستهٔ اندروید فقط یک ماژول وابسته به پلتفرم
(`js/shell-update.js`) باقی مانده که در مرورگر کاملاً بی‌اثر است. ماژول اعلان
(`js/shell-notifications.js`) همراه با پلاگین `@capacitor/local-notifications` در v4.5.0
حذف شد. هیچ build step برای خود برنامه اضافه نشده و هیچ قابلیتی جز حذف اعلان تغییر نکرده است.

## معماری در یک نگاه

- `capacitor.config.json` — ‏`appId: com.karoangus.testyar`، ‏`webDir: dist` و
  **`server` خالی/پیش‌فرض**: اپ همیشه از منشأ پایدار `https://localhost` در WebView
  لود می‌شود. هرگز `server.url` با پورت تصادفی ندهید؛ مبدأ متغیر یعنی ریست‌شدن
  `localStorage` (همهٔ داده‌ها) با هر اجرا.
- `scripts/stage-web.mjs` — فایل‌های وب را (بدون تغییر محتوا) در `dist/` می‌چیند و
  کد JS پلاگین‌ها را در `dist/vendor/` می‌گذارد تا بدون bundler با import نسبی لود شوند.
- `npx cap sync android` — خروجی `dist` و پلاگین‌ها را در `android/` همگام می‌کند.

## کلید امضای پایدار (از همان اول، حیاتی)

- فایل‌ها: `release.keystore` (PKCS12، ساخته‌شده با OpenSSL و alias ‏`testyar-release`)
  و `key.properties`. هر دو در `.gitignore` هستند و **هرگز commit نمی‌شوند**.
- جای درست فایل‌ها هنگام بیلد: `key.properties` در ریشهٔ پروژهٔ اندروید (`android/`)
  خوانده می‌شود، ولی `storeFile` داخل آن با `file()` نسبت به ماژول `app`
  (یعنی `android/app/`) resolve می‌شود؛ پس مقدار درست این است: `storeFile=release.keystore`.
- دو سکرت در گیت‌هاب (-base64 تک‌خطی هر فایل):
  `LP_ANDROID_KEYSTORE_B64` و `LP_ANDROID_KEY_PROPS_B64`
  از مسیر: **Settings ← Secrets and variables ← Actions**
  (لینک مستقیم در راهنمای تحویل آمده است.)
- ⚠️ کلید را **خارج از چت** و در جای امن آرشیو کنید. اگر کلید گم یا عوض شود،
  همهٔ کاربرها باید APK را حذف و دوباره نصب کنند و داده‌های روی گوشی پاک می‌شود.
- بدون سکرت‌ها، CI خروجی debug با پسوند `-debug` و هشدار فارسی در Release notes می‌سازد؛
  آن build برای آپدیت کاربران مناسب نیست (حذف نسخهٔ قبلی = پاک‌شدن داده‌ها).

## نسخه‌بندی

شمارهٔ نسخه در چند نقطه تکرار شده است (package.json، app-version.json، sw.js،
js/offline.js، ارجاع‌های `?v=` در index.html، update-manifest.json، تست‌ها و
versionName/versionCode اندروید). برای همه با یک دستور:

```bash
npm run bump                            # 4.4.0 → 4.5.0 و versionCode +۱
npm run bump -- patch                   # 4.4.0 → 4.4.1
```

همین اسکریپت نسخهٔ لینک‌های `update-manifest.json` (هم APK و هم نصب‌کنندهٔ ویندوز)، نسخهٔ کش
سرویس‌ورکر و نسخهٔ اندروید را هم به‌روز می‌کند. بعد: `npm test`، سپس commit و push روی
`main`. workflow خودش انتشار APK و EXE را انجام می‌دهد (راهنمای دسکتاپ:
[desktop-release.md](desktop-release.md)).

## workflow

`.github/workflows/build-releases.yml`: اول تست، بعد job ‏«Version changed؟» (اگر تگ
`v<version>` قبلاً Release شده باشد skip می‌کند؛ با `workflow_dispatch` و ورودی
`force` اجباری می‌شود)، بعد بیلد در `ubuntu-latest` با نصب دستی SDK (بدون
`setup-android`) و Java 21 (Zulu)، و در پایان انتشار GitHub Release با فایل APK.

اعداد SDK در workflow باید با `android/variables.gradle` یکی بمانند
(فعلاً: `platforms;android-36` و `build-tools;36.0.0`).

## بیلد محلی (اختیاری)

```bash
npm ci
npm run cap:sync   # stage + cap sync android
# با Android Studio یا خط فرمان:
cd android && ./gradlew assembleRelease   # نیازمند key.properties و release.keystore در جای درستشان
```

## اعلان‌ها و به‌روزرسانی داخل برنامه

- **اعلان‌ها حذف شده‌اند (v4.5.0):** پلاگین `@capacitor/local-notifications`، مدخل‌های
  gradle آن، مجوز `POST_NOTIFICATIONS` و ماژول `js/shell-notifications.js` برداشته شدند.
  APK هیچ اعلانی نمی‌فرستد و هیچ مجوز اعلانی نمی‌خواهد؛ یادآور پایان آزمون هم در
  دسکتاپ و اندروید وجود ندارد.
- کارت به‌روزرسانی در بخش «به‌روزرسانی» صفحهٔ تنظیمات (`#/settings`)، `update-manifest.json` در ریشهٔ رپو را (از همان
  میزبانی وب) هر ۱۵ دقیقه بررسی می‌کند و لینک مستقیم APK همان Release را در مرورگر
  سیستم باز می‌کند. نصب روی نسخهٔ قبلی با همان امضا، داده‌ها را حفظ می‌کند.
