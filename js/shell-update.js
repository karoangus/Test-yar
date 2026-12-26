// ── پوستهٔ اندروید (Capacitor): بررسی به‌روزرسانی APK داخل برنامه ───────────
// قرارداد سخت: در مرورگر/PWA کاملاً بی‌اثر است (همان خط اول برمی‌گردیم).
// فقط داخل APK: هر ۱۵ دقیقه (و با دکمهٔ بررسی) update-manifest.json را از
// همان جایی می‌خواند که وب هاست می‌شود؛ اگر نسخهٔ تازه بود لینک مستقیم APK را
// در مرورگر سیستم باز می‌کند. نصب روی نسخهٔ قبلی با همان کلید امضا داده‌ها را
// حفظ می‌کند. نبود manifest (مثلاً اینترنت ملی) فقط یادآوری مؤدبانه است — کرش نه.

import { isNativeAndroid } from './shell-notifications.js';

export const CURRENT_VERSION = '4.4.0';
export const MANIFEST_URL = 'https://karoangus.github.io/Test-yar/update-manifest.json';
export const RELEASES_URL = 'https://github.com/karoangus/Test-yar/releases/latest';
export const CHECK_INTERVAL_MS = 15 * 60_000;
const SNOOZE_KEY = 'testyar.shell.update.snoozedUntil';
const SNOOZE_MS = 24 * 60 * 60_000;

export function compareVersions(a, b) {
  const pa = String(a ?? '').split('.').map((v) => Number.parseInt(v, 10) || 0);
  const pb = String(b ?? '').split('.').map((v) => Number.parseInt(v, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(remote, current) {
  return compareVersions(remote, current) > 0;
}

function isSnoozed(now = Date.now()) {
  try {
    return Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > now;
  } catch {
    return false;
  }
}

function snooze(now = Date.now()) {
  try { localStorage.setItem(SNOOZE_KEY, String(now + SNOOZE_MS)); } catch { /* ignore */ }
}

/**
 * یک بار بررسی. خروجی:
 *  { status:'newer', version, apkUrl, notes } | { status:'current' } | { status:'unavailable' }
 */
export async function checkForUpdate(options = {}) {
  const fetchImpl = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : null);
  const timeoutMs = options.timeoutMs ?? 8000;
  if (!fetchImpl) return { status: 'unavailable' };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(MANIFEST_URL, {
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res?.ok) throw new Error('manifest http');
    const data = await res.json();
    if (typeof data?.version !== 'string' || !/^https:\/\//.test(String(data.apkUrl ?? ''))) {
      throw new Error('manifest shape');
    }
    const current = options.currentVersion ?? CURRENT_VERSION;
    if (isNewerVersion(data.version, current)) {
      return { status: 'newer', version: data.version, apkUrl: data.apkUrl, notes: typeof data.notes === 'string' ? data.notes : '' };
    }
    return { status: 'current', version: data.version };
  } catch {
    return { status: 'unavailable' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ── بخش اجرایی داخل پوسته (در مرورگر هرگز صدا زده نمی‌شود) ──────────────────

let browserPromise = null;
function loadBrowser() {
  browserPromise ??= (async () => {
    const url = new URL('../vendor/browser/index.js', import.meta.url);
    return (await import(url.href)).Browser;
  })();
  return browserPromise;
}

async function openExternal(url) {
  try {
    const Browser = await loadBrowser();
    if (Browser?.open) { await Browser.open({ url }); return; }
  } catch { /* fallback پایین */ }
  window.open(url, '_blank', 'noopener');
}

function renderUpdateCard() {
  const section = document.getElementById('offline-settings');
  if (!section || document.getElementById('shell-update-card')) return;
  const details = section.querySelector('details') ?? section;
  const card = document.createElement('div');
  card.className = 'shell-card';
  card.id = 'shell-update-card';
  card.innerHTML = `
    <h3>🔄 به‌روزرسانی برنامه</h3>
    <p class="shell-status" id="shell-update-status"></p>
    <div class="offline-actions">
      <button type="button" class="btn btn-ghost" id="shell-update-check">🔍 بررسی به‌روزرسانی</button>
      <button type="button" class="btn btn-primary" id="shell-update-download" hidden>⬇️ دانلود نسخه جدید</button>
      <button type="button" class="btn btn-ghost" id="shell-update-later" hidden>بعداً</button>
      <button type="button" class="btn btn-ghost" id="shell-update-releases">صفحهٔ انتشارها</button>
    </div>
    <p class="shell-status">دانلود فایل کامل APK است؛ نصب روی نسخهٔ قبلی با همان امضا، داده‌های شما را حفظ می‌کند و فقط یک‌بار باید اجازهٔ «نصب از منابع ناشناس» را برای مرورگرتان بدهید.</p>`;
  details.append(card);
}

function setUpdateStatus(text) {
  const el = document.getElementById('shell-update-status');
  if (el) el.textContent = text;
}

async function runCheck({ manual = false } = {}) {
  const current = (typeof window !== 'undefined' && window.LP_APP_VERSION) || CURRENT_VERSION;
  if (!manual && isSnoozed()) return;
  if (manual) setUpdateStatus('در حال بررسی…');
  const result = await checkForUpdate({ currentVersion: current });
  const downloadBtn = document.getElementById('shell-update-download');
  const laterBtn = document.getElementById('shell-update-later');

  if (result.status === 'newer') {
    setUpdateStatus(`🆕 نسخه جدید منتشر شده است: v${result.version}${result.notes ? ` — ${result.notes}` : ''}`);
    if (downloadBtn) {
      downloadBtn.hidden = false;
      downloadBtn.onclick = () => { void openExternal(result.apkUrl); };
    }
    if (laterBtn) {
      laterBtn.hidden = false;
      laterBtn.onclick = () => {
        snooze();
        if (downloadBtn) downloadBtn.hidden = true;
        laterBtn.hidden = true;
        setUpdateStatus('باشه؛ تا ۲۴ ساعت دیگر یادآوری نمی‌کنیم.');
      };
    }
  } else if (result.status === 'current') {
    if (downloadBtn) downloadBtn.hidden = true;
    if (laterBtn) laterBtn.hidden = true;
    setUpdateStatus(`نسخهٔ فعلی (${current}) تازه‌ترین نسخه است.`);
  } else {
    if (downloadBtn) downloadBtn.hidden = true;
    if (laterBtn) laterBtn.hidden = true;
    setUpdateStatus('بررسی به‌روزرسانی ممکن نشد؛ برای آن اینترنت جهانی لازم است. می‌توانید «صفحهٔ انتشارها» را ببینید — برنامه آفلاین کار می‌کند.');
  }
}

async function initShellUpdate() {
  renderUpdateCard();
  document.getElementById('shell-update-check')?.addEventListener('click', () => { void runCheck({ manual: true }); });
  document.getElementById('shell-update-releases')?.addEventListener('click', () => { void openExternal(RELEASES_URL); });

  setTimeout(() => { void runCheck(); }, 4000);
  setInterval(() => { void runCheck(); }, CHECK_INTERVAL_MS);
}

// فقط پوستهٔ اندروید؛ در مرورگر/PWA همان ابتدا برمی‌گردیم.
if (typeof window !== 'undefined' && isNativeAndroid(window)) {
  void initShellUpdate();
}
