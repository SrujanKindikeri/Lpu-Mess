import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMealAvailability } from '../shared/mealSchedule.js';
import {
  addHoliday,
  clearRedeemedMealsForTest,
  getAvailabilitySnapshot,
  redeemMealRequest,
  removeHoliday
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

test('3-scan limit per meal for Breakfast, Lunch, and Dinner independently + 4th scan rejected', async () => {
  clearRedeemedMealsForTest();

  const mealTimes = [
    ['Breakfast', istDate('2026-12-28T08:00:00')],
    ['Lunch', istDate('2026-12-28T12:30:00')],
    ['Dinner', istDate('2026-12-28T20:00:00')]
  ];

  for (const [meal, now] of mealTimes) {
    // 1st, 2nd, 3rd successful scans
    for (let i = 1; i <= 3; i += 1) {
      const res = await redeemMealRequest({
        studentId: '12302886',
        meal,
        qrPayload: `MESS-QR-${meal}-${i}`,
        now
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.approved, true);
      assert.equal(res.body.scanCount, i);
      assert.equal(res.body.remainingScans, 3 - i);
    }

    // 4th attempt rejected
    const fourth = await redeemMealRequest({
      studentId: '12302886',
      meal,
      qrPayload: `MESS-QR-${meal}-4`,
      now
    });
    assert.equal(fourth.statusCode, 429);
    assert.equal(fourth.body.approved, false);
    assert.equal(fourth.body.code, 'SCAN_LIMIT_REACHED');
    assert.equal(
      fourth.body.message,
      'You have reached the maximum of 3 meal scans for this session.'
    );
  }
});

test('Invalid QR scans do not consume limit, concurrent requests cannot exceed 3, and next day resets counter', async () => {
  clearRedeemedMealsForTest();
  const breakfastTime = istDate('2026-12-28T08:15:00');

  // Invalid QR payload does not consume limit
  const badQr = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'x',
    now: breakfastTime
  });
  assert.equal(badQr.statusCode, 400);

  const snapAfterBad = await getAvailabilitySnapshot(breakfastTime, '12302886');
  assert.equal(snapAfterBad.meals.Breakfast.scanCount, 0);

  // 5 concurrent requests: exactly 3 succeed and 2 are rejected atomically
  const burst = await Promise.all(
    [1, 2, 3, 4, 5].map((n) =>
      redeemMealRequest({
        studentId: '12302886',
        meal: 'Breakfast',
        qrPayload: `BURST-QR-${n}`,
        now: breakfastTime
      })
    )
  );
  const okCount = burst.filter((r) => r.statusCode === 200).length;
  const rejectedCount = burst.filter((r) => r.statusCode === 429).length;
  assert.equal(okCount, 3);
  assert.equal(rejectedCount, 2);

  // Next day (2026-12-29) resets Breakfast counter to 0/3
  const nextDayRes = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'NEXT-DAY-QR',
    now: istDate('2026-12-29T08:00:00')
  });
  assert.equal(nextDayRes.statusCode, 200);
  assert.equal(nextDayRes.body.scanCount, 1);
});

test('Backend enforces holiday calendar and window expiration boundary without issuing qrToken', async () => {
  clearRedeemedMealsForTest();

  addHoliday({ date: '2026-12-29', name: 'Special Holiday' });
  const holidayBlocked = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: 'MESS-QR-002',
    now: istDate('2026-12-29T07:45:00')
  });
  assert.equal(holidayBlocked.statusCode, 403);

  removeHoliday('2026-12-29');
  const exactClose = await redeemMealRequest({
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

test('All 10 required timing & mess-allocation scenarios', async () => {
  clearRedeemedMealsForTest();

  // 1. At 7:36 AM (working day), Lunch is unavailable
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-29T07:36:00')).available, false);
  // 2. At 8:00 AM on a working day, Breakfast is available
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-29T08:00:00')).available, true);
  // 3. At 9:30 AM, Breakfast is unavailable
  assert.equal(evaluateMealAvailability('Breakfast', istDate('2026-12-29T09:30:00')).available, false);
  // 4. At 11:30 AM on a working day, Lunch is available
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-29T11:30:00')).available, true);
  // 5. At 12:00 PM on Sunday, Lunch is unavailable
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:00:00')).available, false);
  // 6. At 12:30 PM on Sunday, Lunch is available
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-27T12:30:00')).available, true);
  // 7. At 3:00 PM, Lunch is unavailable
  assert.equal(evaluateMealAvailability('Lunch', istDate('2026-12-29T15:00:00')).available, false);
  // 8. At 7:30 PM, Dinner is available
  assert.equal(evaluateMealAvailability('Dinner', istDate('2026-12-29T19:30:00')).available, true);

  // 9. Incorrect mess allocation -> MESS_NOT_ALLOCATED without consuming scan count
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

  // Verify wrong mess did not consume any scan allowance
  const snap = await getAvailabilitySnapshot(istDate('2026-12-29T08:00:00'), '12302886');
  assert.equal(snap.meals.Breakfast.scanCount, 0);

  // 10. Correct mess allocation + valid meal timing -> approved
  const rightMess = await redeemMealRequest({
    studentId: '12302886',
    meal: 'Breakfast',
    qrPayload: JSON.stringify({ mess: 'Mess-1 BH-1' }),
    now: istDate('2026-12-29T08:00:00')
  });
  assert.equal(rightMess.statusCode, 200);
  assert.equal(rightMess.body.approved, true);
  assert.equal(rightMess.body.scanCount, 1);
});
