import { getAvailabilitySnapshot } from '../../shared/backendStore.js';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const snapshot = getAvailabilitySnapshot(new Date());
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(snapshot);
}
