import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMealAvailability } from '../shared/mealSchedule.js';
import {
  addHoliday,
  clearRedeemedMealsForTest,
  redeemMealRequest,
  removeHoliday
} from '../shared/backendStore.js';

function istDate(isoWithoutOffset) {
  return new Date(`${isoWithoutOffset}+05:30`);
}

test('Working day (Monday 2026-12-28) Breakfast: 7:30 AM - 9:30 AM (start-inclusive, end-exclusive)', () => {
  // 7:29 AM -> blocked
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T07:29:00')).available, false);
  // 7:30 AM -> allowed
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T07:30:00')).available, true);
  // 8:00 AM -> allowed
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T08:00:00')).available, true);
  // 9:29 AM -> allowed
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T09:29:00')).available, true);
  // 9:30 AM -> blocked (end-exclusive)
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T09:30:00')).available, false);
  // 10:00 AM -> blocked
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T10:00:00')).available, false);
});

test('Working day (Monday 2026-12-28) Lunch: 11:30 AM - 3:00 PM', () => {
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-28T11:29:00')).available, false);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-28T11:30:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-28T12:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-28T14:59:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-28T15:00:00')).available, false);
});

test('Working day (Saturday 2026-12-26) Dinner: 7:30 PM - 9:30 PM', () => {
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-26T19:29:00')).available, false);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-26T19:30:00')).available, true);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-26T20:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-26T21:29:00')).available, true);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-26T21:30:00')).available, false);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-26T22:00:00')).available, false);
});

test('Sunday (2026-12-27) uses Sunday timings for Breakfast, Lunch, and Dinner', () => {
  // Breakfast 8:00 AM - 10:00 AM
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T07:59:00')).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T08:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T09:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T10:00:00')).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T11:00:00')).available, false);

  // Lunch 12:30 PM - 3:00 PM
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:00:00')).available, false);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:30:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T13:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T15:00:00')).available, false);

  // Dinner 7:30 PM - 9:30 PM
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-27T20:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-27T21:30:00')).available, false);
});

test('Configured Holiday (Monday 2026-01-26) uses holiday timings, and Sunday+Holiday applies once', () => {
  const holidays = ['2026-01-26', '2026-12-27'];

  // Monday holiday: Breakfast 8:00-10:00, Lunch 12:30-3:00
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-01-26T07:45:00'), holidays).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-01-26T08:00:00'), holidays).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-01-26T12:00:00'), holidays).available, false);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-01-26T12:30:00'), holidays).available, true);

  // Sunday + Holiday (2026-12-27): single holiday/Sunday schedule
  const res = evaluateMealAvailability('Breakfast', istDate('2026-12-27T09:00:00'), holidays);
  assert.equal(res.available, true);
  assert.equal(res.dayType, 'sunday_holiday');
});

test('Backend redeemMealRequest enforces timings, holiday calendar, and duplicate prevention', () => {
  clearRedeemedMealsForTest();

  // Blocked outside window (Monday 10:00 AM Breakfast)
  const blocked = redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-QR-001',
    now: istDate('2026-12-28T10:00:00')
  });
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.body.approved, false);
  assert.equal(blocked.body.code, 'MEAL_UNAVAILABLE');

  // Allowed inside window (Monday 8:00 AM Breakfast)
  const allowed = redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-QR-001',
    now: istDate('2026-12-28T08:00:00')
  });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.body.approved, true);
  assert.equal(allowed.body.expiresInSeconds, 30);
  assert.match(allowed.body.code, /^\d{8}$/);

  // Duplicate redemption on same day/meal rejected with 409
  const duplicate = redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-QR-001',
    now: istDate('2026-12-28T08:15:00')
  });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.body.code, 'ALREADY_REDEEMED');

  // Admin holiday add/remove affects backend validation immediately
  addHoliday({ date: '2026-12-29', name: 'Special Holiday' });
  const holidayBlocked = redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-QR-002',
    now: istDate('2026-12-29T07:45:00') // Working day allows 7:30, holiday blocks until 8:00
  });
  assert.equal(holidayBlocked.statusCode, 403);

  removeHoliday('2026-12-29');
  const workingDayAllowed = redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-QR-002',
    now: istDate('2026-12-29T07:45:00')
  });
  assert.equal(workingDayAllowed.statusCode, 200);
});

test('Window expiration boundary (9:29:59 AM allowed -> 9:30:00 AM rejected without code/qrToken)', () => {
  clearRedeemedMealsForTest();
  const justBeforeClose = redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-QR-003',
    now: istDate('2026-12-28T09:29:59')
  });
  assert.equal(justBeforeClose.statusCode, 200);
  assert.equal(justBeforeClose.body.approved, true);

  const exactClose = redeemMealRequest({
    studentId: '12302886',
    meal: 'Lunch',
    qrPayload: 'MESS-QR-004',
    now: istDate('2026-12-28T15:00:00')
  });
  assert.equal(exactClose.statusCode, 403);
  assert.equal(exactClose.body.approved, false);
  assert.equal(exactClose.body.qrToken, undefined);
  assert.equal(exactClose.body.code, 'MEAL_UNAVAILABLE');
});
