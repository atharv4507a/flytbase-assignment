import { useEffect, useState } from 'react';
import { fetchHealth } from './lib/api.js';
import { useRouter } from './lib/router.js';
import { createSocketClient } from './lib/socket.js';
import CreateIncidentPage from './pages/CreateIncidentPage.jsx';
import GuestJoinPage from './pages/GuestJoinPage.jsx';
import IncidentDashboardPage from './pages/IncidentDashboardPage.jsx';
import { getIncidentSession } from './lib/session.js';

function StatusBadge({ ok, label }) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
        ok
          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
          : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
      }`}
    >
      <span className={`h-2 w-2 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
      {label}
    </span>
  );
}

export default function App() {
  const { route, navState, navigate } = useRouter();
  const [health, setHealth] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [incidentSocket, setIncidentSocket] = useState(null);
  const [roomJoined, setRoomJoined] = useState(false);
  const [roomJoinError, setRoomJoinError] = useState(null);

  useEffect(() => {
    let active = true;

    fetchHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) setHealth(null);
      });

    const incidentId = route.name === 'dashboard' ? route.params.incidentId : null;
    const session = incidentId ? getIncidentSession(incidentId) : null;
    const sessionToken = session?.sessionToken || null;

    if (!sessionToken) {
      setSocketConnected(false);
      setIncidentSocket(null);
      setRoomJoined(false);
      setRoomJoinError(null);
      return () => {
        active = false;
      };
    }

    const socket = createSocketClient(sessionToken);
    setIncidentSocket(socket);
    let joinInFlight = false;

    const joinIncidentRoom = () => {
      if (!active || joinInFlight) return;
      joinInFlight = true;
      setRoomJoined(false);
      setRoomJoinError(null);

      if (import.meta.env.DEV) {
        console.info('[socket] Requesting incident room join:', incidentId);
      }

      socket.timeout(5000).emit('incident:join', { incidentId }, (timeoutError, response) => {
        joinInFlight = false;
        if (!active) return;

        if (timeoutError) {
          const message = 'Room join acknowledgment timed out';
          setRoomJoined(false);
          setRoomJoinError(message);
          if (import.meta.env.DEV) {
            console.error('[socket] Room join failed:', message);
          }
          return;
        }

        if (response?.ok) {
          setRoomJoined(true);
          setRoomJoinError(null);
          if (import.meta.env.DEV) {
            console.info('[socket] Room join successful:', `incident:${incidentId}`);
          }
        } else {
          const message = response?.message || response?.code || 'Room join failed';
          setRoomJoined(false);
          setRoomJoinError(message);
          if (import.meta.env.DEV) {
            console.error('[socket] Room join failed:', message);
          }
        }
      });
    };

    const handleConnect = () => {
      if (!active) return;
      setSocketConnected(true);
      setRoomJoined(false);
      setRoomJoinError(null);
      if (import.meta.env.DEV) {
        console.info('[socket] Socket connected:', socket.id);
      }
      joinIncidentRoom();
    };

    const handleDisconnect = (reason) => {
      if (!active) return;
      setSocketConnected(false);
      setRoomJoined(false);
      setRoomJoinError(reason ? `Disconnected: ${reason}` : 'Disconnected');
      if (import.meta.env.DEV) {
        console.warn('[socket] Socket disconnected:', reason);
      }
    };

    const handleConnectError = (error) => {
      if (!active) return;
      setSocketConnected(false);
      setRoomJoined(false);
      const message = error?.message || 'Socket authentication failed';
      setRoomJoinError(message);
      if (import.meta.env.DEV) {
        console.error('[socket] Socket connection failed:', message);
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);

    if (socket.connected) handleConnect();

    return () => {
      active = false;
      setIncidentSocket((currentSocket) => currentSocket === socket ? null : currentSocket);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.disconnect();
    };
  }, [route.name, route.params?.incidentId]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="text-left focus:outline-none"
            >
              <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
                FlytBase Incident Platform
              </p>
              <h1 className="text-lg font-semibold text-white">Live Incident Response</h1>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {route.name !== 'create' && (
              <button
                type="button"
                onClick={() => navigate('/')}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                + New Incident
              </button>
            )}
            <StatusBadge
              ok={Boolean(health?.ok)}
              label={health ? `API: ${health.status}` : 'API: offline'}
            />
            <StatusBadge
              ok={Boolean(health?.database?.connected)}
              label={
                health?.database ? `MongoDB: ${health.database.state}` : 'MongoDB: unknown'
              }
            />
            <StatusBadge
              ok={socketConnected}
              label={socketConnected ? 'Socket: connected' : 'Socket: offline'}
            />
            {socketConnected && route.name === 'dashboard' && (
              <StatusBadge
                ok={roomJoined}
                label={
                  roomJoined
                    ? 'Room: joined'
                    : roomJoinError
                    ? `Room: ${roomJoinError}`
                    : 'Room: joining'
                }
              />
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {route.name === 'create' && <CreateIncidentPage navigate={navigate} />}

        {route.name === 'join' && (
          <GuestJoinPage token={route.params.token} navigate={navigate} />
        )}

        {route.name === 'dashboard' && (
          <IncidentDashboardPage
            incidentId={route.params.incidentId}
            initialInviteUrl={navState?.initialInviteUrl || ''}
            socket={incidentSocket}
            realtimeReady={socketConnected && roomJoined}
            navigate={navigate}
          />
        )}

        {route.name === 'not_found' && (
          <div className="mx-auto max-w-md rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center">
            <h2 className="text-lg font-semibold text-white">Page Not Found</h2>
            <p className="mt-2 text-sm text-slate-400">
              The requested route does not exist.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="mt-4 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
            >
              Go to Incident Console
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
