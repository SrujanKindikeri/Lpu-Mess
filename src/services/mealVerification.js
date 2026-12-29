import holidayConfig from '../../shared/holidays.json';
import { evaluateAllMeals, evaluateMealAvailability } from '../../shared/mealSchedule.js';

/**
 * Meal verification & availability service layer.
 * Uses same-origin Vercel serverless endpoints (`/api/meals/*`) by default,
 * or `VITE_API_BASE_URL` when configured.
 */

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const DEMO_VALIDITY_SECONDS = 30;

let cachedHolidays = holidayConfig?.holidays || [];

function apiUrl(path) {
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

function createDemoVerificationCode() {
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

function createDemoQrToken(meal, code) {
  return JSON.stringify({
    v: 1,
    mode: 'DEMO',
    meal: meal.toUpperCase(),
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
 * Evaluate meal availability using the shared IST schedule.
 */
export function getLocalMealAvailability(meal, now = new Date()) {
  return evaluateMealAvailability(meal, now, cachedHolidays);
}

/**
 * Fetch live IST meal availability & holiday calendar from the backend API.
 * Falls back to local schedule evaluation only when `/api/meals/availability` is not mounted.
 */
export async function fetchMealAvailability() {
  try {
    const response = await fetch(apiUrl('/api/meals/availability'), {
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
          return data.meals;
        }
      }
    }
  } catch {
    // Fall back to shared IST schedule when offline or running static preview.
  }

  return evaluateAllMeals(new Date(), cachedHolidays);
}

/**
 * Request a meal coupon for the given student, meal, and scanned QR payload.
 * Enforces backend IST timing and mess allocation validation.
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
    const localAvailability = getLocalMealAvailability(meal, new Date());
    if (!localAvailability.available) {
      const err = new Error('Dear Student, Your selected meal is not available at this time. Please scan during the permitted meal timings.');
      err.code = 'MEAL_UNAVAILABLE';
      throw err;
    }
    const messMatch = normalizedPayload.match(/mess[-\s_]*(\d+)/i);
    if (messMatch && messMatch[1] !== '1') {
      const err = new Error('Dear Student, This mess is not allocated to you. Please report to your concerned Hostel Warden.');
      err.code = 'MESS_NOT_ALLOCATED';
      throw err;
    }
    const code = createDemoVerificationCode();
    return {
      code,
      qrToken: createDemoQrToken(meal, code),
      expiresInSeconds: DEMO_VALIDITY_SECONDS,
      approved: true,
      status: 'DEMO_MODE',
      isDemo: true
    };
  }

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => ({}));
    const err = new Error(errorPayload.message || `Meal verification failed (${response.status})`);
    err.code = errorPayload.code || 'VERIFICATION_FAILED';
    throw err;
  }

  const data = await response.json();
  if (!data.approved) {
    throw new Error(data.message || 'Meal approval was rejected by the server.');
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
    approved: true,
    status: String(data.status || 'APPROVED'),
    isDemo: false
  };
}

/**
 * Submit a meal rating/feedback.
 */
export async function submitMealRating({ studentId, meal, rating, criteria = [] }) {
  let response;
  try {
    response = await fetch(apiUrl('/api/meals/rate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId, meal, rating, criteria })
    });
  } catch {
    response = null;
  }

  const contentType = response?.headers?.get('content-type') || '';
  const isUnmountedApi = !API_BASE_URL && (!response || response.status === 404 || !contentType.includes('application/json'));
  if (isUnmountedApi) {
    return {
      ok: true,
      isDemo: true,
      feedback: {
        studentId,
        meal,
        rating,
        criteria,
        submittedAt: new Date().toISOString()
      }
    };
  }

  if (!response.ok) {
    const errPayload = await response.json().catch(() => ({}));
    throw new Error(errPayload.message || `Unable to submit rating (${response.status})`);
  }

  return await response.json();
}
