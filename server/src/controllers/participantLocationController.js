import { participantLocationUpdateSchema } from '@flytbase/shared';
import { relayParticipantLocation } from '../services/participantLocationService.js';
import { AppError, parseWithSchema } from '../utils/errors.js';

function serviceFor(req) {
  const service = req.app.locals.participantLocationService;
  if (!service) throw new AppError(503, 'Location sharing service is unavailable.', 'LOCATION_SERVICE_UNAVAILABLE');
  return service;
}

function publishLocation(req, event) {
  if (req.app.locals.io) relayParticipantLocation(req.app.locals.io, event);
}

export async function startParticipantLocationController(req, res, next) {
  try {
    const location = parseWithSchema(participantLocationUpdateSchema, req.body);
    const event = await serviceFor(req).startSharing({
      incident: req.auth.incident,
      participant: req.auth.participant,
      location,
    });
    publishLocation(req, { ...event, sharing: true });
    res.status(200).json({ sharing: true, location: event });
  } catch (error) {
    next(error);
  }
}

export async function updateParticipantLocationController(req, res, next) {
  try {
    const location = parseWithSchema(participantLocationUpdateSchema, req.body);
    const event = await serviceFor(req).updateLocation({
      incident: req.auth.incident,
      participant: req.auth.participant,
      location,
    });
    publishLocation(req, { ...event, sharing: true });
    res.status(200).json({ location: event });
  } catch (error) {
    next(error);
  }
}

export async function stopParticipantLocationController(req, res, next) {
  try {
    const result = await serviceFor(req).stopSharing({
      incident: req.auth.incident,
      participant: req.auth.participant,
    });
    publishLocation(req, { ...result, sharing: false, freshness: 'UNAVAILABLE' });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}