const API_BASE_URL = import.meta.env.VITE_API_URL || '';

export class ApiError extends Error {
  constructor(status, message, code = 'API_ERROR', details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data.error || `Request failed with status ${response.status}`,
      data.code || 'API_ERROR',
      data.details,
    );
  }
  return data;
}

export function fetchHealth() {
  return requestJson('/api/health');
}

export function createIncident(payload) {
  return requestJson('/api/incidents', {
    method: 'POST',
    body: payload,
  });
}

export function validateInvite(token) {
  return requestJson(`/api/invites/${encodeURIComponent(token)}`);
}

export function joinIncident(token, payload) {
  return requestJson(`/api/invites/${encodeURIComponent(token)}/join`, {
    method: 'POST',
    body: payload,
  });
}

export function fetchIncidentDashboard(incidentId, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}`, {
    token,
  });
}

export function createInvite(incidentId, payload, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/invites`, {
    method: 'POST',
    body: payload,
    token,
  });
}

export function revokeInvite(incidentId, inviteId, token) {
  return requestJson(
    `/api/incidents/${encodeURIComponent(incidentId)}/invites/${encodeURIComponent(inviteId)}`,
    {
      method: 'DELETE',
      token,
    },
  );
}

export function closeIncident(incidentId, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/close`, {
    method: 'POST',
    token,
  });
}
