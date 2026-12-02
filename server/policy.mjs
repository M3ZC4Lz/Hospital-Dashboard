export const ROLES = ['nurse', 'exec', 'data'];

export function canViewMetric(role, metric) {
  return role === 'data' || metric.category !== 'quality';
}

export function canDecide(role) {
  return role === 'data';
}
