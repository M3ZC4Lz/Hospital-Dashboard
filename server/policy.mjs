export const ROLES = ['nurse', 'exec', 'data'];

export function canViewMetric(role, metric) {
  return metric.category !== 'quality' || role === 'data' || role === 'exec';
}

export function canDecide(role) {
  return role === 'data';
}
