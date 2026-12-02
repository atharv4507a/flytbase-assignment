import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getFreshnessState } from '@flytbase/shared';
import StatusPill from './StatusPill.jsx';

const FRESHNESS_COLORS = {
  LIVE: '#34d399',
  DELAYED: '#fbbf24',
  STALE: '#fb923c',
  DISCONNECTED: '#fb7185',
  UNAVAILABLE: '#94a3b8',
};
const markerAnimations = new WeakMap();

function validCoordinate(lat, lng) {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90
    && Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function dronePosition(drone) {
  const position = drone.position;
  if (!position || !validCoordinate(position.latitude, position.longitude)) return null;
  return [position.latitude, position.longitude];
}

function participantPosition(participant) {
  const location = participant.lastLocation;
  if (!participant.isLocationSharing || !location || !validCoordinate(location.lat, location.lng)) return null;
  return [location.lat, location.lng];
}

function latestTelemetryTime(telemetry = {}) {
  const timestamps = Object.values(telemetry)
    .map((item) => Date.parse(item?.receivedAt))
    .filter(Number.isFinite);
  return timestamps.length ? Math.max(...timestamps) : null;
}

function formatTime(value) {
  if (!value) return 'Unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString();
}

function updateMarker(markerMap, layer, key, position, style, onClick) {
  let marker = markerMap.get(key);
  if (!marker) {
    marker = L.circleMarker(position, {
      radius: style.radius,
      color: style.color,
      fillColor: style.color,
      fillOpacity: 0.9,
      weight: 2,
    });
    marker.on('click', onClick);
    marker.addTo(layer);
    markerMap.set(key, marker);
  } else {
    const previousFrame = markerAnimations.get(marker);
    if (previousFrame) cancelAnimationFrame(previousFrame);
    const from = marker.getLatLng();
    const startedAt = performance.now();
    const duration = 450;
    const animate = (time) => {
      const progress = Math.min(1, (time - startedAt) / duration);
      const eased = 1 - ((1 - progress) ** 3);
      marker.setLatLng([
        from.lat + ((position[0] - from.lat) * eased),
        from.lng + ((position[1] - from.lng) * eased),
      ]);
      if (progress < 1) markerAnimations.set(marker, requestAnimationFrame(animate));
      else markerAnimations.delete(marker);
    };
    markerAnimations.set(marker, requestAnimationFrame(animate));
    marker.setStyle({ color: style.color, fillColor: style.color, radius: style.radius });
  }
}

function removeMissingMarkers(markerMap, layer, activeKeys) {
  for (const [key, marker] of markerMap) {
    if (activeKeys.has(key)) continue;
    const animationFrame = markerAnimations.get(marker);
    if (animationFrame) cancelAnimationFrame(animationFrame);
    markerAnimations.delete(marker);
    layer.removeLayer(marker);
    markerMap.delete(key);
  }
}

function annotationPosition(annotation) {
  if (annotation.kind === 'DANGER_POLYGON') {
    return annotation.geometry.points.every(([lat, lng]) => validCoordinate(lat, lng))
      ? annotation.geometry.points
      : null;
  }
  const { lat, lng } = annotation.geometry ?? {};
  return validCoordinate(lat, lng) ? [lat, lng] : null;
}

function updateAnnotationLayer(markerMap, layer, annotation, onSelect) {
  const key = annotation.id;
  const position = annotationPosition(annotation);
  if (!position) return false;
  let entry = markerMap.get(key);
  if (entry && entry.kind !== annotation.kind) {
    layer.removeLayer(entry.layer);
    markerMap.delete(key);
    entry = null;
  }
  const color = annotation.severity === 'CRITICAL' || annotation.severity === 'HIGH' ? '#fb7185' : '#fbbf24';
  if (!entry) {
    let shape;
    if (annotation.kind === 'PIN') {
      shape = L.circleMarker(position, { radius: 8, color, fillColor: color, fillOpacity: 0.9, weight: 2 });
    } else if (annotation.kind === 'DANGER_CIRCLE') {
      shape = L.circle(position, { radius: annotation.geometry.radiusM, color, fillColor: color, fillOpacity: 0.15, weight: 2 });
    } else {
      shape = L.polygon(position, { color, fillColor: color, fillOpacity: 0.15, weight: 2 });
    }
    shape.on('click', onSelect);
    shape.addTo(layer);
    markerMap.set(key, { kind: annotation.kind, layer: shape });
    return true;
  }
  if (annotation.kind === 'PIN') entry.layer.setLatLng(position);
  else if (annotation.kind === 'DANGER_CIRCLE') {
    entry.layer.setLatLng(position);
    entry.layer.setRadius(annotation.geometry.radiusM);
  } else entry.layer.setLatLngs(position);
  entry.layer.setStyle({ color, fillColor: color });
  return true;
}

export default function IncidentMap({
  incident,
  drones = [],
  participants = [],
  annotations = [],
  currentParticipant,
  isOwner = false,
  readOnly = false,
  onCreateAnnotation,
  onRemoveAnnotation,
  socket,
  realtimeReady,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef(null);
  const markersRef = useRef({ incident: null, drones: new Map(), participants: new Map(), annotations: new Map() });
  const pendingLayerRef = useRef(null);
  const lastFitSignatureRef = useRef('');
  const [liveDrones, setLiveDrones] = useState(drones);
  const [liveParticipants, setLiveParticipants] = useState(participants);
  const [selected, setSelected] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [annotationKind, setAnnotationKind] = useState('');
  const [annotationTitle, setAnnotationTitle] = useState('');
  const [pendingPoints, setPendingPoints] = useState([]);

  useEffect(() => setLiveDrones(drones), [drones]);
  useEffect(() => setLiveParticipants(participants), [participants]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const incidentPosition = validCoordinate(incident?.origin?.lat, incident?.origin?.lng)
    ? [incident.origin.lat, incident.origin.lng]
    : null;
  const hasValidPoint = Boolean(incidentPosition
    || liveDrones.some((drone) => dronePosition(drone))
    || liveParticipants.some((participant) => participantPosition(participant))
    || annotations.some((annotation) => annotationPosition(annotation)));

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      preferCanvas: true,
      minZoom: 2,
      maxZoom: 19,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const incidentLayer = L.layerGroup().addTo(map);
    const droneLayer = L.layerGroup().addTo(map);
    const participantLayer = L.layerGroup().addTo(map);
    const annotationLayer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layersRef.current = { incident: incidentLayer, drones: droneLayer, participants: participantLayer, annotations: annotationLayer };
    setMapReady(true);
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => map.invalidateSize());
    resizeObserver?.observe(containerRef.current);
    return () => resizeObserver?.disconnect();
  }, []);

  useEffect(() => () => {
    mapRef.current?.remove();
    mapRef.current = null;
    layersRef.current = null;
    markersRef.current = { incident: null, drones: new Map(), participants: new Map(), annotations: new Map() };
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    const onDroneTelemetry = (event) => {
      if (!event || event.incidentId !== incident?.id) return;
      setLiveDrones((items) => items.map((drone) => {
        if (drone.simulatorDeviceId !== event.deviceId) return drone;
        const telemetry = { ...drone.telemetry, [event.attribute]: event };
        const raw = event.raw && typeof event.raw === 'object' ? event.raw : {};
        const updated = { ...drone, telemetry, telemetryState: 'LIVE', simulatorConnected: true };
        if (event.attribute === 'global_position') updated.position = raw.position ?? null;
        if (event.attribute === 'flight_status') updated.flightStatus = raw;
        if (event.attribute === 'battery') updated.battery = raw;
        if (event.attribute === 'video') {
          updated.video = raw;
          updated.videoState = raw.enabled && raw.url ? 'LIVE' : 'UNAVAILABLE';
        }
        return updated;
      }));
    };
    const onGatewayStatus = (event) => {
      if (!event || event.incidentId !== incident?.id) return;
      setLiveDrones((items) => items.map((drone) => drone.simulatorDeviceId === event.deviceId
        ? { ...drone, simulatorConnected: event.connected, telemetryState: event.unavailable ? 'UNAVAILABLE' : event.connected ? 'UNAVAILABLE' : 'DISCONNECTED' }
        : drone));
    };
    const onAssociation = (event) => {
      if (!event || event.incidentId !== incident?.id) return;
      if (event.action === 'associated' && event.drone) {
        setLiveDrones((items) => items.some((drone) => drone.simulatorDeviceId === event.drone.simulatorDeviceId)
          ? items
          : [...items, event.drone]);
      } else if (event.action === 'disassociated') {
        setLiveDrones((items) => items.filter((drone) => drone.simulatorDeviceId !== event.deviceId));
        setSelected((value) => value === `drone:${event.deviceId}` ? null : value);
      }
    };
    const onParticipantLocation = (event) => {
      if (!event || event.incidentId !== incident?.id) return;
      setLiveParticipants((items) => items.map((participant) => {
        if (participant.id !== event.participantId) return participant;
        return {
          ...participant,
          isLocationSharing: event.sharing,
          locationState: event.freshness ?? (event.sharing ? 'LIVE' : 'UNAVAILABLE'),
          lastLocation: event.sharing ? {
            lat: event.lat,
            lng: event.lng,
            accuracy: event.accuracy,
            source: 'GPS',
            sourceTimestamp: event.sourceTimestamp,
            updatedAt: event.receivedAt,
          } : null,
        };
      }));
      if (!event.sharing) {
        setSelected((value) => value === `participant:${event.participantId}` ? null : value);
      }
    };
    const onParticipantConnection = (event) => {
      if (!event || event.incidentId !== incident?.id) return;
      setLiveParticipants((items) => items.map((participant) => participant.id === event.participantId
        ? {
            ...participant,
            connectionState: event.connectionState,
            locationState: event.locationState,
            lastSeenAt: event.receivedAt,
          }
        : participant));
    };
    socket.on('drone:telemetry', onDroneTelemetry);
    socket.on('drone:gateway-status', onGatewayStatus);
    socket.on('drone:association', onAssociation);
    socket.on('participant:location', onParticipantLocation);
    socket.on('participant:connection', onParticipantConnection);
    return () => {
      socket.off('drone:telemetry', onDroneTelemetry);
      socket.off('drone:gateway-status', onGatewayStatus);
      socket.off('drone:association', onAssociation);
      socket.off('participant:location', onParticipantLocation);
      socket.off('participant:connection', onParticipantConnection);
    };
  }, [incident?.id, socket]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || readOnly || !annotationKind) return undefined;
    const handleMapClick = (event) => {
      if (!annotationTitle.trim()) return;
      const { lat, lng } = event.latlng;
      if (!validCoordinate(lat, lng)) return;
      if (annotationKind === 'DANGER_POLYGON') {
        setPendingPoints((points) => [...points, [lat, lng]]);
        return;
      }
      const geometry = annotationKind === 'PIN'
        ? { lat, lng }
        : { lat, lng, radiusM: 100 };
      void Promise.resolve(onCreateAnnotation?.({
        kind: annotationKind,
        title: annotationTitle.trim(),
        description: '',
        severity: annotationKind === 'PIN' ? 'INFO' : 'HIGH',
        geometry,
      })).then(() => setAnnotationKind('')).catch(() => undefined);
    };
    map.on('click', handleMapClick);
    return () => map.off('click', handleMapClick);
  }, [annotationKind, annotationTitle, mapReady, onCreateAnnotation, readOnly]);

  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    if (pendingLayerRef.current) layers.annotations.removeLayer(pendingLayerRef.current);
    pendingLayerRef.current = pendingPoints.length
      ? L.polyline(pendingPoints, { color: '#fbbf24', dashArray: '6 6', weight: 2 }).addTo(layers.annotations)
      : null;
  }, [pendingPoints, mapReady]);

  const validDrones = useMemo(() => liveDrones
    .map((drone) => ({ drone, position: dronePosition(drone) }))
    .filter((entry) => entry.position), [liveDrones]);
  const validParticipants = useMemo(() => liveParticipants
    .map((participant) => ({ participant, position: participantPosition(participant) }))
    .filter((entry) => entry.position), [liveParticipants]);

  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!map || !layers || !mapReady) return;

    if (incidentPosition) {
      if (!markersRef.current.incident) {
        markersRef.current.incident = L.circleMarker(incidentPosition, {
          radius: 9,
          color: '#38bdf8',
          fillColor: '#0ea5e9',
          fillOpacity: 0.95,
          weight: 3,
        }).addTo(layers.incident).on('click', () => setSelected('incident'));
      } else {
        markersRef.current.incident.setLatLng(incidentPosition);
      }
    } else if (markersRef.current.incident) {
      layers.incident.removeLayer(markersRef.current.incident);
      markersRef.current.incident = null;
      if (selected === 'incident') setSelected(null);
    }

    const activeDroneKeys = new Set();
    for (const { drone, position } of validDrones) {
      const key = drone.simulatorDeviceId;
      activeDroneKeys.add(key);
      const freshness = getFreshnessState({
        connected: Boolean(realtimeReady) && drone.simulatorConnected !== false,
        available: Boolean(drone.telemetry?.global_position),
        updatedAt: drone.telemetry?.global_position?.receivedAt,
        now,
      });
      updateMarker(
        markersRef.current.drones,
        layers.drones,
        key,
        position,
        { radius: 7, color: FRESHNESS_COLORS[freshness] },
        () => setSelected(`drone:${key}`),
      );
    }
    removeMissingMarkers(markersRef.current.drones, layers.drones, activeDroneKeys);

    const activeParticipantKeys = new Set();
    for (const { participant, position } of validParticipants) {
      const key = participant.id;
      activeParticipantKeys.add(key);
      const freshness = getFreshnessState({
        connected: Boolean(realtimeReady) && participant.connectionState !== 'DISCONNECTED',
        available: participant.isLocationSharing,
        updatedAt: participant.lastLocation?.updatedAt,
        now,
      });
      updateMarker(
        markersRef.current.participants,
        layers.participants,
        key,
        position,
        { radius: 6, color: FRESHNESS_COLORS[freshness] },
        () => setSelected(`participant:${key}`),
      );
    }
    removeMissingMarkers(markersRef.current.participants, layers.participants, activeParticipantKeys);

    const activeAnnotationIds = new Set();
    for (const annotation of annotations) {
      if (updateAnnotationLayer(
        markersRef.current.annotations,
        layers.annotations,
        annotation,
        () => setSelected(`annotation:${annotation.id}`),
      )) activeAnnotationIds.add(annotation.id);
    }
    for (const [id, entry] of markersRef.current.annotations) {
      if (activeAnnotationIds.has(id)) continue;
      layers.annotations.removeLayer(entry.layer);
      markersRef.current.annotations.delete(id);
    }

    const fitSignature = [
      incidentPosition ? 'incident' : '',
      ...[...activeDroneKeys].sort().map((id) => `d:${id}`),
      ...[...activeParticipantKeys].sort().map((id) => `p:${id}`),
      ...[...activeAnnotationIds].sort().map((id) => `a:${id}`),
    ].join('|');
    if (!fitSignature) {
      lastFitSignatureRef.current = '';
    } else if (fitSignature !== lastFitSignatureRef.current) {
      lastFitSignatureRef.current = fitSignature;
      const points = [
        ...(incidentPosition ? [incidentPosition] : []),
        ...validDrones.map((entry) => entry.position),
        ...validParticipants.map((entry) => entry.position),
        ...annotations.map(annotationPosition).filter(Boolean).flatMap((point) => (
          Array.isArray(point[0]) ? point : [point]
        )),
      ];
      if (points.length === 1) map.setView(points[0], 15);
      else if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [32, 32], maxZoom: 15 });
    }
  }, [incidentPosition?.[0], incidentPosition?.[1], validDrones, validParticipants, annotations, mapReady, now, selected]);

  const selectedDrone = selected?.startsWith('drone:')
    ? liveDrones.find((drone) => drone.simulatorDeviceId === selected.slice(6))
    : null;
  const selectedParticipant = selected?.startsWith('participant:')
    ? liveParticipants.find((participant) => participant.id === selected.slice(12))
    : null;
  const selectedAnnotation = selected?.startsWith('annotation:')
    ? annotations.find((annotation) => annotation.id === selected.slice(11))
    : null;
  const selectedIncident = selected === 'incident';
  const hasCoordinates = Boolean(incidentPosition || validDrones.length || validParticipants.length || annotations.length);
  const selectedTimestamp = selectedDrone
    ? selectedDrone.telemetry?.global_position?.receivedAt
    : selectedParticipant?.lastLocation?.updatedAt;
  const selectedFreshness = selectedDrone
    ? getFreshnessState({
        connected: Boolean(realtimeReady) && selectedDrone.simulatorConnected !== false,
        available: Boolean(selectedDrone.telemetry?.global_position),
        updatedAt: selectedDrone.telemetry?.global_position?.receivedAt,
        now,
      })
    : selectedParticipant
      ? getFreshnessState({
          connected: Boolean(realtimeReady) && selectedParticipant.connectionState !== 'DISCONNECTED',
          available: selectedParticipant.isLocationSharing,
          updatedAt: selectedParticipant.lastLocation?.updatedAt,
          now,
        })
        : null;
      const selectedUpdateTime = selectedIncident ? incident?.createdAt : selectedTimestamp;
      const canRemoveSelectedAnnotation = selectedAnnotation && (
        isOwner || selectedAnnotation.createdById === currentParticipant?.id
      );

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-base font-semibold text-white">Incident Map</h2>
          <p className="mt-1 text-xs text-slate-400">Incident origin, associated drones and participants sharing location.</p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-400">
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-sky-400" />Incident</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-emerald-400" />Drone</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-amber-400" />Participant</span>
        </div>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-end gap-2 border-t border-slate-800 px-5 py-3">
          <label className="text-xs text-slate-400">
            Annotation type
            <select value={annotationKind} onChange={(event) => {
              setAnnotationKind(event.target.value);
              setPendingPoints([]);
            }} className="ml-2 rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white">
              <option value="">Pan / inspect</option>
              <option value="PIN">Point</option>
              <option value="DANGER_CIRCLE">Danger circle (100 m)</option>
              <option value="DANGER_POLYGON">Danger area</option>
            </select>
          </label>
          {annotationKind && (
            <>
              <label className="min-w-40 flex-1 text-xs text-slate-400">
                Title
                <input value={annotationTitle} onChange={(event) => setAnnotationTitle(event.target.value.slice(0, 120))} maxLength={120} className="ml-2 w-40 rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white" />
              </label>
              {annotationKind === 'DANGER_POLYGON' && (
                <>
                  <span className="text-xs text-slate-500">{pendingPoints.length} points selected</span>
                  <button type="button" disabled={pendingPoints.length < 3 || !annotationTitle.trim()} onClick={() => {
                    void onCreateAnnotation?.({
                      kind: 'DANGER_POLYGON',
                      title: annotationTitle.trim(),
                      description: '',
                      severity: 'HIGH',
                      geometry: { points: pendingPoints },
                    }).then(() => {
                      setPendingPoints([]);
                      setAnnotationKind('');
                    }).catch(() => undefined);
                  }} className="rounded-md bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50">Save area</button>
                  <button type="button" onClick={() => setPendingPoints([])} className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300">Clear points</button>
                </>
              )}
            </>
          )}
          {annotationKind && <span className="text-xs text-slate-500">Click the map to add {annotationKind === 'PIN' ? 'a point' : annotationKind === 'DANGER_CIRCLE' ? 'a circle center' : 'area vertices'}.</span>}
        </div>
      )}
      <div className="relative h-[360px] w-full bg-slate-950 sm:h-[480px] lg:h-[560px]">
        <div ref={containerRef} className="absolute inset-0" />
        {!hasCoordinates && (
          <div className="absolute inset-0 z-[500] flex items-center justify-center bg-slate-950/85 px-6 text-center text-sm text-slate-400">
            No valid incident, drone or shared participant coordinates are available yet.
          </div>
        )}
        {hasCoordinates && liveDrones.length === 0 && (
          <div className="absolute left-3 top-3 z-[500] rounded-md border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs text-slate-300">
            No drones associated with this incident.
          </div>
        )}
      </div>
      {(selectedDrone || selectedParticipant || selectedIncident) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-t border-slate-800 p-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">
              {selectedDrone?.name || selectedParticipant?.displayName || incident?.title || 'Incident'}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {selectedDrone?.simulatorDeviceId || selectedParticipant?.responderTag || 'Incident origin'}
            </p>
            {selectedDrone && (
              <p className="mt-1 text-xs text-slate-400">
                Flight: {selectedDrone.flightStatus?.flight_status || 'Unavailable'} · Battery: {typeof selectedDrone.battery?.percent === 'number' ? `${selectedDrone.battery.percent}%` : 'Unavailable'}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              {selectedIncident ? 'Created: ' : 'Last update: '}{formatTime(selectedUpdateTime)}
            </p>
          </div>
          {selectedFreshness && <StatusPill value={selectedFreshness} />}
        </div>
      )}
      {selectedAnnotation && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-t border-slate-800 p-4">
          <div>
            <p className="text-sm font-semibold text-white">{selectedAnnotation.title}</p>
            <p className="mt-1 text-xs text-slate-400">{selectedAnnotation.kind} · {selectedAnnotation.severity}</p>
            <p className="mt-1 text-xs text-slate-500">Added: {formatTime(selectedAnnotation.createdAt)}</p>
          </div>
          {canRemoveSelectedAnnotation && !readOnly && (
            <button type="button" onClick={() => {
              void onRemoveAnnotation?.(selectedAnnotation.id).then(() => setSelected(null)).catch(() => undefined);
            }} className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">Remove annotation</button>
          )}
        </div>
      )}
    </section>
  );
}