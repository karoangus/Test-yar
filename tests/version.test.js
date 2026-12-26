// نگهبان هم‌خوانی نسخه — درخواست صریح: نسخهٔ کش سرویس‌ورکر و یادداشت
// changelog در README باید یکی باشند (وگرنه کاربر نصب‌شده آپدیت را نمی‌گیرد).
//
// بررسی‌شده: package.json، app-version.json، sw.js (نسخهٔ کش)، js/offline.js،
// js/shell-update.js، cache-busterهای index.html، update-manifest.json،
// نام نصب‌کنندهٔ ویندوز، نسخهٔ اندروید و آخرین بخش changelog در README.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { installerFileName, releaseTag } from '../electron/lib/release.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const toFa = (text) => String(text).replace(/\d/g, (digit) => FA_DIGITS[Number(digit)]);
const toEn = (text) => String(text).replace(/[۰-۹]/g, (digit) => String(FA_DIGITS.indexOf(digit)));

const version = JSON.parse(read('app-version.json')).version;

test('نسخه در همهٔ نقاط کد یکی است', () => {
  assert.match(version, /^\d+\.\d+\.\d+$/);

  assert.equal(JSON.parse(read('package.json')).version, version, 'package.json');
  assert.equal(JSON.parse(read('update-manifest.json')).version, version, 'update-manifest.json');
  assert.equal(JSON.parse(read('update-manifest.json')).desktop.version, version, 'manifest.desktop');
  assert.equal(JSON.parse(read('manifest.webmanifest')).name.length > 0, true);

  const sw = read('sw.js');
  assert.ok(sw.includes(`const LP_APP_VERSION = '${version}';`), 'نسخهٔ sw.js');
  assert.ok(sw.includes('const CACHE_NAME = `testyar-v${LP_APP_VERSION}`;'), 'نام کش از همان نسخه ساخته شود');
  assert.ok(sw.includes(`testyar-v${version}`) === false, 'نسخه در sw.js دوبار hardcode نشود');
  assert.equal(sw.includes(`LP_APP_VERSION = '${version}'`), true);

  assert.ok(read('js/offline.js').includes(`const LP_APP_VERSION = '${version}';`), 'js/offline.js');
  assert.ok(read('js/shell-update.js').includes(`export const CURRENT_VERSION = '${version}';`), 'js/shell-update.js');

  // cache-busterها در index.html
  const html = read('index.html');
  const busters = [...html.matchAll(/\?v=([0-9.]+)/g)].map((m) => m[1]);
  assert.ok(busters.length >= 8, 'همهٔ ارجاع‌ها cache-buster دارند');
  for (const buster of busters) assert.equal(buster, version, `cache-buster کهنه: ${buster}`);
  assert.equal(html.includes('4.3.0'), false, 'هیچ نسخهٔ قدیمی در index.html نماند');
});

test('فایل نصب‌کننده و تگ انتشار با همان نسخه ساخته می‌شوند', () => {
  const manifest = JSON.parse(read('update-manifest.json'));
  assert.equal(manifest.desktop.fileName, installerFileName(version));
  assert.ok(manifest.desktop.url.includes(`/releases/download/${releaseTag(version)}/`));
  assert.equal(manifest.desktop.url.includes(`${releaseTag(version)}.0/`), false, 'باگ تگ ۴۰۴ برنگشته');
});

test('نسخهٔ اندروید (در صورت وجود پروژهٔ اندروید) هم‌خوان است', () => {
  const gradlePath = path.join(ROOT, 'android/app/build.gradle');
  if (!existsSync(gradlePath)) return;
  const gradle = read('android/app/build.gradle');
  const versionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
  assert.equal(versionName, version, 'versionName اندروید');
  assert.match(gradle, /versionCode\s+\d+/, 'versionCode تعریف شده باشد');
});

test('README: آخرین بخش changelog با نسخهٔ فعلی یکی است و نسخهٔ کش را ذکر می‌کند', () => {
  const readme = read('README.md');
  assert.ok(readme.includes(`version-${version}-blue`), 'نشان نسخه (badge)');

  const headings = [...readme.matchAll(/^## نسخهٔ ([۰-۹.]+) — (.+)$/gm)];
  assert.ok(headings.length > 0, 'بخش‌های changelog پیدا شوند');
  const last = headings.at(-1);
  assert.equal(toEn(last[1]), version, `آخرین بخش changelog باید نسخهٔ ${version} باشد`);

  const sectionStart = last.index;
  const nextHeading = readme.slice(sectionStart + 1).search(/^## /m);
  const section = nextHeading === -1 ? readme.slice(sectionStart) : readme.slice(sectionStart, sectionStart + 1 + nextHeading);
  assert.ok(section.includes(`testyar-v${version}`), `بخش نسخهٔ ${version} باید کش «testyar-v${version}» را ذکر کند`);
  assert.ok(toFa(version).length === version.length);
  assert.ok(section.length > 80, 'بخش changelog نباید خالی/تشریفاتی باشد');
});
