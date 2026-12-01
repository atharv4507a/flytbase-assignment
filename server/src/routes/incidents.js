import { Router } from 'express';
import {
  closeIncidentController,
  createIncidentController,
  getIncidentDashboardController,
} from '../controllers/incidentController.js';
import {
  createInviteController,
  listInvitesController,
  revokeInviteController,
} from '../controllers/inviteController.js';
import {
  requireActiveIncident,
  requireIncidentSession,
  requireOrganizer,
} from '../middleware/auth.js';

export const incidentsRouter = Router();

// Create a new incident + organizer participant + initial invite
incidentsRouter.post('/', createIncidentController);

// Read incident dashboard (allowed in both ACTIVE and CLOSED for read-only review)
incidentsRouter.get('/:incidentId', requireIncidentSession, getIncidentDashboardController);

// Close an active incident (organizer only)
incidentsRouter.post(
  '/:incidentId/close',
  requireIncidentSession,
  requireOrganizer,
  requireActiveIncident,
  closeIncidentController,
);

// Invite management (organizer only; creation/revocation require ACTIVE incident)
incidentsRouter.get(
  '/:incidentId/invites',
  requireIncidentSession,
  requireOrganizer,
  listInvitesController,
);
incidentsRouter.post(
  '/:incidentId/invites',
  requireIncidentSession,
  requireOrganizer,
  requireActiveIncident,
  createInviteController,
);
incidentsRouter.delete(
  '/:incidentId/invites/:inviteId',
  requireIncidentSession,
  requireOrganizer,
  requireActiveIncident,
  revokeInviteController,
);
