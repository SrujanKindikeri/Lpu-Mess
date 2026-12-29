import crypto from 'node:crypto';
import holidayConfig from './holidays.json' with { type: 'json' };
import { evaluateMealAvailability, evaluateAllMeals, getIstDateParts, VALID_MEALS } from './mealSchedule.js';

export const MAX_SCANS_PER_MEAL = 3;

const STUDENT_ALLOCATED_MESS = {
  '12302886': 'Mess-1 BH-1'
};

const runtimeHolidays = new Map();
const mealScanCounts = new Map();
const keyLocks = new Map();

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

/**
 * Per-key async mutex to serialize concurrent redemptions atomically in-process.
 */
async function withKeyLock(key, fn) {
  const previous = keyLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  keyLocks.set(key, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (keyLocks.get(key) === chained) {
      keyLocks.delete(key);
    }
  }
}

function getKvConfig() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}

async function kvGetCount(key) {
  const kv = getKvConfig();
  if (!kv) {
    return mealScanCounts.get(key) || 0;
  }
  const response = await fetch(`${kv.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${kv.token}` }
  });
  if (!response.ok) {
    throw new Error(`KV read failed (${response.status})`);
  }
  const payload = await response.json();
  return Number(payload.result || 0);
}

/**
 * Atomically increment a meal counter only if current count < MAX_SCANS_PER_MEAL.
 * Uses Redis Lua script when KV/Upstash is configured, or serialized in-memory lock otherwise.
 */
async function kvAtomicIncrementUnderLimit(key, maxScans = MAX_SCANS_PER_MEAL) {
  const kv = getKvConfig();
  if (!kv) {
    return withKeyLock(key, () => {
      const current = mealScanCounts.get(key) || 0;
      if (current >= maxScans) {
        return { allowed: false, count: current };
      }
      const next = current + 1;
      mealScanCounts.set(key, next);
      return { allowed: true, count: next };
    });
  }

  // Atomic Lua script: check & increment in a single Redis transaction, expire after 48h.
  const lua = `
    local current = tonumber(redis.call('GET', KEYS[1]) or '0')
    local limit = tonumber(ARGV[1])
    if current >= limit then
      return {0, current}
    end
    local nextVal = redis.call('INCR', KEYS[1])
    if nextVal == 1 then
      redis.call('EXPIRE', KEYS[1], 172800)
    end
    return {1, nextVal}
  `;

  const response = await fetch(`${kv.url}/eval`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${kv.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify([lua, 1, key, maxScans])
  });

  if (!response.ok) {
    throw new Error(`KV transaction failed (${response.status})`);
  }

  const payload = await response.json();
  const [allowedFlag, countVal] = payload.result || [0, 0];
  return {
    allowed: Number(allowedFlag) === 1,
    count: Number(countVal || 0)
  };
}

export function buildRedemptionKey(studentId, dateIst, meal) {
  return `mess:scans:${studentId}:${dateIst}:${meal}`;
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
    // Generic mess QR without an explicit mess tag is treated as valid only for allocated students.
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

export async function getAvailabilitySnapshot(now = new Date(), studentId = '') {
  const holidays = getHolidays();
  const ist = getIstDateParts(now);
  const meals = evaluateAllMeals(now, holidays);
  const cleanStudentId = typeof studentId === 'string' ? studentId.trim() : '';

  for (const meal of VALID_MEALS) {
    let scanCount = 0;
    if (cleanStudentId) {
      const key = buildRedemptionKey(cleanStudentId, ist.dateIst, meal);
      scanCount = await kvGetCount(key);
    }
    const remainingScans = Math.max(0, MAX_SCANS_PER_MEAL - scanCount);
    meals[meal] = {
      ...meals[meal],
      scanCount,
      maxScans: MAX_SCANS_PER_MEAL,
      remainingScans,
      limitReached: scanCount >= MAX_SCANS_PER_MEAL
    };
  }

  return {
    timezone: 'Asia/Kolkata',
    dateIst: ist.dateIst,
    weekday: ist.weekday,
    isSunday: ist.isSunday,
    holidays,
    meals
  };
}

/**
 * Pure server-side meal redemption handler with atomic 3-scan limit per meal period.
 */
export async function redeemMealRequest({ studentId, meal, qrPayload, now = new Date() }) {
  const cleanStudentId = typeof studentId === 'string' ? studentId.trim() : '';
  const cleanMeal = typeof meal === 'string' ? meal.trim() : '';
  const cleanQr = typeof qrPayload === 'string' ? qrPayload.trim() : '';

  // Invalid student ID, meal, or empty/invalid QR must never consume a redemption.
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
        message: availability.message,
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

  const redemptionKey = buildRedemptionKey(cleanStudentId, availability.dateIst, cleanMeal);
  const tx = await kvAtomicIncrementUnderLimit(redemptionKey, MAX_SCANS_PER_MEAL);

  if (!tx.allowed) {
    return {
      statusCode: 429,
      body: {
        approved: false,
        code: 'SCAN_LIMIT_REACHED',
        message: 'You have reached the maximum of 3 meal scans for this session.',
        scanCount: tx.count,
        maxScans: MAX_SCANS_PER_MEAL,
        remainingScans: 0,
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
    scan: tx.count,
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
      scanCount: tx.count,
      maxScans: MAX_SCANS_PER_MEAL,
      remainingScans: Math.max(0, MAX_SCANS_PER_MEAL - tx.count),
      dateIst: availability.dateIst,
      availability
    }
  };
}

export function clearRedeemedMealsForTest() {
  mealScanCounts.clear();
}
