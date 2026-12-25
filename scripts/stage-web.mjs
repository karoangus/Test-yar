// ── آماده‌سازی خروجی وب برای Capacitor (webDir = dist) ──────────────────────
// پروژه build step ندارد و از ریشهٔ رپو سرو می‌شود؛ برای APK همان فایل‌ها را
// بدون هیچ تغییر محتوایی در dist/ می‌چینیم و کد JS پلاگین‌های Capacitor را
// به‌صورت vendor/ کنارشان می‌گذاریم تا در WebView با import نسبی load شوند
// (بدون bundler). در مرورگر/PWA این پوشه اصلاً ساخته/خوانده نمی‌شود.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const WEB_FILES = ['index.html', 'offline.html', 'app-version.json', 'manifest.webmanifest', 'sw.js', 'update-manifest.json'];
const WEB_DIRS = ['assets', 'css', 'js', 'src'];

// پلاگین‌هایی که پوستهٔ اندروید در runtime نیاز دارد (فقط داخل APK load می‌شوند)
const VENDOR_PLUGINS = [
  { name: 'local-notifications', from: 'node_modules/@capacitor/local-notifications/dist/esm' },
  { name: 'app', from: 'node_modules/@capacitor/app/dist/esm' },
  { name: 'browser', from: 'node_modules/@capacitor/browser/dist/esm' },
];
const VENDOR_FILES = ['index.js', 'web.js', 'definitions.js'];

function rewriteCoreImport(file) {
  const src = readFileSync(file, 'utf8');
  // پلاگین‌ها '@capacitor/core' را import می‌کنند؛ در WebView بدون bundler/importmap
  // آن را به فایل vendor محلی تبدیل می‌کنیم.
  const out = src.replace(/(from\s+|import\s*\(\s*)(['"])@capacitor\/core\2/g, '$1$2../capacitor-core.js$2');
  if (out !== src) writeFileSync(file, out);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

for (const file of WEB_FILES) {
  const src = path.join(ROOT, file);
  if (!existsSync(src)) throw new Error(`فایل لازم برای خروجی وب یافت نشد: ${file}`);
  cpSync(src, path.join(DIST, file));
}
for (const dir of WEB_DIRS) {
  cpSync(path.join(ROOT, dir), path.join(DIST, dir), {
    recursive: true,
    filter: (src) => !src.endsWith('.map'),
  });
}

// ── vendor پلاگین‌های Capacitor (فقط در dist؛ هرگز در ریشهٔ وب سرو نمی‌شود) ──
const coreSrc = path.join(ROOT, 'node_modules/@capacitor/core/dist/index.js');
if (!existsSync(coreSrc)) {
  throw new Error('خروجی @capacitor/core یافت نشد؛ اول npm ci اجرا کنید.');
}
mkdirSync(path.join(DIST, 'vendor'), { recursive: true });
cpSync(coreSrc, path.join(DIST, 'vendor/capacitor-core.js'));

for (const plugin of VENDOR_PLUGINS) {
  const srcDir = path.join(ROOT, plugin.from);
  const dstDir = path.join(DIST, 'vendor', plugin.name);
  mkdirSync(dstDir, { recursive: true });
  for (const file of VENDOR_FILES) {
    const src = path.join(srcDir, file);
    if (!existsSync(src)) throw new Error(`فایل پلاگین یافت نشد: ${plugin.from}/${file}`);
    cpSync(src, path.join(dstDir, file));
    if (file.endsWith('.js')) rewriteCoreImport(path.join(dstDir, file));
  }
}

let count = 0;
let bytes = 0;
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else { count++; bytes += statSync(full).size; }
  }
})(DIST);

console.log(`✔ خروجی وب در dist آماده شد: ${count} فایل، ${(bytes / 1024).toFixed(0)} کیلوبایت.`);
