import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createTelemetryEnvelope,
  parseSimulatorTopic,
  SimulatorGateway,
} from '../src/services/simulatorGateway.js';
import {
  authorizeDroneAssociation,
  DroneAssociationService,
  incidentDroneFilter,
  relayDroneTelemetry,
} from '../src/services/droneAssociationService.js';
import { requireIncidentOwner } from '../src/middleware/auth.js';
import { getFreshnessState, participantLocationUpdateSchema } from '@flytbase/shared';
import {
  getParticipantLocationFreshness,
  ParticipantLocationService,
  relayParticipantLocation,
} from '../src/services/participantLocationService.js';
import { ParticipantPresenceService } from '../src/services/participantPresenceService.js';

function makeQuery(value) {
  return {
    select() {
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
  };
}

function matches(record, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '_id' && condition?.$in) return condition.$in.includes(record._id);
    if (condition && typeof condition === 'object' && '$in' in condition) {
      return condition.$in.includes(record[key]);
    }
    if (condition && typeof condition === 'object' && '$type' in condition) {
      return condition.$type === 'string' && typeof record[key] === 'string';
    }
    return record[key]?.toString() === condition?.toString();
  });
}

function makeService(seed = []) {
  const records = new Map(seed.map((record) => [record._id, { ...record }]));
  const timeline = [];
  let nextId = seed.length;
  const DroneModel = {
    find(filter) {
      return makeQuery([...records.values()].filter((record) => matches(record, filter)));
    },
    async findOne(filter) {
      return [...records.values()].find((record) => matches(record, filter)) ?? null;
    },
    async create(record) {
      if ([...records.values()].some((item) => item.simulatorDeviceId === record.simulatorDeviceId)) {
        const error = new Error('duplicate simulator device');
        error.code = 11000;
        throw error;
      }
      const saved = { ...record, _id: `drone-record-${++nextId}` };
      records.set(saved._id, saved);
      return saved;
    },
    async deleteOne(filter) {
      records.delete(filter._id);
    },
    async findOneAndDelete(filter) {
      const record = [...records.values()].find((item) => matches(item, filter));
      if (record) records.delete(record._id);
      return record ?? null;
    },
  };
  const IncidentModel = {
    find(filter) {
      const ids = filter._id?.$in ?? [];
      return makeQuery(ids.filter((id) => filter.status === 'ACTIVE' && id === 'incident-a').map((id) => ({ _id: id })));
    },
  };
  const TimelineEventModel = {
    async create(event) {
      timeline.push(event);
      return event;
    },
  };
  const gateway = {
    connected: true,
    getDevices: () => [
      { id: 'drone-1', type: 'drone', name: 'Drone 1' },
      { id: 'drone-2', type: 'drone', name: 'Drone 2' },
      { id: 'dock-1', type: 'dock', name: 'Dock 1' },
    ],
    getDeviceData: (deviceId) => ({
      device: { id: deviceId, type: 'drone', name: deviceId },
      snapshot: null,
      telemetry: {},
      simulatorConnected: true,
    }),
  };
  const service = new DroneAssociationService({ DroneModel, IncidentModel, TimelineEventModel, gateway });
  return { service, records, timeline, DroneModel };
}

const incidentA = { _id: 'incident-a', createdByParticipantId: 'owner-a', status: 'ACTIVE' };
const ownerA = { _id: 'owner-a', role: 'ORGANIZER', displayName: 'Owner A' };

