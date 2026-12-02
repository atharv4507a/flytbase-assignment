import { Incident, Participant, TimelineEvent } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { getParticipantLocationFreshness } from './participantLocationService.js';
import { generateSecureToken, hashToken, pickParticipantColor } from '../utils/tokens.js';
import {
  atomicallyClaimInvite,
  createInviteRecord,
  finalizeConsumedInvite,
  listInvitesForIncident,
  releaseConsumedInvite,
  revokeAllIncidentInvites,
} from './inviteService.js';

export async function createIncidentWithOrganizer({
  title,
  description,
  severity,
  origin,
  organizerName,
  organizerTag,
}) {
  const incident = await Incident.create({
    title,
    description,
    severity,
    origin,
    status: 'ACTIVE',
  });

  const sessionToken = generateSecureToken();
  const sessionTokenHash = hashToken(sessionToken);

  const organizer = await Participant.create({
    incidentId: incident._id,
    displayName: organizerName,
    role: 'ORGANIZER',
    responderTag: organizerTag || 'Commander',
    color: pickParticipantColor(0),
    sessionTokenHash,
    connectionState: 'LIVE',
    locationState: 'UNAVAILABLE',
  });

  incident.createdByParticipantId = organizer._id;
  await incident.save();

  const initialInvite = await createInviteRecord({
    incidentId: incident._id,
    createdByParticipantId: organizer._id,
    label: 'Initial Responder Invite',
  });

  await TimelineEvent.create({
    incidentId: incident._id,
    actorId: organizer._id,
    actorName: organizer.displayName,
    eventType: 'INCIDENT_CREATED',
    summary: `Incident "${incident.title}" created by ${organizer.displayName}.`,
    metadata: {
      severity: incident.severity,
      origin: incident.origin,
    },
  });

  return {
    incident: incident.toJSON(),
    participant: organizer.toJSON(),
    sessionToken,
    initialInvite,
  };
}

export async function joinIncidentByInvite({ rawToken, displayName, responderTag }) {
  const { invite, incident } = await atomicallyClaimInvite({ rawToken });

  let participant;
  try {
    const existingCount = await Participant.countDocuments({ incidentId: incident._id });
    const sessionToken = generateSecureToken();
    const sessionTokenHash = hashToken(sessionToken);

    participant = await Participant.create({
      incidentId: incident._id,
      inviteLinkId: invite._id,
      displayName,
      role: 'RESPONDER',
      responderTag: responderTag || 'Responder',
      color: pickParticipantColor(existingCount),
      sessionTokenHash,
      connectionState: 'LIVE',
      locationState: 'UNAVAILABLE',
    });

    await TimelineEvent.create({
      incidentId: incident._id,
      actorId: participant._id,
      actorName: participant.displayName,
      eventType: 'PARTICIPANT_JOINED',
      summary: `${participant.displayName} (${participant.responderTag || 'Responder'}) joined the incident.`,
      metadata: {
        role: participant.role,
        responderTag: participant.responderTag,
      },
    });

    await finalizeConsumedInvite(invite._id, participant._id);

    return {
      incident: incident.toJSON(),
      participant: participant.toJSON(),
      sessionToken,
    };
  } catch (error) {
    if (participant?._id) {
      await Participant.deleteOne({ _id: participant._id, incidentId: incident._id });
    }
    await releaseConsumedInvite(invite._id);
    throw error;
  }
}

export async function getIncidentDashboard({ incident, participant }) {
  const [participants, timelineEvents, invites] = await Promise.all([
    Participant.find({ incidentId: incident._id }).sort({ joinedAt: 1 }),
    TimelineEvent.find({ incidentId: incident._id }).sort({ createdAt: 1 }),
    participant.role === 'ORGANIZER'
      ? listInvitesForIncident(incident._id)
      : Promise.resolve([]),
  ]);

  return {
    incident: incident.toJSON(),
    currentParticipant: participant.toJSON(),
    participants: participants.map((p) => {
      const participantView = p.toJSON();
      participantView.locationState = getParticipantLocationFreshness(p);
      if (!p.isLocationSharing) participantView.lastLocation = null;
      return participantView;
    }),
    invites,
    timelineEvents: timelineEvents.map((ev) => ev.toJSON()),
    readOnly: incident.status === 'CLOSED',
  };
}

export async function closeIncidentByOrganizer({ incident, organizer }) {
  if (incident.status === 'CLOSED') {
    throw new AppError(409, 'Incident is already closed.', 'ALREADY_CLOSED');
  }

  const closedAt = new Date();
  incident.status = 'CLOSED';
  incident.closedAt = closedAt;
  incident.closedByParticipantId = organizer._id;
  await incident.save();

  const stoppedLocationShares = await Participant.updateMany(
    { incidentId: incident._id, isLocationSharing: true },
    { $set: { isLocationSharing: false, locationState: 'UNAVAILABLE', lastLocation: null } },
  );

  const revokedInvitesCount = await revokeAllIncidentInvites(incident._id, closedAt);

  const timelineEvent = await TimelineEvent.create({
    incidentId: incident._id,
    actorId: organizer._id,
    actorName: organizer.displayName,
    eventType: 'INCIDENT_CLOSED',
    summary: `Incident closed by ${organizer.displayName}. Active invitations revoked (${revokedInvitesCount}).`,
    metadata: {
      closedAt,
      revokedInvitesCount,
      stoppedLocationShares: stoppedLocationShares.modifiedCount ?? 0,
    },
  });

  return {
    incident: incident.toJSON(),
    revokedInvitesCount,
    timelineEvent: timelineEvent.toJSON(),
  };
}
