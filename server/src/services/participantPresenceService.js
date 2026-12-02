import { Participant } from '../models/index.js';

export class ParticipantPresenceService {
  constructor({ ParticipantModel = Participant, io, now = () => new Date() }) {
    this.ParticipantModel = ParticipantModel;
    this.io = io;
    this.now = now;
    this.socketsByParticipant = new Map();
  }

  async connected({ participantId, incidentId }, socketId) {
    let sockets = this.socketsByParticipant.get(participantId);
    if (!sockets) {
      sockets = new Set();
      this.socketsByParticipant.set(participantId, sockets);
    }
    const wasOnline = sockets.size > 0;
    sockets.add(socketId);
    if (wasOnline) return;
    await this.updateAndPublish(participantId, incidentId, 'LIVE');
  }

  async disconnected({ participantId, incidentId }, socketId) {
    const sockets = this.socketsByParticipant.get(participantId);
    if (!sockets) return;
    sockets.delete(socketId);
    if (sockets.size > 0) return;
    this.socketsByParticipant.delete(participantId);
    await this.updateAndPublish(participantId, incidentId, 'DISCONNECTED');
  }

  async updateAndPublish(participantId, incidentId, connectionState) {
    const participant = await this.ParticipantModel.findById(participantId);
    if (!participant) return;
    participant.connectionState = connectionState;
    participant.lastSeenAt = this.now();
    participant.locationState = participant.isLocationSharing
      ? connectionState
      : 'UNAVAILABLE';
    await participant.save();

    this.io.to(`incident:${incidentId}`).emit('participant:connection', {
      incidentId,
      participantId,
      connectionState,
      locationState: participant.locationState,
      receivedAt: participant.lastSeenAt.toISOString(),
    });
  }
}