describe('simulator telemetry parsing', () => {
  it('accepts unknown telemetry attributes and preserves dynamic raw fields', () => {
    const topic = parseSimulatorTopic('flytbase/drone-1/telemetry/custom_sensor_v7');
    assert.deepEqual(topic, {
      orgId: 'flytbase',
      deviceId: 'drone-1',
      attribute: 'custom_sensor_v7',
    });
    assert.equal(parseSimulatorTopic('other/drone-1/telemetry/battery'), null);
    assert.equal(parseSimulatorTopic('bad/topic'), null);

    const raw = { temperature_c: 22.75, nested: { quality: 'nominal' }, future_field: [1, 2] };
    const envelope = createTelemetryEnvelope({
      deviceId: topic.deviceId,
      attribute: topic.attribute,
      payload: { ...raw, timestamp: 1234 },
      receivedAt: new Date('2026-01-02T03:04:05.000Z'),
    });
    assert.equal(envelope.receivedAt, '2026-01-02T03:04:05.000Z');
    assert.equal(envelope.sourceTimestamp, 1234);
    assert.deepEqual(envelope.raw, { ...raw, timestamp: 1234 });
  });

  it('authenticates as a cockpit client and resubscribes after a server disconnect', async () => {
    const listeners = new Map();
    const emitted = [];
    const fakeSocket = {
      connected: false,
      active: true,
      connectCalls: 0,
      on(event, handler) {
        listeners.set(event, handler);
        return this;
      },
      onAny(handler) {
        this.anyHandler = handler;
        return this;
      },
      emit(event, payload) {
        emitted.push({ event, payload });
      },
      connect() {
        this.connectCalls += 1;
      },
      disconnect() {},
      removeAllListeners() {
        listeners.clear();
        this.anyHandler = null;
      },
      fire(event, ...args) {
        listeners.get(event)?.(...args);
      },
    };
    let handshakeOptions;
    let retry;
    const telemetry = [];
    const removedDevices = [];
    const gateway = new SimulatorGateway({
      url: 'http://localhost:4000',
      socketFactory: (_url, options) => {
        handshakeOptions = options;
        return fakeSocket;
      },
      fetchImpl: async (url) => ({
        ok: true,
        json: async () => url.endsWith('/api/devices')
          ? { devices: [{ id: 'drone-1', type: 'drone', name: 'Drone 1' }] }
          : { drones: { 'drone-1': { status: 'standby' } } },
      }),
      onTelemetry: (envelope) => telemetry.push(envelope),
      onDeviceRemoved: (deviceId) => removedDevices.push(deviceId),
      setTimeoutFn: (callback) => {
        retry = callback;
        return 1;
      },
      clearTimeoutFn: () => undefined,
    });

    await gateway.start();
    assert.deepEqual(handshakeOptions.auth, { 'org-id': 'flytbase' });
    assert.equal(fakeSocket.connectCalls, 1);

    fakeSocket.connected = true;
    fakeSocket.fire('connect');
    const firstSubscriptions = emitted.filter((item) => item.event === 'Subscribe');
    assert.equal(firstSubscriptions[0].payload.topic, 'devices');
    assert.ok(firstSubscriptions.some((item) => item.payload.topic === 'flytbase/drone-1/telemetry/video'));

    fakeSocket.anyHandler('flytbase/drone-1/telemetry/future_attribute', { custom: 42 });
    assert.equal(telemetry[0].attribute, 'future_attribute');
    assert.deepEqual(telemetry[0].raw, { custom: 42 });

    fakeSocket.connected = false;
    fakeSocket.fire('disconnect', 'io server disconnect');
    retry();
    assert.equal(fakeSocket.connectCalls, 2);
    fakeSocket.connected = true;
    fakeSocket.fire('connect');
    assert.equal(emitted.filter((item) => item.event === 'Subscribe' && item.payload.topic === 'devices').length, 2);

    fakeSocket.anyHandler('devices', []);
    assert.equal(removedDevices[0], 'drone-1');
    assert.equal(emitted.filter((item) => item.event === 'Unsubscribe').length, 7);

    gateway.stop();
  });
});

