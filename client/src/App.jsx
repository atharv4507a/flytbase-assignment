import { useEffect, useState } from 'react';
import { fetchHealth } from './lib/api.js';
import { useRouter } from './lib/router.js';
import { createSocketClient } from './lib/socket.js';
import CreateIncidentPage from './pages/CreateIncidentPage.jsx';
import GuestJoinPage from './pages/GuestJoinPage.jsx';
import IncidentDashboardPage from './pages/IncidentDashboardPage.jsx';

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

  useEffect(() => {
    let active = true;

    fetchHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) setHealth(null);
      });

    const socket = createSocketClient();
    socket.on('connect', () => {
      if (active) setSocketConnected(true);
    });
    socket.on('disconnect', () => {
      if (active) setSocketConnected(false);
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, []);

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
              label={socketConnected ? 'Socket: ready' : 'Socket: offline'}
            />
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
