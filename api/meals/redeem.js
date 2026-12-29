import { redeemMealRequest } from '../../shared/backendStore.js';

export default function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ approved: false, message: 'Method not allowed' });
  }

  const { studentId, meal, qrPayload } = req.body || {};
  const result = redeemMealRequest({
    studentId,
    meal,
    qrPayload,
    now: new Date()
  });

  res.setHeader('Cache-Control', 'no-store');
  return res.status(result.statusCode).json(result.body);
}
