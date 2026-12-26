// ── قاعدهٔ واحد نسخه و لینک انتشار — تنها منبع حقیقت ─────────────────────────
// باگی که این فایل جلوی آن را می‌گیرد (باگ #۲ گزارش کاربر):
//   نسخهٔ کامل (4.4.0) با تگ ریلیز (v4.4) قاطی می‌شد و لینک
//   «دانلود نسخه جدید» 404 می‌داد.
//
// قاعدهٔ قطعی این پروژه (هیچ استثنایی ندارد):
//   • تگ ریلیز (release tag) = `v` + نسخهٔ کامل  →  v4.4.0
//   • نام فایل نصب‌کننده        = TestYar-Setup-<نسخهٔ کامل>.exe  →  TestYar-Setup-4.4.0.exe
//   • لینک دانلود              = .../releases/download/<تگ>/<نام فایل>
// پس لینک هرگز `v4.4.0.0` یا `v4.4/…4.4.0.exe` نمی‌شود.
// همین قاعده در electron-builder.yml (artifactName) و update-manifest.json
// تکرار شده است و tests/desktop.test.js هم‌خوانی هر سه را تضمین می‌کند.

export const APP_ID = 'com.karoangus.testyar';
export const PRODUCT_NAME = 'TestYar';
export const PRODUCT_NAME_FA = 'تست‌یار';
export const OWNER = 'karoangus';
export const REPO = 'Test-yar';

/** طرح آدرس داخلی برنامه (به‌جای file:// که ماژول‌های ES و localStorage را می‌شکند). */
export const APP_SCHEME = 'app';
export const APP_HOST = 'testyar';
export const APP_ENTRY_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;

export const RELEASES_LATEST_URL = `https://github.com/${OWNER}/${REPO}/releases/latest`;

/** میزبان‌های مجاز برای openExternal — هر چیز دیگر مسدود می‌شود. */
export const ALLOWED_EXTERNAL_HOSTS = Object.freeze(['github.com', 'objects.githubusercontent.com', 'karoangus.github.io']);

/**
 * نسخه را به شکل x.y.z نرمال می‌کند (v ابتدایی حذف می‌شود).
 * نسخهٔ نامعتبر خطا می‌دهد تا هرگز لینک خراب ساخته نشود.
 */
export function normalizeVersion(value) {
  const text = String(value ?? '').trim();
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (!match) throw new Error(`نسخهٔ نامعتبر: ${value}`);
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
}

/** تگ ریلیز: v + نسخهٔ کامل */
export function releaseTag(version) {
  return `v${normalizeVersion(version)}`;
}

/** نام فایل نصب‌کننده — باید با artifactName در electron-builder.yml یکی باشد. */
export function installerFileName(version) {
  return `${PRODUCT_NAME}-Setup-${normalizeVersion(version)}.exe`;
}

export function blockmapFileName(version) {
  return `${installerFileName(version)}.blockmap`;
}

/** لینک دانلود مستقیم همان تگِ درست (بدون هیچ تغییری در شمارهٔ نسخه). */
export function assetUrlForVersion(version, fileName = installerFileName(version)) {
  return `https://github.com/${OWNER}/${REPO}/releases/download/${releaseTag(version)}/${encodeURIComponent(fileName)}`;
}

export function installerUrl(version) {
  return assetUrlForVersion(version, installerFileName(version));
}

/** مقایسهٔ نسخه‌ها: ۱ (a بزرگ‌تر)، −۱، ۰ */
export function compareVersions(a, b) {
  const pa = String(a ?? '').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const pb = String(b ?? '').split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(remote, current) {
  try {
    return compareVersions(remote, current) > 0;
  } catch {
    return false;
  }
}

/** فقط https و میزبان‌های مجاز؛ هر چیز دیگر (javascript:, file:, http:) رد می‌شود. */
export function isAllowedExternalUrl(value) {
  try {
    const url = new URL(String(value ?? ''));
    if (url.protocol !== 'https:') return false;
    return ALLOWED_EXTERNAL_HOSTS.includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}
