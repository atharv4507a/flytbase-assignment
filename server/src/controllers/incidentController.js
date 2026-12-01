import { createIncidentSchema } from '@flytbase/shared';
import {
  closeIncidentByOrganizer,
  createIncidentWithOrganizer,
  getIncidentDashboard,
} from '../services/incidentService.js';
import { parseWithSchema } from '../utils/errors.js';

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
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