describe('drone association security and isolation', () => {
  it('requires the incident owner and an active incident for changes', () => {
    assert.doesNotThrow(() => authorizeDroneAssociation({ incident: incidentA, participant: ownerA }));
    assert.throws(
      () => authorizeDroneAssociation({ incident: incidentA, participant: { _id: 'responder', role: 'RESPONDER' } }),
      { code: 'INCIDENT_OWNER_ONLY' },
    );
    assert.throws(
      () => authorizeDroneAssociation({
        incident: { ...incidentA, status: 'CLOSED' },
        participant: ownerA,
      }),
      { code: 'INCIDENT_CLOSED' },
    );
  });

  it('enforces owner identity in the route middleware', () => {
    let ownerError = null;
    requireIncidentOwner({ auth: { incident: incidentA, participant: ownerA } }, null, (error) => {
      ownerError = error ?? null;
    });
    assert.equal(ownerError, null);

    let responderError = null;
    requireIncidentOwner({
      auth: { incident: incidentA, participant: { _id: 'responder', role: 'RESPONDER' } },
    }, null, (error) => {
      responderError = error;
    });
    assert.equal(responderError.code, 'INCIDENT_OWNER_ONLY');
  });

  it('queries associations by incident and relays only to the associated active room', async () => {
    const { service, DroneModel } = makeService([
      { _id: 'association-a', incidentId: 'incident-a', simulatorDeviceId: 'drone-1', callsign: 'drone-1' },
      { _id: 'association-b', incidentId: 'incident-b', simulatorDeviceId: 'drone-2', callsign: 'drone-2' },
    ]);
    const filter = incidentDroneFilter(incidentA._id);
    assert.deepEqual(filter, { incidentId: 'incident-a' });
    assert.equal((await service.listForIncident({ incident: incidentA })).length, 1);

    await service.loadAssociations();
    const emitted = [];
    const io = { to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) };
    const envelope = { deviceId: 'drone-1', attribute: 'battery', receivedAt: new Date().toISOString(), sourceTimestamp: null, raw: { percent: 73 } };
    assert.equal(relayDroneTelemetry(io, service, envelope), true);
    assert.equal(relayDroneTelemetry(io, service, { ...envelope, deviceId: 'drone-2' }), false);
    assert.deepEqual(emitted.map((item) => item.room), ['incident:incident-a']);
    assert.equal(emitted[0].event, 'drone:telemetry');
    assert.deepEqual(emitted[0].payload.raw, { percent: 73 });
    assert.equal(typeof DroneModel.find, 'function');
  });

  it('only associates simulator drones and records association history', async () => {
    const { service, timeline } = makeService();
    const result = await service.associate({ incident: incidentA, participant: ownerA, deviceId: 'drone-1' });
    assert.equal(result.simulatorDeviceId, 'drone-1');
    assert.equal(service.incidentIdForDevice('drone-1'), 'incident-a');
    assert.equal(timeline[0].eventType, 'DRONE_ASSOCIATED');
    await assert.rejects(
      service.associate({ incident: { ...incidentA, _id: 'incident-b', createdByParticipantId: 'owner-b' }, participant: { _id: 'owner-b', role: 'ORGANIZER', displayName: 'Owner B' }, deviceId: 'drone-1' }),
      { code: 'DRONE_ALREADY_ASSOCIATED' },
    );
  });

  it('stops relaying a device after it is disassociated and records the removal', async () => {
    const { service, timeline } = makeService([
      { _id: 'association-a', incidentId: 'incident-a', simulatorDeviceId: 'drone-1', callsign: 'drone-1' },
    ]);
    await service.loadAssociations();
    const emitted = [];
    const io = { to: (room) => ({ emit: (event) => emitted.push({ room, event }) }) };
    const envelope = { deviceId: 'drone-1', attribute: 'battery', raw: { percent: 73 } };
    assert.equal(relayDroneTelemetry(io, service, envelope), true);

    await service.disassociate({ incident: incidentA, participant: ownerA, deviceId: 'drone-1' });
    assert.equal(relayDroneTelemetry(io, service, envelope), false);
    assert.equal(emitted.length, 1);
    assert.equal(timeline[0].eventType, 'DRONE_DISASSOCIATED');
  });

  it('does not expose current simulator telemetry or video in closed incident history', async () => {
    const { service } = makeService([
      { _id: 'association-a', incidentId: 'incident-a', simulatorDeviceId: 'drone-1', callsign: 'drone-1' },
    ]);
    const closedIncident = { ...incidentA, status: 'CLOSED' };
    const [drone] = await service.listForIncident({ incident: closedIncident });
    assert.equal(drone.simulatorConnected, false);
    assert.equal(drone.position, null);
    assert.equal(drone.video, null);
    assert.deepEqual(drone.telemetry, {});
  });
});

