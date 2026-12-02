import { createIncidentSchema } from '@flytbase/shared';
import {
  closeIncidentByOrganizer,
  createIncidentWithOrganizer,
  getIncidentDashboard,
} from '../services/incidentService.js';
import { AppError, parseWithSchema } from '../utils/errors.js';

function getDroneAssociationService(req) {
  const service = req.app.locals.droneAssociationService;
  if (!service) throw new AppError(503, 'Drone association service is unavailable.', 'DRONE_SERVICE_UNAVAILABLE');
  return service;
}

export async function createIncidentController(req, res, next) {
  try {
    const input = parseWithSchema(createIncidentSchema, req.body);
    const result = await createIncidentWithOrganizer(input);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getIncidentDashboardController(req, res, next) {
  try {
    const result = await getIncidentDashboard({
      incident: req.auth.incident,
      participant: req.auth.participant,
    });
    result.drones = await getDroneAssociationService(req).listForIncident({ incident: req.auth.incident });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listAvailableDronesController(req, res, next) {
  try {
    const result = await getDroneAssociationService(req).listAvailable({
      incident: req.auth.incident,
      participant: req.auth.participant,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function associateDroneController(req, res, next) {
  try {
    const drone = await getDroneAssociationService(req).associate({
      incident: req.auth.incident,
      participant: req.auth.participant,
      deviceId: req.body?.deviceId,
    });
    res.status(201).json({ drone });
  } catch (error) {
    next(error);
  }
}

export async function disassociateDroneController(req, res, next) {
  try {
    const result = await getDroneAssociationService(req).disassociate({
      incident: req.auth.incident,
      participant: req.auth.participant,
      deviceId: req.params.deviceId,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function closeIncidentController(req, res, next) {
  try {
    const result = await closeIncidentByOrganizer({
      incident: req.auth.incident,
      organizer: req.auth.participant,
    });
    req.app.locals.droneAssociationService?.markIncidentClosed(req.auth.incident._id);
    req.app.locals.io?.to(`incident:${req.auth.incident._id.toString()}`).emit('incident:closed', {
      incidentId: req.auth.incident._id.toString(),
      closedAt: result.incident.closedAt,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
