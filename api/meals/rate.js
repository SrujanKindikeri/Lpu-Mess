import { submitFeedbackRequest } from '../../shared/backendStore.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, message: 'Method not allowed' });
  }

  const { studentId, meal, rating, criteria } = req.body || {};
  try {
    const result = await submitFeedbackRequest({
      studentId,
      meal,
      rating,
      criteria,
      now: new Date()
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    return res.status(500).json({ ok: false, message: error.message || 'Failed to save feedback.' });
  }
}
