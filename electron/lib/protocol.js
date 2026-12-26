// ── طرح آدرس داخلی app:// (خالص و تست‌پذیر) ─────────────────────────────────
// چرا file:// نه؟
//  • در Chromium، ماژول‌های ES از file:// با CORS رد می‌شوند (origin: null) و
//    کل برنامه (که همه‌اش import ماژولی است) سفید می‌ماند.
//  • origin پایدار لازم است وگرنه localStorage هر اجرا ریست می‌شود.
// پس فایل‌های همان dist/ از طریق app://testyar/ سرو می‌شوند: مبدأ پایدار،
// ماژول ES سالم، localStorage ماندگار و بدون سرور محلی/پورت باز.

import path from 'node:path';

export const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
});

export function contentTypeFor(filePath) {
  return MIME_TYPES[path.extname(String(filePath)).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * تبدیل آدرس app:// به مسیر فایل داخل dist، با گارد عبور از مسیر (path traversal).
 * خروجی null یعنی «۴۰۴ بده» (هرگز فایل بیرون از dist خوانده نمی‌شود).
 */
export function resolveAssetPath(requestUrl, rootDir, host = 'testyar') {
  let url;
  try {
    url = new URL(String(requestUrl));
  } catch {
    return null;
  }
  if (url.protocol !== 'app:' || url.hostname !== host) return null;

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname === '' || pathname === '/') pathname = '/index.html';
  if (pathname.includes('\0')) return null;

  const root = path.resolve(rootDir);
  const resolved = path.resolve(path.join(root, pathname));
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}
