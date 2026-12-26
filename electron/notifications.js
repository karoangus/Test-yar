// ── اعلان از main process (الکترون) — نه از رندرر ────────────────────────────
// باگ #۱: اعلان وب/Service Worker در اپ بسته‌شده قابل اعتماد نیست و
// showNotification بدون نمایش چیزی resolve می‌شود. پس اعلان واقعی را
// main process با کلاس Notification الکترون می‌زند و رندرر فقط از طریق
// preload (nativeNotify) آن را می‌خواهد.
//
// این فایل خودِ Electron را import نمی‌کند؛ کلاس Notification تزریق می‌شود،
// پس با یک کلاس تقلبی کامل تست می‌شود (ارسال تکراری، payload خراب، کلیک).

export const MAX_TITLE_LENGTH = 120;
export const MAX_BODY_LENGTH = 600;
export const DEDUPE_WINDOW_MS = 60_000;

/** پاک‌سازی ورودی رندرر؛ null یعنی «نمی‌شود اعلان زد». */
export function sanitizeNotificationPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (!title) return null;
  const body = typeof payload.body === 'string' ? payload.body.trim() : '';
  const tag = typeof payload.tag === 'string' ? payload.tag.trim().slice(0, 80) : '';
  return {
    title: title.slice(0, MAX_TITLE_LENGTH),
    body: body.slice(0, MAX_BODY_LENGTH),
    tag,
    silent: payload.silent === true,
  };
}

/**
 * @param {object} options
 * @param {new (opts: object) => object} options.Notification کلاس اعلان الکترون
 * @param {() => object | null} [options.getWindow] پنجرهٔ اصلی برای نمایش با کلیک
 * @param {() => object | undefined} [options.getIcon] آیکون (NativeImage)
 * @param {() => boolean} [options.isSupported]
 * @param {() => number} [options.now]
 */
export function createNotifier(options = {}) {
  const {
    Notification,
    getWindow = () => null,
    getIcon = () => undefined,
    // پیش‌فرض: همان پرسش واقعی ویندوز؛ در تست می‌توان override کرد.
    isSupported = () =>
      typeof Notification?.isSupported === 'function' ? Notification.isSupported() : true,
    now = () => Date.now(),
    dedupeWindowMs = DEDUPE_WINDOW_MS,
    log = () => {},
  } = options;

  const recent = new Map(); // tag → زمان آخرین نمایش

  function prune(at) {
    for (const [tag, at2] of recent) if (at - at2 > dedupeWindowMs) recent.delete(tag);
  }

  function show(payload) {
    const clean = sanitizeNotificationPayload(payload);
    if (!clean) return { shown: false, reason: 'invalid' };
    if (typeof Notification !== 'function') return { shown: false, reason: 'unsupported' };
    try {
      if (!isSupported()) return { shown: false, reason: 'unsupported' };
    } catch {
      return { shown: false, reason: 'unsupported' };
    }

    const at = now();
    if (clean.tag) {
      prune(at);
      const previous = recent.get(clean.tag);
      // همان رخداد در ۶۰ ثانیهٔ اخیر دوباره اعلان نمی‌شود (ضد اعلان تکراری).
      if (previous !== undefined && at - previous < dedupeWindowMs) {
        return { shown: false, reason: 'duplicate' };
      }
      recent.set(clean.tag, at);
    }

    try {
      const notification = new Notification({
        title: clean.title,
        body: clean.body,
        silent: clean.silent,
        icon: getIcon() ?? undefined,
      });
      notification.on?.('click', () => {
        const win = getWindow();
        if (!win) return;
        try {
          if (win.isMinimized?.()) win.restore();
          win.show?.();
          win.focus?.();
        } catch (error) {
          log(error);
        }
      });
      notification.show();
      return { shown: true, tag: clean.tag };
    } catch (error) {
      log(error);
      return { shown: false, reason: 'error' };
    }
  }

  return { show, recentCount: () => recent.size };
}
