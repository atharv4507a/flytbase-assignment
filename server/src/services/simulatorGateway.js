import { io } from 'socket.io-client';

export const SIMULATOR_DRONE_ATTRIBUTES = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
];

export function parseSimulatorTopic(topic, orgId = 'flytbase') {
  if (typeof topic !== 'string') return null;
  const match = topic.match(/^([^/]+)\/([^/]+)\/telemetry\/(.+)$/);
  if (!match || match[1] !== orgId) return null;
  return { orgId: match[1], deviceId: match[2], attribute: match[3] };
}

export function getSourceTimestamp(payload) {
  if (!payload || typeof payload !== 'object') return null;
  return payload.timestamp ?? payload.device_heartbeat_timestamp ?? payload.system_time ?? null;
}

export function createTelemetryEnvelope({ deviceId, attribute, payload, receivedAt = new Date() }) {
  return {
    deviceId,
    attribute,
    receivedAt: receivedAt instanceof Date ? receivedAt.toISOString() : new Date(receivedAt).toISOString(),
    sourceTimestamp: getSourceTimestamp(payload),
    raw: payload,
  };
}

export class SimulatorGateway {
  constructor({
    url = 'http://localhost:4000',
    orgId = 'flytbase',
    fetchImpl = globalThis.fetch,
    socketFactory = io,
    onTelemetry = () => undefined,
    onConnectionChange = () => undefined,
    onDeviceRemoved = () => undefined,
    onError = (error) => console.warn('[simulator] Gateway error:', error),
    retryDelayMs = 2000,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
  } = {}) {
    this.url = url.replace(/\/+$/, '');
    this.orgId = orgId;
    this.fetchImpl = fetchImpl;
    this.socketFactory = socketFactory;
    this.onTelemetry = onTelemetry;
    this.onConnectionChange = onConnectionChange;
    this.onDeviceRemoved = onDeviceRemoved;
    this.onError = onError;
    this.retryDelayMs = retryDelayMs;
    this.setTimeoutFn = setTimeoutFn;
    this.clearTimeoutFn = clearTimeoutFn;
    this.socket = null;
    this.devices = [];
    this.snapshots = {};
    this.latestTelemetry = new Map();
    this.subscribedTopics = new Set();
    this.connected = false;
    this.stopped = true;
    this.retryTimer = null;
  }

  async start() {
    if (!this.stopped) return;
    this.stopped = false;
    await this.refreshInitialState();

    const socket = this.socketFactory(this.url, {
      autoConnect: false,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      auth: { 'org-id': this.orgId },
    });
    this.socket = socket;
    socket.on('connect', () => this.handleConnect(socket));
    socket.on('disconnect', (reason) => this.handleDisconnect(socket, reason));
    socket.on('connect_error', (error) => this.handleConnectError(socket, error));
    socket.onAny((event, payload) => this.handleMessage(event, payload));
    socket.connect();
  }

  stop() {
    this.stopped = true;
    if (this.retryTimer) this.clearTimeoutFn(this.retryTimer);
    this.retryTimer = null;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.subscribedTopics.clear();
    this.connected = false;
  }

  async refreshInitialState() {
    try {
      const [deviceResponse, state] = await Promise.all([
        this.fetchJson('/api/devices'),
        this.fetchJson('/api/control/state'),
      ]);
      this.setDevices(deviceResponse?.devices);
      this.snapshots = state?.drones && typeof state.drones === 'object' ? state.drones : {};
      return true;
    } catch (error) {
      this.onError(error);
      return false;
    }
  }

  getDevices() {
    return this.devices.map((device) => ({ ...device }));
  }

  getDeviceData(deviceId) {
    const entries = this.latestTelemetry.get(deviceId);
    return {
      device: this.devices.find((device) => device.id === deviceId) ?? null,
      snapshot: this.snapshots[deviceId] ?? null,
      telemetry: Object.fromEntries(entries ?? []),
      simulatorConnected: this.connected,
    };
  }

