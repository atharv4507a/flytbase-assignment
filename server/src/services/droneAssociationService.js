
import { Drone, Incident, TimelineEvent } from '../models/index.js';
import { getFreshnessState } from '@flytbase/shared';
import { AppError } from '../utils/errors.js';

export function incidentDroneFilter(incidentId) {
  return { incidentId };
}

export function authorizeDroneAssociation({ incident, participant, requireActive = true }) {
  const isOwner =
    participant?.role === 'ORGANIZER' &&
    incident?.createdByParticipantId?.toString() === participant?._id?.toString();
  if (!isOwner) {
    throw new AppError(403, 'Only the incident owner can manage its drones.', 'INCIDENT_OWNER_ONLY');
  }
  if (requireActive && incident.status !== 'ACTIVE') {
    throw new AppError(403, 'Incident is closed. Drone associations are read-only.', 'INCIDENT_CLOSED');
  }
}

export function telemetryFreshness(telemetry, simulatorConnected, now = Date.now()) {
  const receivedAt = Object.values(telemetry ?? {})
    .map((item) => item?.receivedAt)
    .map((value) => value instanceof Date ? value : new Date(value))
    .filter((value) => Number.isFinite(value.getTime()))
    .sort((left, right) => right.getTime() - left.getTime())[0];
  return getFreshnessState({
    connected: simulatorConnected,
    available: Boolean(receivedAt),
    updatedAt: receivedAt,
    now,
  });
}

function toDroneView(association, gateway) {
  const current = gateway?.getDeviceData(association.simulatorDeviceId) ?? {
    device: null,
    snapshot: null,
    telemetry: {},
    simulatorConnected: false,
  };
  const telemetry = current.telemetry ?? {};
  const positionEnvelope = telemetry.global_position?.raw;
  const flightEnvelope = telemetry.flight_status?.raw;
  const batteryEnvelope = telemetry.battery?.raw;
  const videoEnvelope = telemetry.video?.raw;
  const snapshot = current.snapshot;

  return {
    id: association._id?.toString(),
    simulatorDeviceId: association.simulatorDeviceId,
    callsign: association.callsign,
    name: current.device?.name ?? association.callsign,
    snapshot,
    telemetry,
    position: positionEnvelope?.position ?? (snapshot ? {
      latitude: snapshot.latitude,
      longitude: snapshot.longitude,
      height: snapshot.height,
      elevation: null,
    } : null),
    battery: batteryEnvelope ?? (snapshot ? { percent: snapshot.battery } : null),
    flightStatus: flightEnvelope ?? (snapshot ? { flight_status: snapshot.status } : null),
    video: videoEnvelope ?? null,
    telemetryState: telemetryFreshness(telemetry, current.simulatorConnected),
    positionState: telemetryFreshness(
      telemetry.global_position ? { global_position: telemetry.global_position } : {},
      current.simulatorConnected,
    ),
    videoState: !current.simulatorConnected
      ? 'DISCONNECTED'
      : !videoEnvelope || videoEnvelope.enabled !== true || !videoEnvelope.url
        ? 'UNAVAILABLE'
        : 'LIVE',
    simulatorConnected: current.simulatorConnected,
  };
}

function queryLean(query) {
  return typeof query?.lean === 'function' ? query.lean() : query;
}

export class DroneAssociationService {
  constructor({
    DroneModel = Drone,
    IncidentModel = Incident,
    TimelineEventModel = TimelineEvent,
    gateway,
    onAssociationChange = () => undefined,
  }) {
    this.DroneModel = DroneModel;
    this.IncidentModel = IncidentModel;
    this.TimelineEventModel = TimelineEventModel;
    this.gateway = gateway;
    this.onAssociationChange = onAssociationChange;
    this.associationByDevice = new Map();
    this.activeIncidentIds = new Set();
  }

  async loadAssociations() {
    const records = await queryLean(
      this.DroneModel.find({ simulatorDeviceId: { $type: 'string' } }),
    );
    this.associationByDevice.clear();
    for (const record of records) {
      this.associationByDevice.set(record.simulatorDeviceId, record.incidentId.toString());
    }
    const incidentIds = [...new Set(records.map((record) => record.incidentId.toString()))];
    const activeIncidents = incidentIds.length
      ? await queryLean(this.IncidentModel.find({
          _id: { $in: incidentIds },
          status: 'ACTIVE',
        }).select('_id'))
      : [];
    this.activeIncidentIds = new Set(activeIncidents.map((incident) => incident._id.toString()));
    return records.length;
  }

  incidentIdForDevice(deviceId) {
    const incidentId = this.associationByDevice.get(deviceId);
    return incidentId && this.activeIncidentIds.has(incidentId) ? incidentId : null;
  }

  associatedDeviceIds() {
    return [...this.associationByDevice.keys()].filter((deviceId) => this.incidentIdForDevice(deviceId));
  }

  markIncidentClosed(incidentId) {
    this.activeIncidentIds.delete(incidentId.toString());
  }

