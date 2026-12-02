import { useEffect, useRef, useState } from 'react';
import {
  startParticipantLocationSharing,
  stopParticipantLocationSharing,
  updateParticipantLocation,
} from '../lib/api.js';
import StatusPill from './StatusPill.jsx';

function locationPayload(position) {
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracy: position.coords.accuracy,
    timestamp: position.timestamp,
  };
}

function locationErrorMessage(error) {
  if (error?.code === 1) return 'Location permission was denied. Allow location access in your browser to share.';
  if (error?.code === 2) return 'Your location is currently unavailable. Check GPS or device location settings.';
  if (error?.code === 3) return 'Location request timed out. Check GPS reception and try again.';
  return error?.message || 'Unable to access your location.';
}

export default function ParticipantLocationControl({ incidentId, sessionToken, readOnly, initiallySharing = false }) {
  const [sharing, setSharing] = useState(initiallySharing);
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState('UNAVAILABLE');
  const [error, setError] = useState(null);
  const sharingRef = useRef(initiallySharing);
  const startingRef = useRef(false);
  const watchIdRef = useRef(null);
  const mountedRef = useRef(true);

  function clearWatch() {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    watchIdRef.current = null;
  }

  async function stopSharing({ keepalive = false, notifyServer = true } = {}) {
    clearWatch();
    if (!sharingRef.current) return;
    sharingRef.current = false;
    if (mountedRef.current) {
      setSharing(false);
      setStatus('UNAVAILABLE');
    }
    if (!notifyServer) return;
    try {
      await stopParticipantLocationSharing(incidentId, sessionToken, { keepalive });
    } catch (stopError) {
      if (mountedRef.current && !keepalive) {
        setError(stopError.message || 'Could not stop location sharing on the server.');
      }
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    const handlePageHide = () => {
      void stopSharing({ keepalive: true });
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('pagehide', handlePageHide);
      void stopSharing({ keepalive: true });
    };
  }, [incidentId, sessionToken]);

  useEffect(() => {
    if (!readOnly) return;
    void stopSharing({ notifyServer: false });
  }, [readOnly]);

  function handleWatchError(watchError) {
    if (!mountedRef.current) return;
    setError(locationErrorMessage(watchError));
    if (watchError?.code === 1) void stopSharing();
    else if (sharingRef.current) setStatus('STALE');
  }

  function handlePosition(position) {
    if (!sharingRef.current) return;
    setError(null);
    setStatus('LIVE');
    void updateParticipantLocation(incidentId, locationPayload(position), sessionToken)
      .catch((updateError) => {
        if (mountedRef.current) {
          setError(updateError.message || 'Location update could not reach the incident.');
          setStatus('DELAYED');
        }
      });
  }

  function startSharing() {
    if (readOnly || sharingRef.current || startingRef.current || !navigator.geolocation) {
      if (!navigator.geolocation) setError('This browser does not support geolocation.');
      return;
    }
    startingRef.current = true;
    setStarting(true);
    setError(null);
    setStatus('UNAVAILABLE');

    navigator.geolocation.getCurrentPosition(async (position) => {
      if (!mountedRef.current) return;
      const payload = locationPayload(position);
      try {
        await startParticipantLocationSharing(incidentId, payload, sessionToken);
        if (!mountedRef.current) {
          startingRef.current = false;
          await stopParticipantLocationSharing(incidentId, sessionToken, { keepalive: true });
          return;
        }
        startingRef.current = false;
        setStarting(false);
        sharingRef.current = true;
        setSharing(true);
        setStatus('LIVE');
        watchIdRef.current = navigator.geolocation.watchPosition(
          handlePosition,
          handleWatchError,
          { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
        );
      } catch (startError) {
        startingRef.current = false;
        if (mountedRef.current) {
          setStarting(false);
          setStatus('UNAVAILABLE');
          setError(startError.message || 'Unable to start location sharing.');
        }
      }
    }, (permissionError) => {
      if (!mountedRef.current) return;
      startingRef.current = false;
      if (!mountedRef.current) return;
      setStarting(false);
      setStatus('UNAVAILABLE');
      setError(locationErrorMessage(permissionError));
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">My Location</h2>
          <p className="mt-1 text-xs text-slate-400">Location is shared only after you start sharing.</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill value={status} />
          <button
            type="button"
            onClick={() => sharing ? void stopSharing() : startSharing()}
            disabled={readOnly || starting}
            className={`rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50 ${sharing
              ? 'border border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
              : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'}`}
          >
            {starting ? 'Requesting Location...' : sharing ? 'Stop Sharing' : 'Share My Location'}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p>}
    </section>
  );
}