  async fetchJson(path) {
    if (typeof this.fetchImpl !== 'function') throw new Error('Fetch is unavailable in this Node runtime.');
    const response = await this.fetchImpl(`${this.url}${path}`);
    if (!response.ok) throw new Error(`Simulator request failed: ${path} (${response.status})`);
    return response.json();
  }

  setDevices(devices) {
    if (!Array.isArray(devices)) return;
    const previousDrones = new Set(
      this.devices.filter((device) => device.type === 'drone').map((device) => device.id),
    );
    this.devices = devices.filter((device) => device && typeof device.id === 'string');
    const knownIds = new Set(this.devices.map((device) => device.id));
    const currentDroneIds = new Set(
      this.devices.filter((device) => device.type === 'drone').map((device) => device.id),
    );
    for (const deviceId of previousDrones) {
      if (currentDroneIds.has(deviceId)) continue;
      for (const attribute of SIMULATOR_DRONE_ATTRIBUTES) {
        const topic = `${this.orgId}/${deviceId}/telemetry/${attribute}`;
        if (this.subscribedTopics.delete(topic) && this.socket?.connected) {
          this.socket.emit('Unsubscribe', { topic });
        }
      }
      this.latestTelemetry.delete(deviceId);
      delete this.snapshots[deviceId];
      this.onDeviceRemoved(deviceId);
    }
    for (const deviceId of this.latestTelemetry.keys()) {
      if (!knownIds.has(deviceId)) this.latestTelemetry.delete(deviceId);
    }
    this.snapshots = Object.fromEntries(
      Object.entries(this.snapshots).filter(([deviceId]) => knownIds.has(deviceId)),
    );
    this.subscribeToDroneTelemetry();
  }

  subscribe(topic) {
    if (!this.socket?.connected || this.subscribedTopics.has(topic)) return;
    this.subscribedTopics.add(topic);
    this.socket.emit('Subscribe', { topic });
  }

  subscribeToDroneTelemetry() {
    for (const device of this.devices) {
      if (device.type !== 'drone') continue;
      for (const attribute of SIMULATOR_DRONE_ATTRIBUTES) {
        this.subscribe(`${this.orgId}/${device.id}/telemetry/${attribute}`);
      }
    }
  }

  handleConnect(socket) {
    if (socket !== this.socket || this.stopped) return;
    this.connected = true;
    this.subscribedTopics.clear();
    this.onConnectionChange(true);
    this.subscribe('devices');
    this.subscribeToDroneTelemetry();
    void this.refreshInitialState();
  }

  handleDisconnect(socket, reason) {
    if (socket !== this.socket) return;
    this.connected = false;
    this.subscribedTopics.clear();
    this.onConnectionChange(false, reason);
    if (reason === 'io server disconnect') this.scheduleReconnect(socket);
  }

  handleConnectError(socket, error) {
    if (socket !== this.socket) return;
    this.connected = false;
    this.onConnectionChange(false, error?.message);
    if (!socket.active) this.scheduleReconnect(socket);
  }

  scheduleReconnect(socket) {
    if (this.stopped || socket !== this.socket || this.retryTimer) return;
    this.retryTimer = this.setTimeoutFn(() => {
      this.retryTimer = null;
      if (!this.stopped && socket === this.socket && !socket.connected) socket.connect();
    }, this.retryDelayMs);
  }

  handleMessage(event, payload) {
    if (event === 'devices') {
      this.setDevices(payload);
      return;
    }

    const topic = parseSimulatorTopic(event, this.orgId);
    if (!topic || !this.devices.some((device) => device.id === topic.deviceId && device.type === 'drone')) {
      return;
    }

    const envelope = createTelemetryEnvelope({
      deviceId: topic.deviceId,
      attribute: topic.attribute,
      payload,
    });
    let deviceTelemetry = this.latestTelemetry.get(topic.deviceId);
    if (!deviceTelemetry) {
      deviceTelemetry = new Map();
      this.latestTelemetry.set(topic.deviceId, deviceTelemetry);
    }
    deviceTelemetry.set(topic.attribute, envelope);
    Promise.resolve(this.onTelemetry(envelope)).catch(this.onError);
  }
}