// ── تشخیص پلتفرم (خالص و مشترک) ─────────────────────────────────────────────
// اعلان‌ها به‌درخواست کاربر حذف شده‌اند؛ این فایل فقط تشخیص «داخل اپ اندروید»
// را نگه می‌دارد تا پوستهٔ به‌روزرسانی APK در مرورگر کاملاً بی‌اثر بماند.

/** تشخیص پوستهٔ اندروید: فقط وقتی پل Capacitor روی صفحه است. در وب false. */
export function isNativeAndroid(win = typeof window !== 'undefined' ? window : null) {
  try {
    const cap = win?.Capacitor;
    if (!cap) return false;
    if (typeof cap.isNativePlatform === 'function' && !cap.isNativePlatform()) return false;
    if (typeof cap.getPlatform === 'function') return cap.getPlatform() === 'android';
    return false;
  } catch {
    return false;
  }
}

/** تشخیص پوستهٔ دسکتاپ (Electron): فقط وقتی پل preload روی صفحه است. */
export function isDesktopShell(win = typeof window !== 'undefined' ? window : null) {
  try {
    return win?.testyarDesktop?.isDesktop === true;
  } catch {
    return false;
  }
}
