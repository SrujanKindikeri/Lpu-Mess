/**
 * Meal verification service layer.
 *
 * SECURITY NOTICE:
 * When VITE_API_BASE_URL is not configured, this module generates a demo-only
 * frontend code. A frontend-generated code is NOT genuine meal authorization.
 * Production deployments must connect to a backend that handles:
 * - Server-generated verification codes
 * - Server-side meal window & eligibility validation
 * - Duplicate meal redemption prevention
 * - API-based approval status
 */

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

function createDemoVerificationCode() {
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

/**
 * Request a meal coupon for the given student, meal, and scanned QR payload.
 * Falls back to demo-only frontend code generation when no backend API is configured.
 * @param {{ studentId: string, meal: string, qrPayload: string }} params
 * @returns {Promise<{ code: string, approved: boolean, status: string, isDemo: boolean }>}
 */
export async function requestMealCoupon({ studentId, meal, qrPayload }) {
  const normalizedPayload = typeof qrPayload === 'string' ? qrPayload.trim() : '';
  if (!normalizedPayload) {
    throw new Error('Invalid or empty QR code.');
  }

  if (!API_BASE_URL) {
    return {
      code: createDemoVerificationCode(),
      approved: true,
      status: 'DEMO_MODE',
      isDemo: true
    };
  }

  const response = await fetch(`${API_BASE_URL}/api/meals/redeem`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      studentId,
      meal,
      qrPayload: normalizedPayload,
      requestedAt: new Date().toISOString()
    })
  });

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => ({}));
    throw new Error(errorPayload.message || `Meal verification failed (${response.status})`);
  }

  const data = await response.json();
  if (!data.approved) {
    throw new Error(data.message || 'Meal approval was rejected by the server.');
  }

  return {
    code: String(data.code || ''),
    approved: true,
    status: String(data.status || 'APPROVED'),
    isDemo: false
  };
}

/**
 * Query server-side approval status for an existing verification code.
 * @param {{ studentId: string, meal: string, code: string }} params
 * @returns {Promise<{ approved: boolean, status: string, isDemo: boolean }>}
 */
export async function checkMealApprovalStatus({ studentId, meal, code }) {
  if (!API_BASE_URL) {
    return {
      approved: true,
      status: 'DEMO_MODE',
      isDemo: true
    };
  }

  const query = new URLSearchParams({ studentId, meal, code });
  const response = await fetch(`${API_BASE_URL}/api/meals/status?${query.toString()}`);

  if (!response.ok) {
    throw new Error(`Status check failed (${response.status})`);
  }

  const data = await response.json();
  return {
    approved: Boolean(data.approved),
    status: String(data.status || 'UNKNOWN'),
    isDemo: false
  };
}
