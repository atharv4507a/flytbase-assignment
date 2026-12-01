import { createInviteSchema, joinIncidentSchema } from '@flytbase/shared';
import { joinIncidentByInvite } from '../services/incidentService.js';
import {
  createInviteRecord,
  listInvitesForIncident,
  revokeInviteRecord,
  validateInviteToken,
} from '../services/inviteService.js';
import { parseWithSchema } from '../utils/errors.js';

export async function validateInviteController(req, res, next) {
  try {
    const { invite, incident } = await validateInviteToken(req.params.token);
    res.status(200).json({
      valid: true,
      incident: {
        id: incident._id.toString(),
        title: incident.title,
        description: incident.description,
        severity: incident.severity,
        status: incident.status,
        origin: incident.origin,
        createdAt: incident.createdAt,
      },
      invite: {
        id: invite._id.toString(),
        label: invite.label,
        expiresAt: invite.expiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function joinInviteController(req, res, next) {
  try {
    const input = parseWithSchema(joinIncidentSchema, req.body);
    const result = await joinIncidentByInvite({
      rawToken: req.params.token,
      displayName: input.displayName,
      responderTag: input.responderTag,
    });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listInvitesController(req, res, next) {
  try {
    const invites = await listInvitesForIncident(req.auth.incident._id);
    res.status(200).json({ invites });
  } catch (error) {
    next(error);
  }
}

export async function createInviteController(req, res, next) {
  try {
    const input = parseWithSchema(createInviteSchema, req.body ?? {});
    const result = await createInviteRecord({
      incidentId: req.auth.incident._id,
      createdByParticipantId: req.auth.participant._id,
      label: input.label,
      expiresInMinutes: input.expiresInMinutes,
    });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function revokeInviteController(req, res, next) {
  try {
    const invite = await revokeInviteRecord({
      incidentId: req.auth.incident._id,
      inviteId: req.params.inviteId,
    });
    res.status(200).json({ invite });
  } catch (error) {
    next(error);
  }
}
