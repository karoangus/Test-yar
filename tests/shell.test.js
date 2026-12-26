// تست‌های پوستهٔ بومی: تشخیص پلتفرم و بلوک به‌روزرسانی APK (اندروید).
//
// یادداشت تغییر (v4.5.0): سیستم اعلان به‌درخواست کاربر کامل حذف شد؛ پس
// تست‌های یادآور پایان آزمون/زمان‌بندی اعلان هم حذف شده‌اند و این فایل فقط
// تشخیص پلتفرم و منطق بررسی به‌روزرسانی را می‌سنجد. کد قبلی برنگردانده شده
// است چون خودِ قابلیت (اعلان) حذف شده، نه اینکه تست با کد ناسازگار باشد.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isDesktopShell, isNativeAndroid } from '../js/platform.js';
import {
  CURRENT_VERSION,
  MANIFEST_URL,
  RELEASES_URL,
  checkForUpdate,
  compareVersions,
  isNewerVersion,
} from '../js/shell-update.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cvMajor, cvMinor] = CURRENT_VERSION.split('.').map(Number);
const NEXT_VERSION = `${cvMajor}.${cvMinor + 1}.0`;
const PREV_VERSION = `${cvMajor}.${cvMinor - 1}.0`;

test('inert in browser: بدون پل Capacitor/Electron همه‌چیز خاموش است', () => {
  assert.equal(isNativeAndroid(null), false);
  assert.equal(isNativeAndroid({}), false);
  assert.equal(isNativeAndroid({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }), false);
  assert.equal(isNativeAndroid({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }), true);
  assert.equal(isNativeAndroid({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } }), false);

  assert.equal(isDesktopShell(null), false);
  assert.equal(isDesktopShell({}), false);
  assert.equal(isDesktopShell({ testyarDesktop: { isDesktop: true } }), true);
  assert.equal(isDesktopShell({ testyarDesktop: {} }), false);
});

test('سیستم اعلان (اندروید و دسکتاپ) حذف شده است', () => {
  assert.equal(existsSync(path.join(ROOT, 'js/shell-notifications.js')), false, 'ماژول اعلان اندروید نباید برگردد');
  assert.equal(existsSync(path.join(ROOT, 'electron/notifications.js')), false, 'ماژول اعلان دسکتاپ نباید برگردد');
});

test('version comparison handles equal, newer and older releases', () => {
  assert.equal(compareVersions(CURRENT_VERSION, CURRENT_VERSION), 0);
  assert.equal(compareVersions(NEXT_VERSION, CURRENT_VERSION), 1);
  assert.equal(compareVersions(PREV_VERSION, CURRENT_VERSION), -1);
  assert.equal(isNewerVersion(NEXT_VERSION, CURRENT_VERSION), true);
  assert.equal(isNewerVersion(CURRENT_VERSION, CURRENT_VERSION), false);
});

test('update check: newer, current and unavailable (offline/national network)', async () => {
  const manifest = (body, ok = true) => async () => ({ ok, json: async () => body });

  const newer = await checkForUpdate({
    currentVersion: CURRENT_VERSION,
    fetchImpl: manifest({ version: NEXT_VERSION, apkUrl: `https://github.com/x/y/releases/download/v${NEXT_VERSION}/testyar-${NEXT_VERSION}.apk`, notes: 'تازه' }),
  });
  assert.equal(newer.status, 'newer');
  assert.equal(newer.version, NEXT_VERSION);

  const current = await checkForUpdate({
    currentVersion: CURRENT_VERSION,
    fetchImpl: manifest({ version: CURRENT_VERSION, apkUrl: 'https://example.com/a.apk' }),
  });
  assert.equal(current.status, 'current');

  const offline = await checkForUpdate({
    fetchImpl: async () => { throw new Error('network blocked'); },
  });
  assert.equal(offline.status, 'unavailable');

  const badShape = await checkForUpdate({
    fetchImpl: manifest({ version: '9.9.9' }),
  });
  assert.equal(badShape.status, 'unavailable');
});

test('آدرس manifest و صفحهٔ انتشارها ثابت و https هستند', () => {
  assert.match(MANIFEST_URL, /^https:\/\/karoangus\.github\.io\/Test-yar\/update-manifest\.json$/);
  assert.match(RELEASES_URL, /^https:\/\/github\.com\/karoangus\/Test-yar\/releases/);
});
