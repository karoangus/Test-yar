// تست‌های پوستهٔ اندروید (Capacitor): منطق خالص یادآور پایان آزمون و بررسی به‌روزرسانی.
// در مرورگر این ماژول‌ها بی‌اثرند؛ اینجا فقط توابع خالصشان در Node آزموده می‌شوند.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GRACE_MS,
  isNativeAndroid,
  notificationIdFor,
  occurrenceKey,
  planExamNotifications,
  readNotifiedKeys,
} from '../js/shell-notifications.js';
import {
  CURRENT_VERSION,
  checkForUpdate,
  compareVersions,
  isNewerVersion,
} from '../js/shell-update.js';

const MIN = 60_000;
// نسخه‌ها نسبی به CURRENT_VERSION ساخته می‌شوند تا بعد از bump هم تست‌ها سبز بمانند.
const [cvMajor, cvMinor, cvPatch] = CURRENT_VERSION.split('.').map(Number);
const NEXT_VERSION = `${cvMajor}.${cvMinor + 1}.0`;
const PREV_VERSION = `${cvMajor}.${cvMinor - 1}.0`;
const T0 = 1_700_000_000_000;

function timedExam({ id = 'exam-1', name = 'آزمون ریاضی', startedAt = T0, durationMinutes = 30, status = 'in_progress', pausedAt = null, pausedTotalMs = 0 } = {}) {
  return { id, name, status, startedAt, durationMinutes, pausedAt, pausedTotalMs };
}

test('inert in browser: without Capacitor bridge the shell stays off', () => {
  assert.equal(isNativeAndroid(null), false);
  assert.equal(isNativeAndroid({}), false);
  assert.equal(isNativeAndroid({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }), false);
  assert.equal(isNativeAndroid({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }), true);
});

test('notification id is stable per occurrence and differs per end time', () => {
  assert.equal(notificationIdFor('a', 100), notificationIdFor('a', 100));
  assert.notEqual(notificationIdFor('a', 100), notificationIdFor('a', 101));
  assert.notEqual(notificationIdFor('a', 100), notificationIdFor('b', 100));
  assert.ok(notificationIdFor('a', 100) > 0);
});

test('future exam end is planned for system scheduling', () => {
  const exam = timedExam();
  const plan = planExamNotifications([exam], T0 + 10 * MIN, { allowGrace: false });
  assert.equal(plan.schedule.length, 1);
  assert.equal(plan.schedule[0].at, T0 + 30 * MIN);
  assert.equal(plan.schedule[0].id, notificationIdFor(exam.id, T0 + 30 * MIN));
  assert.equal(plan.immediate.length, 0);
});

test('15-minute grace: recently ended exam fires late only on init/resume, exactly once', () => {
  const exam = timedExam();
  const now = T0 + 30 * MIN + 7 * MIN; // هفت دقیقه بعد از پایان
  const key = occurrenceKey(exam.id, T0 + 30 * MIN);

  const tick = planExamNotifications([exam], now, { allowGrace: false });
  assert.equal(tick.immediate.length, 0, 'در tick دوره‌ای نباید دوباره زنگ بزند');

  const onOpen = planExamNotifications([exam], now, { allowGrace: true });
  assert.equal(onOpen.immediate.length, 1);
  assert.equal(onOpen.immediate[0].lateMinutes, 7);

  const deduped = planExamNotifications([exam], now + MIN, {
    allowGrace: true,
    notifiedKeys: new Set([key]),
  });
  assert.equal(deduped.immediate.length, 0, 'رخداد dedup شده دوباره زنگ نمی‌زند');

  const delivered = planExamNotifications([exam], now + MIN, {
    allowGrace: true,
    deliveredIds: [notificationIdFor(exam.id, T0 + 30 * MIN)],
  });
  assert.equal(delivered.immediate.length, 0, 'اعلان تحویل‌شده دوباره زنگ نمی‌زند');
});

test('grace window ends after 15 minutes', () => {
  const exam = timedExam();
  const now = T0 + 30 * MIN + GRACE_MS + MIN;
  const plan = planExamNotifications([exam], now, { allowGrace: true });
  assert.equal(plan.immediate.length, 0);
  assert.equal(plan.schedule.length, 0);
});

test('paused, untimed, unstarted and graded exams never schedule', () => {
  const now = T0 + 5 * MIN;
  const cases = [
    timedExam({ id: 'paused', pausedAt: T0 + MIN }),
    timedExam({ id: 'untimed', durationMinutes: null }),
    timedExam({ id: 'not-started', startedAt: null }),
    timedExam({ id: 'graded', status: 'graded' }),
    timedExam({ id: 'created', status: 'created' }),
  ];
  const plan = planExamNotifications(cases, now, { allowGrace: true });
  assert.equal(plan.schedule.length, 0);
  assert.equal(plan.immediate.length, 0);
});

test('pause time shifts the scheduled end', () => {
  const exam = timedExam({ pausedTotalMs: 10 * MIN });
  const plan = planExamNotifications([exam], T0 + MIN, {});
  assert.equal(plan.schedule[0].at, T0 + 40 * MIN);
});

test('notified store reading tolerates missing/corrupt data', () => {
  const fake = (new Map()).set('testyar.shell.notified.v1', JSON.stringify(['a:1', 'b:2']));
  const storage = { getItem: (k) => fake.get(k) ?? null };
  assert.deepEqual([...readNotifiedKeys(storage)].sort(), ['a:1', 'b:2']);
  assert.equal(readNotifiedKeys({ getItem: () => '{broken' }).size, 0);
  assert.equal(readNotifiedKeys({ getItem: () => null }).size, 0);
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
