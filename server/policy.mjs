export const ROLES = ['nurse', 'exec', 'data'];

/** บัญชีนำร่องสำหรับพัฒนา แทนที่ด้วย SSO เมื่อได้รับการยืนยันจากฝ่ายเทคโนโลยีสารสนเทศ */
export const PILOT_USERS = {
  'pilot-nurse': { user: 'pilot-nurse', role: 'nurse' },
  'pilot-exec': { user: 'pilot-exec', role: 'exec' },
  'pilot-data': { user: 'pilot-data', role: 'data' },
};

export function canViewMetric(role, metric) {
  return role === 'data' || metric.category !== 'quality';
}

export function canDecide(role) {
  return role === 'data';
}

export function authenticate(headers) {
  const token = headers['x-pilot-user'];
  if (typeof token !== 'string') return null;
  return PILOT_USERS[token] ?? null;
}
