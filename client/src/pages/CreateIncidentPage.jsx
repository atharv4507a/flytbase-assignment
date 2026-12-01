import { useState } from 'react';
import { SEVERITY_LEVELS } from '@flytbase/shared';
import { createIncident } from '../lib/api.js';
import { getRecentIncidents, saveIncidentSession } from '../lib/session.js';
import StatusPill from '../components/StatusPill.jsx';

export default function CreateIncidentPage({ navigate }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('HIGH');
  const [lat, setLat] = useState('18.5204');
  const [lng, setLng] = useState('73.8567');
  const [organizerName, setOrganizerName] = useState('');
  const [organizerTag, setOrganizerTag] = useState('Commander');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const recentIncidents = getRecentIncidents();

  function handleUseBrowserLocation() {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setError(null);
      },
      () => {
        setError('Unable to read browser location. Enter coordinates manually.');
      },
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const result = await createIncident({
        title: title.trim(),
        description: description.trim(),
        severity,
        origin: {
          lat: Number(lat),
          lng: Number(lng),
        },
        organizerName: organizerName.trim(),
        organizerTag: organizerTag.trim() || 'Commander',
      });

      const incidentId = result.incident.id;
      saveIncidentSession(incidentId, {
        sessionToken: result.sessionToken,
        participant: result.participant,
        incident: result.incident,
      });

      navigate(`/incidents/${incidentId}`, {
        initialInviteUrl: result.initialInvite?.inviteUrl || '',
      });
    } catch (err) {
      setError(err.message || 'Failed to create incident.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-2">
        <h2 className="text-lg font-semibold text-white">Create New Incident</h2>
        <p className="mt-1 text-sm text-slate-400">
          Start an active incident workspace, obtain an organizer session, and generate a secure
          invite link for field responders.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Organizer Name *
              </label>
              <input
                type="text"
                required
                minLength={1}
                maxLength={60}
                value={organizerName}
                onChange={(e) => setOrganizerName(e.target.value)}
                placeholder="e.g. Capt. Sarah Rao"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Organizer Role / Callsign
              </label>
              <input
                type="text"
                maxLength={40}
                value={organizerTag}
                onChange={(e) => setOrganizerTag(e.target.value)}
                placeholder="Commander"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300">
                Incident Title *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Warehouse Sector 4 Fire Response"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              >
                {SEVERITY_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">Description</label>
            <textarea
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Operational summary, hazards, staging notes..."
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Origin Coordinates *
              </span>
              <button
                type="button"
                onClick={handleUseBrowserLocation}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
              >
                Use My Current GPS
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400">Latitude (-90 to 90)</label>
                <input
                  type="number"
                  step="any"
                  required
                  min={-90}
                  max={90}
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Longitude (-180 to 180)</label>
                <input
                  type="number"
                  step="any"
                  required
                  min={-180}
                  max={180}
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {submitting ? 'Creating Incident...' : 'Create Incident & Generate Invite Link'}
          </button>
        </form>
      </section>

      <aside className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-base font-semibold text-white">Recent Sessions on This Device</h2>
        <p className="mt-1 text-xs text-slate-400">
          Reopen active incidents or review closed incidents in read-only mode.
        </p>

        <div className="mt-4 space-y-2">
          {recentIncidents.length === 0 ? (
            <p className="text-sm text-slate-500">
              No saved incident sessions yet. Create an incident or open an invite link to join.
            </p>
          ) : (
            recentIncidents.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(`/incidents/${item.id}`)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-left transition hover:border-sky-500/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-white">{item.title}</span>
                  <StatusPill value={item.status} />
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {item.displayName} ({item.role})
                </p>
              </button>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
