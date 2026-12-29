import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMealAvailability } from '../shared/mealSchedule.js';
import {
  addHoliday,
  clearFeedbackRecordsForTest,
  getAvailabilitySnapshot,
  getFeedbackRecordsForTest,
  redeemMealRequest,
  removeHoliday,
  submitFeedbackRequest
} from '../shared/backendStore.js';

function istDate(isoWithoutOffset) {
  return new Date(`${isoWithoutOffset}+05:30`);
}

test('Working day (Monday 2026-12-28) Breakfast: 7:30 AM - 9:30 AM (start-inclusive, end-exclusive)', () => {
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T07:29:00')).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T07:30:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T08:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T09:29:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-28T09:30:00')).available, false);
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
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T07:59:00')).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T08:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T09:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T10:00:00')).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-27T11:00:00')).available, false);

  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:00:00')).available, false);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:30:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T13:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T15:00:00')).available, false);

  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-27T20:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-27T21:30:00')).available, false);
});

test('Configured Holiday (Monday 2026-01-26) uses holiday timings, and Sunday+Holiday applies once', () => {
  const holidays = ['2026-01-26', '2026-12-27'];

  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-01-26T07:45:00'), holidays).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-01-26T08:00:00'), holidays).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-01-26T12:00:00'), holidays).available, false);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-01-26T12:30:00'), holidays).available, true);

  const res = evaluateMealAvailability('Breakfast', istDate('2026-12-27T09:00:00'), holidays);
  assert.equal(res.available, true);
  assert.equal(res.dayType, 'sunday_holiday');
});

test('Unlimited repeated scans allowed during valid meal timings for Breakfast, Lunch, and Dinner', async () => {
  const mealTimes = [
    ['Breakfast', istDate('2026-12-28T08:00:00')],
    ['Lunch', istDate('2026-12-28T12:30:00')],
    ['Dinner', istDate('2026-12-28T20:00:00')]
  ];

  for (const [meal, now] of mealTimes) {
    for (let i = 1; i <= 10; i += 1) {
      const res = await redeemMealRequest({
        studentId: '12302886',
        meal,
        qrPayload: JSON.stringify({ mess: 'Mess-1 BH-1', seq: i }),
        now
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.approved, true);
      assert.equal(res.body.expiresInSeconds, 30);
      assert.match(res.body.code, /^\d{8}$/);
      assert.equal(res.body.scanCount, undefined);
    }
  }

  const snap = await getAvailabilitySnapshot(istDate('2026-12-28T08:00:00'));
  assert.equal(snap.meals.Breakfast.scanCount, undefined);
  assert.equal(snap.meals.Breakfast.limitReached, undefined);
});

test('Backend enforces invalid QR rejection, holiday calendar, and expiration boundary', async () => {
  const badQr = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'x',
    now: istDate('2026-12-28T08:15:00')
  });
  assert.equal(badQr.statusCode, 400);

  addHoliday({ date: '2026-12-29', name: 'Special Holiday' });
  const holidayBlocked = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-1-QR',
    now: istDate('2026-12-29T07:45:00')
  });
  assert.equal(holidayBlocked.statusCode, 403);

  removeHoliday('2026-12-29');
  const exactClose = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Lunch',
    qrPayload: 'MESS-1-QR',
    now: istDate('2026-12-28T15:00:00')
  });
  assert.equal(exactClose.statusCode, 403);
  assert.equal(exactClose.body.approved, false);
  assert.equal(exactClose.body.qrToken, undefined);
  assert.equal(exactClose.body.code, 'MEAL_UNAVAILABLE');
  assert.equal(
    exactClose.body.message,
    'Dear Student, Your selected meal is not available at this time. Please scan during the permitted meal timings.'
  );
});

test('All 10 required timing & mess-allocation scenarios', async () => {
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-29T07:36:00')).available, false);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-29T08:00:00')).available, true);
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-29T09:30:00')).available, false);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-29T11:30:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:00:00')).available, false);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:30:00')).available, true);
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-29T15:00:00')).available, false);
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-29T19:30:00')).available, true);

  const wrongMess = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: JSON.stringify({ mess: 'Mess-2 BH-2' }),
    now: istDate('2026-12-29T08:00:00')
  });
  assert.equal(wrongMess.statusCode, 403);
  assert.equal(wrongMess.body.approved, false);
  assert.equal(wrongMess.body.code, 'MESS_NOT_ALLOCATED');
  assert.equal(
    wrongMess.body.message,
    'Dear Student, This mess is not allocated to you. Please report to your concerned Hostel Warden.'
  );

  const rightMess = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: JSON.stringify({ mess: 'Mess-1 BH-1' }),
    now: istDate('2026-12-29T08:00:00')
  });
  assert.equal(rightMess.statusCode, 200);
  assert.equal(rightMess.body.approved, true);
});

test('Feedback backend validation rejects empty/invalid submissions and stores valid feedback', async () => {
  clearFeedbackRecordsForTest();

  // Missing star rating (0)
  const noRating = await submitFeedbackRequest({
    studentId: '12302886',
    meal: 'Lunch',
    rating: 0,
    criteria: ['Food was tasty']
  });
  assert.equal(noRating.statusCode, 400);
  assert.equal(noRating.body.ok, false);

  // Missing meal type
  const noMeal = await submitFeedbackRequest({
    studentId: '12302886',
    meal: '',
    rating: 5,
    criteria: ['On-time serving']
  });
  assert.equal(noMeal.statusCode, 400);

  // Valid submission with Tea and multiple criteria
  const valid = await submitFeedbackRequest({
    studentId: '12302886',
    meal: 'Tea',
    rating: 4,
    criteria: ['Overall excellent service', 'Neat & hygienic', 'Food was tasty'],
    now: istDate('2026-12-29T17:00:00')
  });
  assert.equal(valid.statusCode, 200);
  assert.equal(valid.body.ok, true);
  assert.equal(valid.body.feedback.studentId, '12302886');
  assert.equal(valid.body.feedback.meal, 'Tea');
  assert.equal(valid.body.feedback.rating, 4);
  assert.deepEqual(valid.body.feedback.criteria, [
    'Overall excellent service',
    'Neat & hygienic',
    'Food was tasty'
  ]);

  const saved = getFeedbackRecordsForTest();
  assert.equal(saved.length, 1);
});
