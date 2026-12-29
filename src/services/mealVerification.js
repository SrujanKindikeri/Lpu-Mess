import holidayConfig from '../../shared/holidays.json';
import { evaluateAllMeals, evaluateMealAvailability } from '../../shared/mealSchedule.js';

/**
 * Meal verification & availability service layer.
 * Uses same-origin Vercel serverless endpoints (`/api/meals/*`) by default,
 * or `VITE_API_BASE_URL` when configured.
 */

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const DEMO_VALIDITY_SECONDS = 30;
const MAX_SCANS_PER_MEAL = 3;
const LOCAL_SCAN_STORAGE_PREFIX = 'mess_meal_scan_count:';

let cachedHolidays = holidayConfig?.holidays || [];

function apiUrl(path) {
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

function getLocalScanKey(studentId, dateIst, meal) {
  return `${LOCAL_SCAN_STORAGE_PREFIX}${studentId}:${dateIst}:${meal}`;
}

function getLocalScanCount(studentId, dateIst, meal) {
  if (!studentId || !dateIst || !meal) return 0;
  try {
    const raw = localStorage.getItem(getLocalScanKey(studentId, dateIst, meal));
    const parsed = Number(raw || 0);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function setLocalScanCount(studentId, dateIst, meal, count) {
  if (!studentId || !dateIst || !meal) return;
  try {
    localStorage.setItem(getLocalScanKey(studentId, dateIst, meal), String(count));
  } catch {
    // Ignore storage errors.
  }
}

function createDemoVerificationCode() {
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

function createDemoQrToken(meal, code, scanCount) {
  return JSON.stringify({
    v: 1,
    mode: 'DEMO',
    meal: meal.toUpperCase(),
    scan: scanCount,
    auth: code,
    iat: Math.floor(Date.now() / 1000)
  });
}

function resolveValiditySeconds(data) {
  if (typeof data?.expiresInSeconds === 'number' && data.expiresInSeconds > 0) {
    return Math.floor(data.expiresInSeconds);
  }
  if (typeof data?.expiresAt === 'string') {
    const remaining = Math.floor((Date.parse(data.expiresAt) - Date.now()) / 1000);
    if (remaining > 0) return remaining;
  }
  return 0;
}

/**
 * Evaluate meal availability & local scan count using the shared IST schedule.
 */
export function getLocalMealAvailability(meal, studentId = '', now = new Date()) {
  const info = evaluateMealAvailability(meal, now, cachedHolidays);
  const scanCount = studentId ? getLocalScanCount(studentId, info.dateIst, meal) : 0;
  const remainingScans = Math.max(0, MAX_SCANS_PER_MEAL - scanCount);
  return {
    ...info,
    scanCount,
    maxScans: MAX_SCANS_PER_MEAL,
    remainingScans,
    limitReached: scanCount >= MAX_SCANS_PER_MEAL
  };
}

/**
 * Fetch live IST meal availability, holiday calendar, and scan count from the backend API.
 * Falls back to local schedule evaluation only when `/api/meals/availability` is not mounted.
 */
export async function fetchMealAvailability(studentId = '') {
  const query = studentId ? `?studentId=${encodeURIComponent(studentId)}` : '';
  try {
    const response = await fetch(apiUrl(`/api/meals/availability${query}`), {
      cache: 'no-store'
    });
    if (response.ok) {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await response.json();
        if (Array.isArray(data.holidays)) {
          cachedHolidays = data.holidays;
        }
        if (data.meals) {
          for (const [meal, info] of Object.entries(data.meals)) {
            if (studentId && typeof info.scanCount === 'number' && info.dateIst) {
              setLocalScanCount(studentId, info.dateIst, meal, info.scanCount);
            }
          }
          return data.meals;
        }
      }
    }
  } catch {
    // Fall back to shared IST schedule when offline or running static preview.
  }

  const all = evaluateAllMeals(new Date(), cachedHolidays);
  for (const meal of Object.keys(all)) {
    const scanCount = studentId ? getLocalScanCount(studentId, all[meal].dateIst, meal) : 0;
    all[meal] = {
      ...all[meal],
      scanCount,
      maxScans: MAX_SCANS_PER_MEAL,
      remainingScans: Math.max(0, MAX_SCANS_PER_MEAL - scanCount),
      limitReached: scanCount >= MAX_SCANS_PER_MEAL
    };
  }
  return all;
}

/**
 * Request a meal coupon for the given student, meal, and scanned QR payload.
 * Enforces backend timing & 3-scan limit validation.
 */
export async function requestMealCoupon({ studentId, meal, qrPayload }) {
  const normalizedPayload = typeof qrPayload === 'string' ? qrPayload.trim() : '';
  if (!normalizedPayload || normalizedPayload.length < 3) {
    throw new Error('Invalid or empty QR code.');
  }

  let response;
  try {
    response = await fetch(apiUrl('/api/meals/redeem'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        studentId,
        meal,
        qrPayload: normalizedPayload
      })
    });
  } catch {
    response = null;
  }

  // Static vite preview without serverless runtime returns 404 or HTML for /api/* when VITE_API_BASE_URL is unset.
  const contentType = response?.headers?.get('content-type') || '';
  const isUnmountedApi = !API_BASE_URL && (!response || response.status === 404 || !contentType.includes('application/json'));

  if (isUnmountedApi) {
    const localAvailability = getLocalMealAvailability(meal, studentId, new Date());
    if (!localAvailability.available) {
      const err = new Error(`${localAvailability.message} ${localAvailability.nextAvailableText}`);
      err.code = 'MEAL_UNAVAILABLE';
      throw err;
    }
    const messMatch = normalizedPayload.match(/mess[-\s_]*(\d+)/i);
    if (messMatch && messMatch[1] !== '1') {
      const err = new Error('Dear Student, This mess is not allocated to you. Please report to your concerned Hostel Warden.');
      err.code = 'MESS_NOT_ALLOCATED';
      throw err;
    }
    if (localAvailability.limitReached) {
      const err = new Error('You have reached the maximum of 3 meal scans for this session.');
      err.code = 'SCAN_LIMIT_REACHED';
      throw err;
    }
    const nextCount = localAvailability.scanCount + 1;
    setLocalScanCount(studentId, localAvailability.dateIst, meal, nextCount);
    const code = createDemoVerificationCode();
    return {
      code,
      qrToken: createDemoQrToken(meal, code, nextCount),
      expiresInSeconds: DEMO_VALIDITY_SECONDS,
      scanCount: nextCount,
      maxScans: MAX_SCANS_PER_MEAL,
      remainingScans: Math.max(0, MAX_SCANS_PER_MEAL - nextCount),
      approved: true,
      status: 'DEMO_MODE',
      isDemo: true
    };
  }

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => ({}));
    if (errorPayload.code === 'SCAN_LIMIT_REACHED' && errorPayload.availability?.dateIst) {
      setLocalScanCount(studentId, errorPayload.availability.dateIst, meal, MAX_SCANS_PER_MEAL);
    }
    const detail = errorPayload.nextAvailableText ? ` ${errorPayload.nextAvailableText}` : '';
    const err = new Error((errorPayload.message || `Meal verification failed (${response.status})`) + detail);
    err.code = errorPayload.code || 'VERIFICATION_FAILED';
    throw err;
  }

  const data = await response.json();
  if (!data.approved) {
    throw new Error(data.message || 'Meal approval was rejected by the server.');
  }

  if (typeof data.scanCount === 'number' && data.dateIst) {
    setLocalScanCount(studentId, data.dateIst, meal, data.scanCount);
  }

  const expiresInSeconds = resolveValiditySeconds(data);
  if (expiresInSeconds <= 0) {
    throw new Error('Authorization has expired.');
  }

  const code = String(data.code || '');
  const qrToken = String(data.qrToken || data.authorizationToken || code);
  if (!qrToken) {
    throw new Error('Missing server authorization token.');
  }

  return {
    code,
    qrToken,
    expiresInSeconds,
    scanCount: data.scanCount,
    maxScans: data.maxScans || MAX_SCANS_PER_MEAL,
    remainingScans: data.remainingScans,
    approved: true,
    status: String(data.status || 'APPROVED'),
    isDemo: false
  };
}

/**
 * Submit a meal rating/feedback.
 */
export async function submitMealRating({ studentId, meal, rating, comment }) {
  try {
    const response = await fetch(apiUrl('/api/meals/rate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId, meal, rating, comment })
    });
    if (!API_BASE_URL && response.status === 404) {
      return { ok: true, isDemo: true };
    }
    if (!response.ok) {
      throw new Error(`Unable to submit rating (${response.status})`);
    }
    return { ok: true, isDemo: false };
  } catch (error) {
    if (!API_BASE_URL) {
      return { ok: true, isDemo: true };
    }
    throw error;
  }
}
