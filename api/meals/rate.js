export default function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, message: 'Method not allowed' });
  }

  const { studentId, meal, rating } = req.body || {};
  if (!studentId || typeof rating !== 'number' || rating < 1 || rating > 5) {
    return res.status(400).json({ ok: false, message: 'Valid studentId and rating (1-5) required.' });
  }

  return res.status(200).json({ ok: true, meal: meal || null, rating });
}
