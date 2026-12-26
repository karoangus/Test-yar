// ── صفحهٔ تنظیمات: همهٔ گزینه‌ها یک‌جا ─────────────────────────────────────────
// درخواست کاربر: «آفلاین و اینترنت ملی»، «به‌روزرسانی‌ها»، «پشتیبان‌گیری» و
// «ظاهر» پراکنده بودند. حالا فقط این‌جا هستند و از بقیهٔ صفحه‌ها برداشته شده‌اند.
//
// نکتهٔ پیاده‌سازی: کارت آفلاین و کارت‌های به‌روزرسانی (دسکتاپ/اندروید) توسط
// ماژول‌های پوسته (js/offline.js، js/desktop-shell.js، js/shell-update.js) ساخته
// می‌شوند و مثل قبل داخل `#offline-settings` قرار می‌گیرند. این صفحه آن بخش را
// موقتاً به داخل خودش «منتقل» می‌کند و کارت‌های به‌روزرسانی را از دل آن بیرون
// می‌کشد تا هر بخش، کارت خودش را داشته باشد؛ هنگام خروج همه به جای اولشان
// برمی‌گردند (بدون بازسازی، پس شنونده‌ها و وضعیت‌ها از دست نمی‌روند).

import { h, clearEl } from '../dom.js';
import {
  icon,
  segmented,
  toast,
  confirmDialog,
  downloadTextFile,
  pickTextFile,
  copyToClipboard,
} from '../components.js';
import { formatNumber } from '../../core/format.js';
import { canInstall, onInstallAvailable, promptInstall } from '../pwa.js';
import { PREF, applyTheme, getThemePref, onThemeChange } from '../theme.js';
import { isDesktopShell, isNativeAndroid } from '../../../js/platform.js';

const PARK_ID = 'settings-park';
const OFFLINE_ID = 'offline-settings';
const UPDATE_CARD_IDS = ['shell-desktop-update-card', 'shell-update-card'];
const RELEASES_URL = 'https://github.com/karoangus/Test-yar/releases';

const THEME_OPTIONS = [
  { value: PREF.AUTO, label: 'خودکار' },
  { value: PREF.LIGHT, label: 'روشن' },
  { value: PREF.DARK, label: 'تیره' },
];

