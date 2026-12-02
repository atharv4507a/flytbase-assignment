export const INCIDENT_STATUSES = ['ACTIVE', 'CLOSED'];

export const PARTICIPANT_ROLES = ['ORGANIZER', 'RESPONDER'];

export const CONNECTION_STATES = [
  'LIVE',
  'DELAYED',
  'STALE',
  'DISCONNECTED',
  'UNAVAILABLE',
];

export const LOCATION_FRESHNESS_THRESHOLDS_MS = {
  LIVE_MAX_AGE: 5000,
  DELAYED_MAX_AGE: 15000,
};

export function getFreshnessState({ connected, available, updatedAt, now = Date.now() }) {
  if (!connected) return 'DISCONNECTED';
  if (!available) return 'UNAVAILABLE';
  const timestamp = typeof updatedAt === 'number'
    ? updatedAt
    : updatedAt instanceof Date
      ? updatedAt.getTime()
      : Date.parse(updatedAt);
  if (!Number.isFinite(timestamp)) return 'UNAVAILABLE';
  const age = Math.max(0, now - timestamp);
  if (age <= LOCATION_FRESHNESS_THRESHOLDS_MS.LIVE_MAX_AGE) return 'LIVE';
  if (age <= LOCATION_FRESHNESS_THRESHOLDS_MS.DELAYED_MAX_AGE) return 'DELAYED';
  return 'STALE';
}

export const ANNOTATION_KINDS = [
  'PIN',
  'DANGER_CIRCLE',
  'DANGER_POLYGON',
];

export const SEVERITY_LEVELS = [
  'INFO',
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
];