describe('participant location sharing', () => {
  it('rejects invalid coordinates, accuracy, and future timestamps', () => {
    const valid = { lat: 18.52, lng: 73.85, accuracy: 5, timestamp: Date.now() };
    assert.equal(participantLocationUpdateSchema.safeParse(valid).success, true);
    assert.equal(participantLocationUpdateSchema.safeParse({ ...valid, lat: 91 }).success, false);
    assert.equal(participantLocationUpdateSchema.safeParse({ ...valid, lng: -181 }).success, false);
    assert.equal(participantLocationUpdateSchema.safeParse({ ...valid, accuracy: -1 }).success, false);
    assert.equal(participantLocationUpdateSchema.safeParse({ ...valid, timestamp: Date.now() + 120000 }).success, false);
  });

  it('derives freshness consistently from date objects, strings, and epoch milliseconds', () => {
    const updatedAt = Date.parse('2026-12-02T00:00:00.000Z');
    const now = updatedAt + 4000;
    for (const timestamp of [updatedAt, new Date(updatedAt), new Date(updatedAt).toISOString()]) {
      assert.equal(getFreshnessState({ connected: true, available: true, updatedAt: timestamp, now }), 'LIVE');
    }
    assert.equal(getFreshnessState({ connected: true, available: true, updatedAt, now: updatedAt + 10000 }), 'DELAYED');
    assert.equal(getFreshnessState({ connected: true, available: true, updatedAt, now: updatedAt + 20000 }), 'STALE');
  });

  it('enforces active incident membership and derives all five freshness states', async () => {
    const baseTime = new Date('2026-12-02T00:00:00.000Z');
    const participant = {
      _id: 'participant-a',
      incidentId: 'incident-a',
      displayName: 'Responder A',
      connectionState: 'LIVE',
      isLocationSharing: false,
      save: async () => undefined,
    };
    const timeline = [];
    const service = new ParticipantLocationService({
      ParticipantModel: {},
      TimelineEventModel: { create: async (event) => timeline.push(event) },
      now: () => baseTime,
    });
    const location = { lat: 18.52, lng: 73.85, accuracy: 4, timestamp: baseTime.getTime() };
    const started = await service.startSharing({
      incident: incidentA,
      participant,
      location,
    });
    assert.equal(started.freshness, 'LIVE');
    assert.equal(participant.lastLocation.lat, location.lat);
    assert.equal(participant.lastLocation.sourceTimestamp.getTime(), location.timestamp);
    assert.equal(timeline.filter((event) => event.eventType === 'PARTICIPANT_LOCATION_SHARING_STARTED').length, 1);

    const updated = await service.updateLocation({ incident: incidentA, participant, location });
    assert.equal(updated.freshness, 'LIVE');
    assert.equal(timeline.length, 1, 'high-frequency location updates do not append timeline rows');
    const latestSourceTimestamp = participant.lastLocation.sourceTimestamp.getTime();
    await service.updateLocation({
      incident: incidentA,
      participant,
      location: { ...location, lat: 1, timestamp: location.timestamp - 1000 },
    });
    assert.equal(participant.lastLocation.lat, location.lat);
    assert.equal(participant.lastLocation.sourceTimestamp.getTime(), latestSourceTimestamp);

    await assert.rejects(
      service.updateLocation({ incident: { ...incidentA, _id: 'incident-b' }, participant, location }),
      { code: 'CROSS_INCIDENT_FORBIDDEN' },
    );
    await assert.rejects(
      service.updateLocation({ incident: { ...incidentA, status: 'CLOSED' }, participant, location }),
      { code: 'INCIDENT_CLOSED' },
    );

    const stopped = await service.stopSharing({ incident: incidentA, participant });
    assert.equal(stopped.sharing, false);
    assert.equal(participant.lastLocation, null);
    assert.equal(timeline.filter((event) => event.eventType === 'PARTICIPANT_LOCATION_SHARING_STOPPED').length, 1);

    const states = [
      getParticipantLocationFreshness({ isLocationSharing: false, lastLocation: null, connectionState: 'LIVE' }, baseTime.getTime()),
      getParticipantLocationFreshness({ isLocationSharing: true, connectionState: 'DISCONNECTED', lastLocation: { updatedAt: baseTime } }, baseTime.getTime()),
      getParticipantLocationFreshness({ isLocationSharing: true, connectionState: 'LIVE', lastLocation: { updatedAt: baseTime } }, baseTime.getTime() + 4000),
      getParticipantLocationFreshness({ isLocationSharing: true, connectionState: 'LIVE', lastLocation: { updatedAt: baseTime } }, baseTime.getTime() + 10000),
      getParticipantLocationFreshness({ isLocationSharing: true, connectionState: 'LIVE', lastLocation: { updatedAt: baseTime } }, baseTime.getTime() + 20000),
    ];
    assert.deepEqual(states, ['UNAVAILABLE', 'DISCONNECTED', 'LIVE', 'DELAYED', 'STALE']);
  });

  it('relays participant positions only to the same incident room', () => {
    const emissions = [];
    const io = { to: (room) => ({ emit: (event, payload) => emissions.push({ room, event, payload }) }) };
    relayParticipantLocation(io, { incidentId: 'incident-a', participantId: 'participant-a', lat: 1, lng: 2 });
    relayParticipantLocation(io, { incidentId: 'incident-b', participantId: 'participant-b', lat: 3, lng: 4 });
    assert.deepEqual(emissions.map((entry) => entry.room), ['incident:incident-a', 'incident:incident-b']);
    assert.ok(emissions.every((entry) => entry.event === 'participant:location'));
  });

  it('keeps multi-tab presence live until the participant disconnects from the final socket', async () => {
    const states = [];
    const participant = {
      isLocationSharing: true,
      save: async () => undefined,
    };
    const io = { to: (room) => ({ emit: (event, payload) => states.push({ room, event, payload }) }) };
    const presence = new ParticipantPresenceService({
      ParticipantModel: { findById: async () => participant },
      io,
      now: () => new Date('2026-12-02T00:00:00.000Z'),
    });
    const identity = { participantId: 'participant-a', incidentId: 'incident-a' };
    await presence.connected(identity, 'socket-a');
    await presence.connected(identity, 'socket-b');
    await presence.disconnected(identity, 'socket-a');
    assert.deepEqual(states.map((state) => state.payload.connectionState), ['LIVE']);
    await presence.disconnected(identity, 'socket-b');
    assert.deepEqual(states.map((state) => state.payload.connectionState), ['LIVE', 'DISCONNECTED']);
    assert.ok(states.every((state) => state.room === 'incident:incident-a'));
  });
});