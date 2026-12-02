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

async function requestJson(path, { method = 'GET', body, token, keepalive = false } = {}) {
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
    keepalive,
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

export function fetchAvailableDrones(incidentId, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/drones/available`, {
    token,
  });
}

export function associateDrone(incidentId, deviceId, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/drones`, {
    method: 'POST',
    body: { deviceId },
    token,
  });
}

export function disassociateDrone(incidentId, deviceId, token) {
  return requestJson(
    `/api/incidents/${encodeURIComponent(incidentId)}/drones/${encodeURIComponent(deviceId)}`,
    { method: 'DELETE', token },
  );
}

export function startParticipantLocationSharing(incidentId, location, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/location/share`, {
    method: 'POST',
    body: location,
    token,
  });
}

export function updateParticipantLocation(incidentId, location, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/location`, {
    method: 'PUT',
    body: location,
    token,
  });
}

export function stopParticipantLocationSharing(incidentId, token, { keepalive = false } = {}) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/location/share`, {
    method: 'DELETE',
    token,
    keepalive,
  });
}

export function fetchCollaboration(incidentId, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/collaboration`, { token });
}

export async function uploadIncidentMedia(incidentId, file, token) {
  const response = await fetch(`${API_BASE_URL}/api/incidents/${encodeURIComponent(incidentId)}/media`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': file.type,
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response.status, data.error || 'Media upload failed.', data.code || 'MEDIA_UPLOAD_FAILED');
  }
  return data.media;
}

export async function fetchIncidentMediaObjectUrl(incidentId, mediaId, token) {
  const response = await fetch(
    `${API_BASE_URL}/api/incidents/${encodeURIComponent(incidentId)}/media/${encodeURIComponent(mediaId)}/content`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.error || 'Media is unavailable.', data.code || 'MEDIA_UNAVAILABLE');
  }
  return URL.createObjectURL(await response.blob());
}

export function createIncidentAnnotation(incidentId, input, token) {
  return requestJson(`/api/incidents/${encodeURIComponent(incidentId)}/annotations`, {
    method: 'POST',
    body: input,
    token,
  });
}

export function removeIncidentAnnotation(incidentId, annotationId, token) {
  return requestJson(
    `/api/incidents/${encodeURIComponent(incidentId)}/annotations/${encodeURIComponent(annotationId)}`,
    { method: 'DELETE', token },
  );
}

