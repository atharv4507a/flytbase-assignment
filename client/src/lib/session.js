const TAB_SESSION_PREFIX = 'flytbase:tab_session:';
const LOCAL_SESSION_PREFIX = 'flytbase:local_session:';
const RECENT_INCIDENTS_KEY = 'flytbase:recent_incidents';

export function saveIncidentSession(incidentId, { sessionToken, participant, incident }) {
  const payload = JSON.stringify({
    sessionToken,
    participant,
    savedAt: new Date().toISOString(),
  });

  try {
    sessionStorage.setItem(`${TAB_SESSION_PREFIX}${incidentId}`, payload);
    localStorage.setItem(`${LOCAL_SESSION_PREFIX}${incidentId}`, payload);

    if (incident) {
      const existing = getRecentIncidents().filter((item) => item.id !== incidentId);
      const updated = [
        {
          id: incidentId,
          title: incident.title,
          status: incident.status,
          severity: incident.severity,
          role: participant?.role || 'RESPONDER',
          displayName: participant?.displayName || 'Participant',
          updatedAt: new Date().toISOString(),
        },
        ...existing,
      ].slice(0, 10);
      localStorage.setItem(RECENT_INCIDENTS_KEY, JSON.stringify(updated));
    }
  } catch {
    // Ignore storage quota errors in restricted browser contexts
  }
}

export function getIncidentSession(incidentId) {
  try {
    const tabRaw = sessionStorage.getItem(`${TAB_SESSION_PREFIX}${incidentId}`);
    if (tabRaw) {
      return JSON.parse(tabRaw);
    }
    const localRaw = localStorage.getItem(`${LOCAL_SESSION_PREFIX}${incidentId}`);
    if (localRaw) {
      return JSON.parse(localRaw);
    }
  } catch {
    return null;
  }
  return null;
}

export function updateRecentIncidentStatus(incidentId, status) {
  try {
    const updated = getRecentIncidents().map((item) =>
      item.id === incidentId ? { ...item, status, updatedAt: new Date().toISOString() } : item,
    );
    localStorage.setItem(RECENT_INCIDENTS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage errors
  }
}

export function getRecentIncidents() {
  try {
    const raw = localStorage.getItem(RECENT_INCIDENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
