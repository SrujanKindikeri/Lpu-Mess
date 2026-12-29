import { getAvailabilitySnapshot } from '../../shared/backendStore.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const studentId = typeof req.query?.studentId === 'string' ? req.query.studentId : '';
  const snapshot = await getAvailabilitySnapshot(new Date(), studentId);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  return res.status(200).json(snapshot);
}
