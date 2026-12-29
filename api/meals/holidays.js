import { addHoliday, getHolidays, removeHoliday } from '../../shared/backendStore.js';

function isAuthorizedAdmin(req) {
  const configuredKey = process.env.ADMIN_API_KEY;
  if (!configuredKey) return true;
  return req.headers['x-admin-key'] === configuredKey;
}

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    return res.status(200).json({ holidays: getHolidays() });
  }

  if (!isAuthorizedAdmin(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    if (req.method === 'POST') {
      const entry = addHoliday(req.body || {});
      return res.status(201).json({ holiday: entry, holidays: getHolidays() });
    }

    if (req.method === 'DELETE') {
      const date = req.body?.date || req.query?.date;
      const removed = removeHoliday(date);
      return res.status(200).json({ removed, holidays: getHolidays() });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
}
