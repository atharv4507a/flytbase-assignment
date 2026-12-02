import { useEffect, useRef, useState } from 'react';
import {
  associateDrone,
  disassociateDrone,
  fetchAvailableDrones,
} from '../lib/api.js';
import StatusPill from './StatusPill.jsx';

function displayNumber(value, digits = 1) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : 'Unavailable';
}

function WHEPVideo({ url, name }) {
  const videoRef = useRef(null);
  const [state, setState] = useState('connecting');

  useEffect(() => {
    if (!url) {
      setState('unavailable');
      return undefined;
    }

    let stopped = false;
    let peer = null;
    let retryTimer = null;

    const waitForIce = (connection) => new Promise((resolve) => {
      if (connection.iceGatheringState === 'complete') {
        resolve();
        return;
      }
      const finish = () => {
        connection.removeEventListener('icegatheringstatechange', check);
        clearTimeout(timer);
        resolve();
      };
      const check = () => {
        if (connection.iceGatheringState === 'complete') finish();
      };
      const timer = setTimeout(finish, 2500);
      connection.addEventListener('icegatheringstatechange', check);
    });

    const retry = () => {
      if (stopped || retryTimer) return;
      peer?.close();
      peer = null;
      setState('reconnecting');
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connect();
      }, 1500);
    };

    const connect = async () => {
      if (stopped) return;
      setState('connecting');
      const connection = new RTCPeerConnection({ iceServers: [] });
      peer = connection;
      connection.addTransceiver('video', { direction: 'recvonly' });
      connection.ontrack = (event) => {
        if (stopped || peer !== connection || !videoRef.current) return;
        videoRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void videoRef.current.play().catch(() => undefined);
        setState('live');
      };
      connection.onconnectionstatechange = () => {
        if (peer === connection && ['failed', 'disconnected', 'closed'].includes(connection.connectionState)) {
          retry();
        }
      };

      try {
        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        await waitForIce(connection);
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/sdp' },
          body: connection.localDescription?.sdp ?? offer.sdp,
        });
        if (!response.ok) throw new Error(`WHEP request failed (${response.status})`);
        await connection.setRemoteDescription({ type: 'answer', sdp: await response.text() });
        if (stopped) connection.close();
      } catch {
        if (peer === connection) retry();
        else connection.close();
      }
    };

    void connect();
    return () => {
      stopped = true;
      if (retryTimer) clearTimeout(retryTimer);
      peer?.close();
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [url]);

  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-slate-800 bg-black">
      <div className="flex items-center justify-between px-3 py-2 text-xs text-slate-300">
        <span>Live video · {name}</span>
        <span>{state}</span>
      </div>
      {url ? (
        <video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full object-contain" />
      ) : (
        <div className="flex aspect-video items-center justify-center text-sm text-slate-500">
          Video unavailable
        </div>
      )}
    </div>
  );
}

function applyTelemetry(drone, event) {
  const telemetry = { ...drone.telemetry, [event.attribute]: event };
  const raw = event.raw && typeof event.raw === 'object' ? event.raw : {};
  const next = { ...drone, telemetry, telemetryState: 'LIVE' };

  if (event.attribute === 'global_position') {
    next.position = raw.position ?? null;
    next.positionState = 'LIVE';
  }
  if (event.attribute === 'battery') next.battery = raw;
  if (event.attribute === 'flight_status') next.flightStatus = raw;
  if (event.attribute === 'video') {
    next.video = raw;
    next.videoState = raw.enabled && raw.url ? 'LIVE' : 'UNAVAILABLE';
  }
  if (event.attribute === 'alerts') next.latestAlert = raw;
  return next;
}