export function settingsView({ rootEl, store, navigate }) {
  const container = h('div', { class: 'view settings-view' });
  rootEl.append(container);

  const park = document.getElementById(PARK_ID) ?? document.body;
  const offlineSection = document.getElementById(OFFLINE_ID);
  const updateCards = UPDATE_CARD_IDS.map((id) => document.getElementById(id)).filter(Boolean);
  const unsubTheme = onThemeChange(() => render());
  const unsubInstall = onInstallAvailable(() => render());

  /** میزبان داخلی کارت آفلاین/به‌روزرسانی (فقط وقتی صفحه باز است) */
  let offlineHost = null;
  let updatesHost = null;

  const details = () => offlineSection?.querySelector('details') ?? offlineSection ?? null;

  /** پیش از هر رندر/خروج، ویجت‌های منتقل‌شده را به جای اولشان برمی‌گرداند */
  function parkWidgets() {
    if (!offlineSection) return;
    const host = details();
    for (const card of updateCards) {
      if (host && card.parentElement !== host) host.append(card);
    }
    park.append(offlineSection);
  }

  /** سوارکردن ویجت‌ها داخل بخش‌های همین صفحه */
  function mountWidgets() {
    if (offlineSection && offlineHost) {
      offlineHost.append(offlineSection);
      const box = details();
      if (box) box.open = true; // در تنظیمات همیشه باز و بدون نیاز به کلیک
    }
    if (updatesHost) for (const card of updateCards) updatesHost.append(card);
  }

  // ── پشتیبان‌گیری (از تاریخچه به این‌جا منتقل شد) ───────────────────────────
  async function exportBackup() {
    const text = store.exportBackup();
    const stamp = new Date().toISOString().slice(0, 10);
    const ok = downloadTextFile(`testyar-backup-${stamp}.json`, text);
    if (ok) {
      toast('فایل پشتیبان ساخته شد.', 'success');
      return;
    }
    const copied = await copyToClipboard(text);
    toast(
      copied ? 'متن پشتیبان در کلیپ‌بورد کپی شد.' : 'ساخت پشتیبان ممکن نشد.',
      copied ? 'success' : 'error',
    );
  }

  async function importBackup() {
    const file = await pickTextFile();
    if (!file) return;
    const ok = await confirmDialog({
      title: 'بازگردانی پشتیبان',
      message: `آزمون‌های فایل «${file.name}» به فهرست فعلی اضافه می‌شوند. آزمون‌های تکراری نادیده گرفته می‌شوند و چیزی حذف نمی‌شود.`,
      confirmLabel: 'بازگردانی',
      cancelLabel: 'انصراف',
    });
    if (!ok) return;
    const res = store.importBackup(file.text, { mode: 'merge' });
    if (!res.ok) {
      toast(res.error, 'error');
      return;
    }
    const extra = res.skipped > 0 ? ` (${formatNumber(res.skipped)} تکراری نادیده گرفته شد)` : '';
    toast(`بازگردانی انجام شد: ${formatNumber(res.imported)} آزمون${extra}`, res.imported > 0 ? 'success' : 'info');
  }

  // ── بلوک‌های صفحه ─────────────────────────────────────────────────────────
  function card({ iconName = null, title, subtitle = null, body }) {
    return h(
      'section',
      { class: 'settings-card card' },
      h(
        'div',
        { class: 'settings-card-head' },
        h('h3', { class: 'settings-card-title' }, iconName ? icon(iconName, 18) : null, h('span', null, title)),
        subtitle ? h('p', { class: 'settings-card-sub' }, subtitle) : null,
      ),
      body,
    );
  }

  function appearanceCard() {
    const body = h(
      'div',
      null,
      segmented({
        options: THEME_OPTIONS,
        value: getThemePref(),
        onChange: (value) => applyTheme(value),
        label: 'تم برنامه',
      }),
      h(
        'p',
        { class: 'settings-note' },
        '«خودکار» از تنظیم سیستم‌عامل پیروی می‌کند؛ انتخاب شما روی همین دستگاه ذخیره می‌شود.',
      ),
    );
    return card({ iconName: 'sun', title: 'ظاهر و تم', subtitle: 'روشن، تیره یا هماهنگ با سیستم', body });
  }

  function backupCard() {
    const count = store.all().length;
    const body = h(
      'div',
      null,
      h(
        'div',
        { class: 'settings-actions' },
        h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: exportBackup }, icon('download', 16), ' پشتیبان‌گیری'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: importBackup }, icon('upload', 16), ' بازگردانی پشتیبان'),
      ),
      h(
        'p',
        { class: 'settings-note' },
        `${formatNumber(count)} آزمون روی این دستگاه ذخیره شده است. فایل پشتیبان یک JSON است؛ آن را جای امنی نگه دارید — پاک‌کردن دادهٔ مرورگر یا حذف برنامه بدون پشتیبان، آزمون‌ها را از بین می‌برد.`,
      ),
    );
    return card({ iconName: 'shield', title: 'پشتیبان‌گیری و بازگردانی', subtitle: 'خروجی گرفتن و برگرداندن آزمون‌ها', body });
  }

  function installCard() {
    const desktop = isDesktopShell(window);
    const android = isNativeAndroid(window);
    let installed = false;
    try {
      installed = window.matchMedia?.('(display-mode: standalone)')?.matches === true || window.navigator.standalone === true;
    } catch {
      installed = false;
    }
    const installable = !desktop && !installed && canInstall();

    const body = h('div', null);
    if (desktop) {
      body.append(h('p', { class: 'settings-note' }, 'در نسخهٔ دسکتاپ ویندوز، برنامه از قبل روی همین دستگاه نصب است.'));
    } else if (installed) {
      body.append(h('p', { class: 'settings-note' }, 'برنامه در حالت نصب‌شده باز است؛ آیکون آن روی صفحهٔ اصلی دستگاه است.'));
    } else {
      if (installable) {
        body.append(
          h(
            'div',
            { class: 'settings-actions' },
            h(
              'button',
              {
                class: 'btn btn-primary btn-sm',
                type: 'button',
                onClick: async () => {
                  const ok = await promptInstall();
                  toast(ok ? 'اپلیکیشن نصب شد.' : 'نصب انجام نشد.', ok ? 'success' : 'info');
                },
              },
              icon('download', 16),
              ' نصب برنامه',
            ),
          ),
        );
      }
      body.append(
        h(
          'p',
          { class: 'settings-note' },
          android
            ? 'در اندروید از منوی مرورگر «افزودن به صفحهٔ اصلی» استفاده کنید.'
            : 'برای نصب روی گوشی: در اندروید از منوی مرورگر «نصب برنامه» و در آیفون از Share سپس Add to Home Screen استفاده کنید.',
        ),
      );
    }
    return card({ iconName: 'download', title: 'نصب برنامه', subtitle: 'دسترسی از آیکون، بدون مرورگر', body });
  }

  function offlineCard() {
    offlineHost = h('div', { class: 'settings-widget' });
    return card({
      iconName: 'shield',
      title: 'آفلاین و اینترنت ملی',
      subtitle: 'ذخیرهٔ فایل‌ها، حافظهٔ پایدار و کار بدون اینترنت',
      body: offlineHost,
    });
  }

  function updatesCard() {
    updatesHost = h('div', { class: 'settings-widget settings-updates' });
    const version = String(window.LP_APP_VERSION ?? '');
    const platform = isDesktopShell(window) ? 'نسخهٔ دسکتاپ (ویندوز)' : isNativeAndroid(window) ? 'نسخهٔ اندروید' : 'نسخهٔ وب (PWA)';
    const body = h(
      'div',
      null,
      h(
        'p',
        { class: 'settings-version' },
        h('span', { class: 'chip' }, `نسخهٔ نصب‌شده: ${version || '—'}`),
        h('span', { class: 'chip' }, platform),
      ),
      updatesHost,
      !updateCards.length
        ? h(
            'p',
            { class: 'settings-note' },
            'نسخهٔ وب به‌صورت خودکار به‌روز می‌شود؛ هر بار که برنامه باز شود، فایل‌های تازه در پس‌زمینه ذخیره می‌شوند.',
          )
        : null,
      h(
        'div',
        { class: 'settings-actions' },
        h(
          'a',
          { class: 'btn btn-ghost btn-sm', href: RELEASES_URL, target: '_blank', rel: 'noopener noreferrer' },
          icon('doc', 16),
          ' صفحهٔ انتشارها و تغییرات',
        ),
      ),
    );
    return card({ iconName: 'refresh', title: 'به‌روزرسانی', subtitle: 'نسخهٔ نصب‌شده و دریافت نسخهٔ تازه', body });
  }

  function aboutCard() {
    const version = String(window.LP_APP_VERSION ?? '');
    const body = h(
      'div',
      null,
      h(
        'p',
        { class: 'settings-note' },
        'تست‌یار: ساخت، برگزاری و تصحیح آزمون‌های چهارگزینه‌ای. همهٔ داده‌ها روی همین دستگاه می‌مانند و به هیچ سروری فرستاده نمی‌شوند.',
      ),
      h(
        'div',
        { class: 'settings-actions' },
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/history' }, icon('chart', 16), ' تاریخچهٔ آزمون‌ها'),
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/' }, icon('home', 16), ' بازگشت به خانه'),
      ),
      h('p', { class: 'settings-note' }, `شمارهٔ نسخه: ${version || '—'}`),
    );
    return card({ iconName: 'sparkles', title: 'دربارهٔ تست‌یار', body });
  }

  function render() {
    parkWidgets(); // ویجت‌ها را پیش از پاک‌کردن ویو، به جای اولشان برگردان
    clearEl(container);

    const header = h(
      'header',
      { class: 'page-header settings-header' },
      h('a', { class: 'btn btn-ghost btn-sm', href: '#/' }, icon('chevron', 14), ' بازگشت'),
      h('h2', null, 'تنظیمات'),
      h('span', { class: 'chip settings-version-chip' }, `نسخه ${String(window.LP_APP_VERSION ?? '')}`.trim()),
    );

    const main = h(
      'main',
      { class: 'page settings-page' },
      appearanceCard(),
      backupCard(),
      offlineCard(),
      updatesCard(),
      installCard(),
      aboutCard(),
    );

    container.append(header, main);
    mountWidgets();
    return undefined;
  }

  render();

  return () => {
    unsubTheme();
    unsubInstall();
    parkWidgets();
    container.remove();
  };
}