  async listForIncident({ incident }) {
    const records = await queryLean(this.DroneModel.find(incidentDroneFilter(incident._id)));
    const gateway = incident.status === 'ACTIVE' ? this.gateway : null;
    return records.map((record) => toDroneView(record, gateway));
  }


  async listAvailable({ incident, participant }) {
    authorizeDroneAssociation({ incident, participant });

    const inventory = (this.gateway?.getDevices() ?? [])
      .filter((device) => device.type === 'drone');

    const ids = inventory.map((device) => device.id);

    const associated = ids.length
      ? await queryLean(
          this.DroneModel.find({
            simulatorDeviceId: { $in: ids },
          })
        )
      : [];

    const incidentIds = [
      ...new Set(
        associated.map((record) => record.incidentId.toString())
      ),
    ];

    const activeIncidents = incidentIds.length
      ? await queryLean(
          this.IncidentModel.find({
            _id: { $in: incidentIds },
            status: 'ACTIVE',
          }).select('_id')
        )
      : [];

    const activeIncidentIds = new Set(
      activeIncidents.map((item) => item._id.toString())
    );

    const associatedIds = new Set(
      associated
        .filter((record) =>
          activeIncidentIds.has(record.incidentId.toString())
        )
        .map((record) => record.simulatorDeviceId)
    );

    return {
      simulatorConnected: Boolean(this.gateway?.connected),
      drones: inventory.filter(
        (device) => !associatedIds.has(device.id)
      ),
    };
  }


  async associate({ incident, participant, deviceId }) {
    authorizeDroneAssociation({ incident, participant });
    if (typeof deviceId !== 'string' || !deviceId.trim()) {
      throw new AppError(400, 'A simulator device ID is required.', 'INVALID_DEVICE_ID');
    }
    const device = this.gateway?.getDevices().find((item) => item.id === deviceId && item.type === 'drone');
    if (!device) {
      throw new AppError(404, 'Simulator drone is unavailable.', 'SIMULATOR_DRONE_NOT_FOUND');
    }

    const existing = await this.DroneModel.findOne({ simulatorDeviceId: deviceId });
    if (existing) {
      if (existing.incidentId.toString() === incident._id.toString()) {
        return toDroneView(existing, this.gateway);
      }
      throw new AppError(409, 'This simulator drone is already associated with another incident.', 'DRONE_ALREADY_ASSOCIATED');
    }

    let association;
    try {
      association = await this.DroneModel.create({
        incidentId: incident._id,
        simulatorDeviceId: device.id,
        callsign: device.id,
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw new AppError(409, 'This simulator drone is already associated with another incident.', 'DRONE_ALREADY_ASSOCIATED');
      }
      throw error;
    }

    this.associationByDevice.set(device.id, incident._id.toString());
    this.activeIncidentIds.add(incident._id.toString());
    try {
      await this.TimelineEventModel.create({
        incidentId: incident._id,
        actorId: participant._id,
        actorName: participant.displayName,
        eventType: 'DRONE_ASSOCIATED',
        summary: `${device.name} was associated with the incident.`,
        metadata: { simulatorDeviceId: device.id, deviceName: device.name },
      });
    } catch (error) {
      await this.DroneModel.deleteOne({ _id: association._id, incidentId: incident._id });
      this.associationByDevice.delete(device.id);
      throw error;
    }
    const drone = toDroneView(association, this.gateway);
    this.onAssociationChange({
      incidentId: incident._id.toString(),
      action: 'associated',
      drone,
    });
    return drone;
  }

  async disassociate({ incident, participant, deviceId }) {
    authorizeDroneAssociation({ incident, participant });
    const association = await this.DroneModel.findOneAndDelete({
      ...incidentDroneFilter(incident._id),
      simulatorDeviceId: deviceId,
    });
    if (!association) {
      throw new AppError(404, 'Drone is not associated with this incident.', 'DRONE_ASSOCIATION_NOT_FOUND');
    }

    this.associationByDevice.delete(deviceId);
    try {
      await this.TimelineEventModel.create({
        incidentId: incident._id,
        actorId: participant._id,
        actorName: participant.displayName,
        eventType: 'DRONE_DISASSOCIATED',
        summary: `${association.callsign} was disassociated from the incident.`,
        metadata: { simulatorDeviceId: deviceId },
      });
    } catch (error) {
      const restored = await this.DroneModel.create(association.toObject?.() ?? association);
      this.associationByDevice.set(deviceId, restored.incidentId.toString());
      throw error;
    }
    this.onAssociationChange({
      incidentId: incident._id.toString(),
      action: 'disassociated',
      deviceId,
    });
    return { simulatorDeviceId: deviceId, disassociated: true };
  }
}

export function relayDroneTelemetry(io, associationService, envelope) {
  const incidentId = associationService.incidentIdForDevice(envelope.deviceId);
  if (!incidentId) return false;
  io.to(`incident:${incidentId}`).emit('drone:telemetry', { incidentId, ...envelope });
  return true;
}
