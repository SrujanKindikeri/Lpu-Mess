/**
 * Server-side QR & meal verification service.
 *
 * SECURITY REQUIREMENTS:
 * - Never auto-approve a meal simply because a QR code was detected.
 * - Never generate or accept client-side verification codes as real authorization.
 * - QR validation, duplicate redemption prevention, and verification code generation
 *   must be performed by the backend API.
 */

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function isVerificationApiConfigured() {
  return Boolean(API_BASE_URL);
}

/**
 * Validate a scanned mess QR code against the backend API.
 * @param {{ studentId: string, meal: string, qrPayload: string }} params
 * @returns {Promise<{ approved: boolean, code?: string, status: string, message?: string }>}
 */
export async function validateScannedQr({ studentId, meal, qrPayload }) {
  const payload = typeof qrPayload === 'string' ? qrPayload.trim() : '';
  if (!payload) {
    return {
      approved: false,
      status: 'INVALID_QR',
      message: 'Empty or unreadable QR code. Please scan a valid mess QR code.'
    };
  }

  if (!API_BASE_URL) {
    return {
      approved: false,
      status: 'API_NOT_CONFIGURED',
      message: 'Backend QR validation API is not configured (VITE_API_BASE_URL). Server-side validation is required.'
    };
  }

  const response = await fetch(`${API_BASE_URL}/api/meals/validate-qr`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      studentId,
      meal,
      qrPayload: payload,
      scannedAt: new Date().toISOString()
    })
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || !data.approved) {
    return {
      approved: false,
      status: String(data.status || (response.status === 409 ? 'ALREADY_REDEEMED' : 'REJECTED')),
      message: String(
        data.message ||
          (response.status === 409
            ? 'This meal has already been redeemed.'
            : 'Invalid or expired QR code. Please try again.')
      )
    };
  }

  if (!data.code) {
    return {
      approved: false,
      status: 'MISSING_SERVER_CODE',
      message: 'Server did not return a verification code.'
    };
  }

  return {
    approved: true,
    code: String(data.code),
    status: String(data.status || 'APPROVED')
  };
}

/**
 * Query server-side approval status for an existing verification code.
 * @param {{ studentId: string, meal: string, code: string }} params
 * @returns {Promise<{ approved: boolean, status: string, message?: string }>}
 */
export async function checkMealApprovalStatus({ studentId, meal, code }) {
  if (!API_BASE_URL) {
    return {
      approved: false,
      status: 'API_NOT_CONFIGURED',
      message: 'Backend validation API is not configured.'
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
    status: String(data.status || 'UNKNOWN')
  };
}
