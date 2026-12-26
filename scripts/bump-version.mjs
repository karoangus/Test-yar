// ── افزایش یکجای شمارهٔ نسخه در همهٔ نقاط تکرار ─────────────────────────────
// استفاده:
//   node scripts/bump-version.mjs           ← افزایش جزئی (minor): 4.2.0 → 4.3.0
//   node scripts/bump-version.mjs patch     ← افزایش وصله‌ای: 4.2.0 → 4.2.1
//   node scripts/bump-version.mjs major     ← افزایش اصلی:   4.2.0 → 5.0.0
//   node scripts/bump-version.mjs 4.4.0     ← نسخهٔ دقیق
// همراه نسخه، versionCode اندروید هم یک واحد زیاد می‌شود (اگر android/ ساخته شده باشد)
// و apkUrl در update-manifest.json با تگ انتشار تازه هماهنگ می‌شود.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
}

function parseVersion(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(text ?? '').trim());
  if (!m) throw new Error(`شمارهٔ نسخهٔ نامعتبر است: ${text}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function nextVersion(current, arg) {
  const [major, minor, patch] = parseVersion(current);
  if (arg == null || arg === '' || arg === 'minor') return `${major}.${minor + 1}.0`;
  if (arg === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (arg === 'major') return `${major + 1}.0.0`;
  parseVersion(arg); // اعتبارسنجی نسخهٔ دقیق
  return arg;
}

const oldVersion = readJson('app-version.json').version;
const newVersion = nextVersion(oldVersion, process.argv[2]);
if (newVersion === oldVersion) {
  console.error(`نسخهٔ جدید (${newVersion}) با نسخهٔ فعلی یکی است؛ تغییری انجام نشد.`);
  process.exit(1);
}

const changed = [];
function replaceInFile(rel, replacer, { required = true } = {}) {
  const abs = path.join(ROOT, rel);
  if (!existsSync(abs)) {
    if (required) console.warn(`⚠ یافت نشد (نادیده گرفته شد): ${rel}`);
    return;
  }
  const before = readFileSync(abs, 'utf8');
  const after = replacer(before);
  if (after !== before) {
    writeFileSync(abs, after);
    changed.push(rel);
  } else if (required) {
    console.warn(`⚠ نسخهٔ ${oldVersion} در این فایل یافت نشد: ${rel}`);
  }
}

const all = (text) => text.split(oldVersion).join(newVersion);

// ۱) package.json — فقط فیلد version (بقیهٔ فایل دست‌نخورده می‌ماند)
replaceInFile('package.json', (text) =>
  text.replace(/"version"\s*:\s*"[^"]+"/, `"version": "${newVersion}"`));

// ۲) app-version.json — مرجع اصلی نسخه
replaceInFile('app-version.json', () => JSON.stringify({ version: newVersion }) + '\n');

// ۳) update-manifest.json — نسخه + لینک APK + لینک نصب‌کنندهٔ ویندوز
// قاعدهٔ واحد (باگ #۲): تگ = v + نسخهٔ کامل، نام فایل = TestYar-Setup-<نسخهٔ کامل>.exe
replaceInFile('update-manifest.json', (text) => {
  let out = all(text);
  out = out.replace(/download\/v[^/"]+\/testyar-[^/"]+?\.apk/g,
    `download/v${newVersion}/testyar-${newVersion}.apk`);
  out = out.replace(/download\/v[^/"]+\/TestYar-Setup-[^/"]+?\.exe/g,
    `download/v${newVersion}/TestYar-Setup-${newVersion}.exe`);
  out = out.replace(/"fileName"\s*:\s*"[^"]*\.exe"/, `"fileName": "TestYar-Setup-${newVersion}.exe"`);
  out = out.replace(/"releasedAt"\s*:\s*"[^"]*"/, `"releasedAt": "${new Date().toISOString().slice(0, 10)}"`);
  return out;
}, { required: false });

// ۴) ارجاع‌های ?v=<نسخه> در index.html و ثابت نسخه در سرویس‌ورکر/اسکریپت‌ها/پوسته
for (const rel of ['index.html', 'sw.js', 'js/offline.js', 'js/shell-update.js', 'js/desktop-shell.js', 'js/drag-scroll.js', 'js/platform.js']) {
  replaceInFile(rel, all, { required: rel !== 'js/shell-update.js' });
}

// ۵) فیکسچرهای نسخه در تست‌ها (نمونه‌های «نسخهٔ متفاوت» مثل 4.1.0 دست نمی‌خورند)
const testsDir = path.join(ROOT, 'tests');
if (existsSync(testsDir)) {
  for (const name of readdirSync(testsDir).filter((n) => n.endsWith('.test.js'))) {
    replaceInFile(path.join('tests', name), all, { required: false });
  }
}

// ۶) نشان نسخه در README (فقط badge؛ شرح‌های تاریخی نسخه‌ها دست‌نخورده می‌مانند)
replaceInFile('README.md', (text) => text.replace(
  new RegExp(`version-${oldVersion.replace(/\./g, '\\.')}-blue`),
  `version-${newVersion}-blue`), { required: false });

// ۶ب) نسخهٔ ریشه در package-lock.json (دو موضع اول: خود lock و packages[""])
replaceInFile('package-lock.json', (text) => text.replace(
  /"name": "test-yar",(\s*)"version": "[^"]+"/g,
  (_m, ws) => `"name": "test-yar",${ws}"version": "${newVersion}"`),
  { required: false });

// ۷) اندروید: versionCode یک واحد زیاد و versionName هم‌نسخه می‌شود
replaceInFile('android/app/build.gradle', (text) => {
  let out = text.replace(/versionCode\s+\d+/, (m) => {
    const n = Number(/\d+/.exec(m)[0]);
    return `versionCode ${n + 1}`;
  });
  out = out.replace(/versionName\s+"[^"]+"/, `versionName "${newVersion}"`);
  return out;
}, { required: false });

console.log(`✔ نسخه ${oldVersion} → ${newVersion}`);
console.log(`فایل‌های تغییرکرده (${changed.length}):`);
for (const rel of changed) console.log(` - ${rel}`);