export default function DroneAssociationPanel({
  incidentId,
  sessionToken,
  participant,
  drones = [],
  readOnly,
  socket,
  onDronesChanged,
}) {
  const isOrganizer = participant?.role === 'ORGANIZER';
  const [currentDrones, setCurrentDrones] = useState(drones);
  const [availableDrones, setAvailableDrones] = useState([]);
  const [simulatorConnected, setSimulatorConnected] = useState(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [loadingAvailable, setLoadingAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => setCurrentDrones(drones), [drones]);

  useEffect(() => {
    if (!isOrganizer || readOnly) {
      setAvailableDrones([]);
      return undefined;
    }
    let active = true;
    setLoadingAvailable(true);
    fetchAvailableDrones(incidentId, sessionToken)
      .then((result) => {
        if (active) {
          setAvailableDrones(result.drones ?? []);
          setSimulatorConnected(Boolean(result.simulatorConnected));
        }
      })
      .catch((fetchError) => {
        if (active) setError(fetchError.message || 'Unable to load simulator drones.');
      })
      .finally(() => {
        if (active) setLoadingAvailable(false);
      });
    return () => {
      active = false;
    };
  }, [incidentId, isOrganizer, readOnly, sessionToken, drones, currentDrones.length]);

  useEffect(() => {
    if (!socket) return undefined;
    const handleTelemetry = (event) => {
      if (!event || event.incidentId !== incidentId) return;
      setCurrentDrones((items) => items.map((drone) => (
        drone.simulatorDeviceId === event.deviceId ? applyTelemetry(drone, event) : drone
      )));
    };
    const handleGatewayStatus = (event) => {
      if (!event || event.incidentId !== incidentId) return;
      setCurrentDrones((items) => items.map((drone) => (
        drone.simulatorDeviceId === event.deviceId
          ? event.unavailable
            ? {
                ...drone,
                simulatorConnected: event.connected,
                telemetryState: 'UNAVAILABLE',
                videoState: 'UNAVAILABLE',
                position: null,
                battery: null,
                flightStatus: null,
                video: null,
                telemetry: {},
              }
            : {
              ...drone,
              simulatorConnected: event.connected,
              telemetryState: event.connected ? 'UNAVAILABLE' : 'DISCONNECTED',
              positionState: event.connected ? 'UNAVAILABLE' : 'DISCONNECTED',
              videoState: event.connected ? 'UNAVAILABLE' : 'DISCONNECTED',
            }
          : drone
      )));
    };
    const handleAssociation = (event) => {
      if (!event || event.incidentId !== incidentId) return;
      if (event.action === 'associated' && event.drone) {
        setCurrentDrones((items) => items.some((drone) => drone.simulatorDeviceId === event.drone.simulatorDeviceId)
          ? items
          : [...items, event.drone]);
      } else if (event.action === 'disassociated') {
        setCurrentDrones((items) => items.filter((drone) => drone.simulatorDeviceId !== event.deviceId));
      }
    };
    socket.on('drone:telemetry', handleTelemetry);
    socket.on('drone:gateway-status', handleGatewayStatus);
    socket.on('drone:association', handleAssociation);
    return () => {
      socket.off('drone:telemetry', handleTelemetry);
      socket.off('drone:gateway-status', handleGatewayStatus);
      socket.off('drone:association', handleAssociation);
    };
  }, [incidentId, socket]);

  async function handleAssociate(event) {
    event.preventDefault();
    if (!selectedDeviceId || busy || readOnly) return;
    setBusy(true);
    setError(null);
    try {
      await associateDrone(incidentId, selectedDeviceId, sessionToken);
      setSelectedDeviceId('');
      await onDronesChanged();
    } catch (associateError) {
      setError(associateError.message || 'Unable to associate simulator drone.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisassociate(deviceId) {
    if (busy || readOnly) return;
    setBusy(true);
    setError(null);
    try {
      await disassociateDrone(incidentId, deviceId, sessionToken);
      await onDronesChanged();
    } catch (disassociateError) {
      setError(disassociateError.message || 'Unable to disassociate simulator drone.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white">Incident Drones</h2>
          <p className="text-xs text-slate-400">Telemetry and video from drones associated with this incident.</p>
        </div>
        {readOnly && <StatusPill value="CLOSED" label="Read-only" />}
      </div>

      {isOrganizer && !readOnly && (
        <form onSubmit={handleAssociate} className="mt-4 flex flex-wrap gap-2">
          <select
            aria-label="Available simulator drones"
            value={selectedDeviceId}
            onChange={(event) => setSelectedDeviceId(event.target.value)}
            disabled={loadingAvailable || busy}
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            <option value="">{loadingAvailable ? 'Loading drones...' : 'Select a simulator drone'}</option>
            {availableDrones.map((device) => (
              <option key={device.id} value={device.id}>{device.name} ({device.id})</option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!selectedDeviceId || busy || loadingAvailable}
            className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Associate'}
          </button>
        </form>
      )}
      {isOrganizer && !readOnly && !loadingAvailable && availableDrones.length === 0 && (
        <p className="mt-2 text-xs text-slate-500">
          {simulatorConnected
            ? 'No unassociated simulator drones are available.'
            : 'Simulator is disconnected; available drones cannot be loaded.'}
        </p>
      )}

      {error && (
        <div role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {currentDrones.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">
          {isOrganizer ? 'No drones are associated with this incident.' : 'No incident drones available.'}
        </p>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {currentDrones.map((drone) => {
            const position = drone.position;
            const batteryPercent = drone.battery?.percent;
            const flightStatus = drone.flightStatus?.flight_status;
            const alert = drone.latestAlert ?? drone.telemetry?.alerts?.raw;
            return (
              <article key={drone.simulatorDeviceId} className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">{drone.name}</h3>
                    <p className="font-mono text-xs text-slate-500">{drone.simulatorDeviceId}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <StatusPill value={drone.telemetryState || 'UNAVAILABLE'} />
                    <StatusPill value={flightStatus?.toUpperCase?.() || 'UNAVAILABLE'} label={flightStatus || 'State unavailable'} />
                  </div>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Position</dt>
                    <dd className="mt-0.5 font-mono text-slate-200">
                      {position && Number.isFinite(position.latitude) && Number.isFinite(position.longitude)
                        ? `${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}`
                        : 'Unavailable'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Altitude</dt>
                    <dd className="mt-0.5 text-slate-200">
                      {typeof position?.height === 'number' ? `${displayNumber(position.height)} m` : 'Unavailable'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Battery</dt>
                    <dd className="mt-0.5 text-slate-200">
                      {typeof batteryPercent === 'number' ? `${displayNumber(batteryPercent, 0)}%` : 'Unavailable'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Video</dt>
                    <dd className="mt-0.5"><StatusPill value={readOnly ? 'UNAVAILABLE' : drone.videoState || 'UNAVAILABLE'} /></dd>
                  </div>
                </dl>

                {alert && (
                  <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                    {alert.level ? `${alert.level}: ` : ''}{alert.message || 'Drone alert'}
                  </div>
                )}

                {readOnly ? (
                  <div className="mt-3 flex aspect-video items-center justify-center rounded-lg border border-slate-800 bg-black text-sm text-slate-500">
                    Live video unavailable in closed review
                  </div>
                ) : drone.video?.enabled && drone.video.url ? (
                  <WHEPVideo url={drone.video.url} name={drone.name} />
                ) : null}

                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-slate-400">Telemetry payloads</summary>
                  <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-black/40 p-3 text-[11px] text-slate-300">
                    {JSON.stringify(drone.telemetry ?? {}, null, 2)}
                  </pre>
                </details>

                {isOrganizer && !readOnly && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDisassociate(drone.simulatorDeviceId)}
                      className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      Disassociate
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}