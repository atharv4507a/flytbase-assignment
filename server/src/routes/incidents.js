import { Router } from 'express';
import express from 'express';
import {
  createAnnotationController,
  getCollaborationController,
  getMediaContentController,
  removeAnnotationController,
  uploadMediaController,
} from '../controllers/collaborationController.js';
import {
  associateDroneController,
  closeIncidentController,
  createIncidentController,
  disassociateDroneController,
  getIncidentDashboardController,
  listAvailableDronesController,
} from '../controllers/incidentController.js';
import {
  startParticipantLocationController,
  stopParticipantLocationController,
  updateParticipantLocationController,
} from '../controllers/participantLocationController.js';
import {
  createInviteController,
  listInvitesController,
  revokeInviteController,
} from '../controllers/inviteController.js';
import {
  requireActiveIncident,
  requireIncidentOwner,
  requireIncidentSession,
  requireOrganizer,
} from '../middleware/auth.js';

export const incidentsRouter = Router();

// Create a new incident + organizer participant + initial invite
incidentsRouter.post('/', createIncidentController);

// Read incident dashboard (allowed in both ACTIVE and CLOSED for read-only review)
incidentsRouter.get('/:incidentId', requireIncidentSession, getIncidentDashboardController);

incidentsRouter.get('/:incidentId/collaboration', requireIncidentSession, getCollaborationController);
incidentsRouter.post(
  '/:incidentId/media',
  requireIncidentSession,
  requireActiveIncident,
  express.raw({ type: () => true, limit: '50mb' }),
  uploadMediaController,
);
incidentsRouter.get('/:incidentId/media/:mediaId/content', requireIncidentSession, getMediaContentController);
incidentsRouter.post(
  '/:incidentId/annotations',
  requireIncidentSession,
  requireActiveIncident,
  createAnnotationController,
);
incidentsRouter.delete(
  '/:incidentId/annotations/:annotationId',
  requireIncidentSession,
  requireActiveIncident,
  removeAnnotationController,
);

incidentsRouter.post(
  '/:incidentId/location/share',
  requireIncidentSession,
  requireActiveIncident,
  startParticipantLocationController,
);
incidentsRouter.put(
  '/:incidentId/location',
  requireIncidentSession,
  requireActiveIncident,
  updateParticipantLocationController,
);
incidentsRouter.delete(
  '/:incidentId/location/share',
  requireIncidentSession,
  requireActiveIncident,
  stopParticipantLocationController,
);

incidentsRouter.get(
  '/:incidentId/drones/available',
  requireIncidentSession,
  requireIncidentOwner,
  requireActiveIncident,
  listAvailableDronesController,
);
incidentsRouter.post(
  '/:incidentId/drones',
  requireIncidentSession,
  requireIncidentOwner,
  requireActiveIncident,
  associateDroneController,
);
incidentsRouter.delete(
  '/:incidentId/drones/:deviceId',
  requireIncidentSession,
  requireIncidentOwner,
  requireActiveIncident,
  disassociateDroneController,
);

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
