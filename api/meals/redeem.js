import { redeemMealRequest } from '../../shared/backendStore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ approved: false, message: 'Method not allowed' });
  }

  const { studentId, meal, qrPayload } = req.body || {};
  // Always use server-authoritative Date() in Asia/Kolkata; ignore any client-provided timestamp.
  const result = await redeemMealRequest({
    studentId,
    meal,
    qrPayload,
    now: new Date()
  });

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  return res.status(result.statusCode).json(result.body);
}
