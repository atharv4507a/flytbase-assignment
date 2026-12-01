import { useEffect, useState } from 'react';
import { joinIncident, validateInvite } from '../lib/api.js';
import { saveIncidentSession } from '../lib/session.js';
import StatusPill from '../components/StatusPill.jsx';

const SUGGESTED_ROLES = ['Field Responder', 'Medic', 'Drone Operator', 'Safety Officer', 'Fire Crew'];

export default function GuestJoinPage({ token, navigate }) {
  const [loading, setLoading] = useState(true);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [validationError, setValidationError] = useState(null);

  const [displayName, setDisplayName] = useState('');
  const [responderTag, setResponderTag] = useState('Field Responder');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setValidationError(null);

    validateInvite(token)
      .then((data) => {
        if (active) {
          setInviteInfo(data);
        }
      })
      .catch((err) => {
        if (active) {
          setValidationError(err.message || 'Invitation link is invalid or no longer active.');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  async function handleJoin(event) {
    event.preventDefault();
    if (joining) return;

    setJoining(true);
    setJoinError(null);

    try {
      const result = await joinIncident(token, {
        displayName: displayName.trim(),
        responderTag: responderTag.trim() || 'Responder',
      });

      const incidentId = result.incident.id;
      saveIncidentSession(incidentId, {
        sessionToken: result.sessionToken,
        participant: result.participant,
        incident: result.incident,
      });

      navigate(`/incidents/${incidentId}`, null, true);
    } catch (err) {
      setJoinError(err.message || 'Unable to join incident.');
    } finally {
      setJoining(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center">
        <p className="text-sm text-slate-300">Validating secure invitation link...</p>
      </div>
    );
  }

  if (validationError || !inviteInfo) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
        <h2 className="text-lg font-semibold text-rose-200">Invitation Unavailable</h2>
        <p className="mt-2 text-sm text-rose-100/90">
          {validationError || 'This invitation link cannot be used.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mt-5 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Back to Incident Console
        </button>
      </div>
    );
  }

  const { incident, invite } = inviteInfo;

  return (
    <div className="mx-auto max-w-xl rounded-xl border border-slate-800 bg-slate-900/60 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-widest text-sky-400">
          Guest Responder Join (No Account Required)
        </span>
        <div className="flex items-center gap-2">
          <StatusPill value={incident.severity} />
          <StatusPill value={incident.status} />
        </div>
      </div>

      <h2 className="mt-3 text-xl font-semibold text-white">{incident.title}</h2>
      {incident.description && (
        <p className="mt-1 text-sm text-slate-300">{incident.description}</p>
      )}

      <div className="mt-4 grid gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400 sm:grid-cols-2">
        <div>
          <span className="text-slate-500">Origin:</span>{' '}
          <span className="font-mono text-slate-200">
            {incident.origin.lat.toFixed(4)}, {incident.origin.lng.toFixed(4)}
          </span>
        </div>
        <div>
          <span className="text-slate-500">Invite:</span>{' '}
          <span className="text-slate-200">{invite.label}</span>
        </div>
      </div>

      <form onSubmit={handleJoin} className="mt-6 space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-300">
            Your Display Name *
          </label>
          <input
            type="text"
            required
            minLength={1}
            maxLength={60}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Alex Verma"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300">
            Responder Role / Specialization
          </label>
          <input
            type="text"
            maxLength={40}
            value={responderTag}
            onChange={(e) => setResponderTag(e.target.value)}
            placeholder="e.g. Field Responder"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SUGGESTED_ROLES.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setResponderTag(role)}
                className={`rounded-md border px-2 py-0.5 text-xs transition ${
                  responderTag === role
                    ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                    : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600'
                }`}
              >
                {role}
              </button>
            ))}
          </div>
        </div>

        {joinError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
            {joinError}
          </div>
        )}

        <button
          type="submit"
          disabled={joining}
          className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          {joining ? 'Joining Incident...' : 'Join Incident Workspace'}
        </button>
      </form>
    </div>
  );
}
