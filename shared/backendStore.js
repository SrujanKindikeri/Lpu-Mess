import crypto from 'node:crypto';
import holidayConfig from './holidays.json' with { type: 'json' };
import { evaluateMealAvailability, evaluateAllMeals, getIstDateParts, VALID_MEALS } from './mealSchedule.js';

const STUDENT_ALLOCATED_MESS = {
  '12302886': 'Mess-1 BH-1'
};

const runtimeHolidays = new Map();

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

function normalizeMessName(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function extractMessFromQr(qrPayload) {
  const trimmed = String(qrPayload || '').trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const candidate = parsed?.mess || parsed?.messName || parsed?.messId;
      if (typeof candidate === 'string' && candidate.trim()) {
        return candidate.trim();
      }
    } catch {
      // Fall through to text matching.
    }
  }
  const match = trimmed.match(/mess[-\s_]*\d+(?:\s*[a-z]{1,4}[-\s_]*\d+)?/i);
  return match ? match[0].trim() : null;
}

export function validateMessAllocation(studentId, qrPayload) {
  const allocatedMess = STUDENT_ALLOCATED_MESS[studentId];
  if (!allocatedMess) {
    return { valid: false, allocatedMess: null, scannedMess: null };
  }
  const scannedMess = extractMessFromQr(qrPayload);
  if (!scannedMess) {
    return { valid: true, allocatedMess, scannedMess: allocatedMess };
  }
  const normAllocated = normalizeMessName(allocatedMess);
  const normScanned = normalizeMessName(scannedMess);
  const matches =
    normScanned === normAllocated ||
    normAllocated.startsWith(normScanned) ||
    normScanned.startsWith(normAllocated);
  return { valid: matches, allocatedMess, scannedMess };
}

export async function getAvailabilitySnapshot(now = new Date()) {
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
 * Pure server-side meal redemption handler.
 * Enforces student identity, IST meal timing, holiday calendar, and mess allocation.
 * Allows unlimited redemptions during valid meal timings.
 */
export async function redeemMealRequest({ studentId, meal, qrPayload, now = new Date() }) {
  const cleanStudentId = typeof studentId === 'string' ? studentId.trim() : '';
  const cleanMeal = typeof meal === 'string' ? meal.trim() : '';
  const cleanQr = typeof qrPayload === 'string' ? qrPayload.trim() : '';

  if (!cleanStudentId || !VALID_MEALS.includes(cleanMeal) || !cleanQr || cleanQr.length < 3) {
    return {
      statusCode: 400,
      body: {
        approved: false,
        code: 'INVALID_REQUEST',
        message: 'Valid student ID, meal, and QR code are required.'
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
        message: 'Dear Student, Your selected meal is not available at this time. Please scan during the permitted meal timings.',
        nextAvailableText: availability.nextAvailableText,
        availability
      }
    };
  }

  const allocation = validateMessAllocation(cleanStudentId, cleanQr);
  if (!allocation.valid) {
    return {
      statusCode: 403,
      body: {
        approved: false,
        code: 'MESS_NOT_ALLOCATED',
        message: 'Dear Student, This mess is not allocated to you. Please report to your concerned Hostel Warden.',
        allocatedMess: allocation.allocatedMess,
        scannedMess: allocation.scannedMess,
        availability
      }
    };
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
