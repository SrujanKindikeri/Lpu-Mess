import crypto from 'node:crypto';
import holidayConfig from './holidays.json' with { type: 'json' };
import { evaluateMealAvailability, evaluateAllMeals, getIstDateParts, VALID_MEALS } from './mealSchedule.js';

const runtimeHolidays = new Map();
const redeemedMeals = new Set();

function loadInitialHolidays() {
  if (runtimeHolidays.size > 0) return;

  for (const item of holidayConfig?.holidays || []) {
    if (item?.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      runtimeHolidays.set(item.date, { date: item.date, name: item.name || 'Institution Holiday' });
    }
  }

  const envDates = (process.env.MESS_HOLIDAYS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));

  for (const date of envDates) {
    if (!runtimeHolidays.has(date)) {
      runtimeHolidays.set(date, { date, name: 'Configured Holiday' });
    }
  }
}

export function getHolidays() {
  loadInitialHolidays();
  return Array.from(runtimeHolidays.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function addHoliday({ date, name }) {
  loadInitialHolidays();
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    throw new Error('Holiday date must be in YYYY-MM-DD format.');
  }
  const cleanDate = date.trim();
  const entry = {
    date: cleanDate,
    name: typeof name === 'string' && name.trim() ? name.trim() : 'Institution Holiday'
  };
  runtimeHolidays.set(cleanDate, entry);
  return entry;
}

export function removeHoliday(date) {
  loadInitialHolidays();
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    throw new Error('Holiday date must be in YYYY-MM-DD format.');
  }
  return runtimeHolidays.delete(date.trim());
}

export function getAvailabilitySnapshot(now = new Date()) {
  const holidays = getHolidays();
  const ist = getIstDateParts(now);
  return {
    timezone: 'Asia/Kolkata',
    dateIst: ist.dateIst,
    weekday: ist.weekday,
    isSunday: ist.isSunday,
    holidays,
    meals: evaluateAllMeals(now, holidays)
  };
}

/**
 * Pure server-side meal redemption handler (used by Vercel API and unit tests).
 */
export function redeemMealRequest({ studentId, meal, qrPayload, now = new Date(), skipDuplicateCheck = false }) {
  const cleanStudentId = typeof studentId === 'string' ? studentId.trim() : '';
  const cleanMeal = typeof meal === 'string' ? meal.trim() : '';
  const cleanQr = typeof qrPayload === 'string' ? qrPayload.trim() : '';

  if (!cleanStudentId || !VALID_MEALS.includes(cleanMeal) || !cleanQr) {
    return {
      statusCode: 400,
      body: {
        approved: false,
        code: 'INVALID_REQUEST',
        message: 'Student ID, valid meal, and QR payload are required.'
      }
    };
  }

  const holidays = getHolidays();
  const availability = evaluateMealAvailability(cleanMeal, now, holidays);

  if (!availability.available) {
    return {
      statusCode: 403,
      body: {
        approved: false,
        code: 'MEAL_UNAVAILABLE',
        message: availability.message,
        nextAvailableText: availability.nextAvailableText,
        availability
      }
    };
  }

  const redemptionKey = `${cleanStudentId}:${availability.dateIst}:${cleanMeal}`;
  if (!skipDuplicateCheck && redeemedMeals.has(redemptionKey)) {
    return {
      statusCode: 409,
      body: {
        approved: false,
        code: 'ALREADY_REDEEMED',
        message: `${cleanMeal} has already been redeemed for today (${availability.dateIst}).`
      }
    };
  }

  if (!skipDuplicateCheck) {
    redeemedMeals.add(redemptionKey);
  }

  const verificationCode = String(crypto.randomInt(10000000, 99999999));
  const nonce = crypto.randomBytes(8).toString('hex');
  const qrToken = JSON.stringify({
    v: 1,
    meal: cleanMeal.toUpperCase(),
    date: availability.dateIst,
    auth: verificationCode,
    nonce
  });

  return {
    statusCode: 200,
    body: {
      approved: true,
      status: 'APPROVED',
      meal: cleanMeal,
      code: verificationCode,
      qrToken,
      expiresInSeconds: 30,
      dateIst: availability.dateIst,
      availability
    }
  };
}

export function clearRedeemedMealsForTest() {
  redeemedMeals.clear();
}
