import mongoose from 'mongoose';
import { Incident, Participant } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { hashToken } from '../utils/tokens.js';

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') {
    return null;
  }
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token || token.trim().length < 16) {
    return null;
  }
  return token.trim();
}

export async function resolveIncidentSession(rawToken, requestedIncidentId) {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.trim().length < 16) {
    throw new AppError(401, 'Missing or invalid authorization token.', 'UNAUTHORIZED');
  }

  const sessionTokenHash = hashToken(rawToken.trim());
  const participant = await Participant.findOne({ sessionTokenHash });
  if (!participant) {
    throw new AppError(401, 'Session token is invalid or expired.', 'INVALID_SESSION');
  }

  if (requestedIncidentId !== undefined) {
    if (!mongoose.isValidObjectId(requestedIncidentId)) {
      throw new AppError(400, 'Invalid incident identifier.', 'INVALID_INCIDENT_ID');
    }
    if (participant.incidentId.toString() !== requestedIncidentId.toString()) {
      throw new AppError(
        403,
        'Access denied: session is not authorized for this incident.',
        'CROSS_INCIDENT_FORBIDDEN',
      );
    }
  }

  const incident = await Incident.findById(participant.incidentId);
  if (!incident) {
    throw new AppError(404, 'Incident not found.', 'INCIDENT_NOT_FOUND');
  }

  return { participant, incident };
}

/**
 * Validates the bearer session token against Participant.sessionTokenHash
 * and enforces strict incident scoping against :incidentId when present.
 */
export async function requireIncidentSession(req, _res, next) {
  try {
    const rawToken = extractBearerToken(req);
    const auth = await resolveIncidentSession(rawToken, req.params.incidentId);
    req.auth = auth;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireOrganizer(req, _res, next) {
  if (!req.auth || req.auth.participant.role !== 'ORGANIZER') {
    return next(
      new AppError(403, 'Only the incident organizer can perform this action.', 'ORGANIZER_ONLY'),
    );
  }
  return next();
}

export function requireIncidentOwner(req, _res, next) {
  const { incident, participant } = req.auth ?? {};
  if (
    participant?.role !== 'ORGANIZER' ||
    incident?.createdByParticipantId?.toString() !== participant?._id?.toString()
  ) {
    return next(
      new AppError(403, 'Only the incident owner can manage its drones.', 'INCIDENT_OWNER_ONLY'),
    );
  }
  return next();
}

export function requireActiveIncident(req, _res, next) {
  if (!req.auth || req.auth.incident.status !== 'ACTIVE') {
    return next(
      new AppError(
        403,
        'Incident is closed. Live modifications are blocked.',
        'INCIDENT_CLOSED',
      ),
    );
  }
  return next();
}
