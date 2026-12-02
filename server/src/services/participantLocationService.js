import { getFreshnessState } from '@flytbase/shared';
import { Participant, TimelineEvent } from '../models/index.js';
import { AppError } from '../utils/errors.js';

function assertActiveIncident(incident) {
  if (incident.status !== 'ACTIVE') {
    throw new AppError(403, 'Incident is closed. Location sharing is unavailable.', 'INCIDENT_CLOSED');
  }
}

function assertParticipantIncident(participant, incident) {
  if (participant.incidentId.toString() !== incident._id.toString()) {
    throw new AppError(403, 'Participant is not authorized for this incident.', 'CROSS_INCIDENT_FORBIDDEN');
  }
}

export function getParticipantLocationFreshness(participant, now = Date.now()) {
  return getFreshnessState({
    connected: participant.connectionState !== 'DISCONNECTED',
    available: participant.isLocationSharing && Boolean(participant.lastLocation),
    updatedAt: participant.lastLocation?.updatedAt,
    now,
  });
}

function participantLocationEvent(participant, incidentId, now = Date.now()) {
  const location = participant.lastLocation;
  if (!location || !participant.isLocationSharing) return null;
  return {
    incidentId: incidentId.toString(),
    participantId: participant._id.toString(),
    displayName: participant.displayName,
    lat: location.lat,
    lng: location.lng,
    accuracy: location.accuracy,
    sourceTimestamp: location.sourceTimestamp?.toISOString?.() ?? null,
    receivedAt: location.updatedAt.toISOString(),
    freshness: getParticipantLocationFreshness(participant, now),
  };
}

export function relayParticipantLocation(io, event) {
  if (!event?.incidentId) return false;
  io.to(`incident:${event.incidentId}`).emit('participant:location', event);
  return true;
}

export class ParticipantLocationService {
  constructor({ ParticipantModel = Participant, TimelineEventModel = TimelineEvent, now = () => new Date() } = {}) {
    this.ParticipantModel = ParticipantModel;
    this.TimelineEventModel = TimelineEventModel;
    this.now = now;
  }

  async startSharing({ incident, participant, location }) {
    assertParticipantIncident(participant, incident);
    assertActiveIncident(incident);
    const wasSharing = participant.isLocationSharing;
    const now = this.now();
    participant.isLocationSharing = true;
    participant.lastLocation = {
      lat: location.lat,
      lng: location.lng,
      accuracy: location.accuracy,
      source: 'GPS',
      sourceTimestamp: new Date(location.timestamp),
      updatedAt: now,
    };
    participant.locationState = 'LIVE';
    participant.connectionState = 'LIVE';
    await participant.save();

    if (!wasSharing) {
      try {
        await this.TimelineEventModel.create({
          incidentId: incident._id,
          actorId: participant._id,
          actorName: participant.displayName,
          eventType: 'PARTICIPANT_LOCATION_SHARING_STARTED',
          summary: `${participant.displayName} started sharing location.`,
          metadata: {},
        });
      } catch (error) {
        participant.isLocationSharing = false;
        participant.lastLocation = null;
        participant.locationState = 'UNAVAILABLE';
        await participant.save();
        throw error;
      }
    }

    return participantLocationEvent(participant, incident._id, now.getTime());
  }

  async updateLocation({ incident, participant, location }) {
    assertParticipantIncident(participant, incident);
    assertActiveIncident(incident);
    if (!participant.isLocationSharing) {
      throw new AppError(409, 'Start location sharing before sending location updates.', 'LOCATION_SHARING_NOT_STARTED');
    }
    const now = this.now();
    const sourceTimestamp = new Date(location.timestamp);
    const previousSourceTimestamp = participant.lastLocation?.sourceTimestamp;
    if (
      previousSourceTimestamp &&
      new Date(previousSourceTimestamp).getTime() > sourceTimestamp.getTime()
    ) {
      return participantLocationEvent(participant, incident._id, now.getTime());
    }
    participant.lastLocation = {
      lat: location.lat,
      lng: location.lng,
      accuracy: location.accuracy,
      source: 'GPS',
      sourceTimestamp,
      updatedAt: now,
    };
    participant.locationState = 'LIVE';
    participant.connectionState = 'LIVE';
    await participant.save();
    return participantLocationEvent(participant, incident._id, now.getTime());
  }

  async stopSharing({ incident, participant }) {
    assertParticipantIncident(participant, incident);
    assertActiveIncident(incident);
    const wasSharing = participant.isLocationSharing;
    participant.isLocationSharing = false;
    participant.lastLocation = null;
    participant.locationState = 'UNAVAILABLE';
    await participant.save();

    if (wasSharing) {
      await this.TimelineEventModel.create({
        incidentId: incident._id,
        actorId: participant._id,
        actorName: participant.displayName,
        eventType: 'PARTICIPANT_LOCATION_SHARING_STOPPED',
        summary: `${participant.displayName} stopped sharing location.`,
        metadata: {},
      });
    }
    return { incidentId: incident._id.toString(), participantId: participant._id.toString(), sharing: false };
  }
}