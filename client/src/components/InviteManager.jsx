import { useState } from 'react';
import { createInvite, revokeInvite } from '../lib/api.js';
import StatusPill from './StatusPill.jsx';

export default function InviteManager({
  incidentId,
  sessionToken,
  invites,
  readOnly,
  initialInviteUrl,
  onInvitesChanged,
}) {
  const [label, setLabel] = useState('Field Responder Invite');
  const [expiresInMinutes, setExpiresInMinutes] = useState('');
  const [latestInviteUrl, setLatestInviteUrl] = useState(initialInviteUrl || '');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [error, setError] = useState(null);

  async function handleCreateInvite(event) {
    event.preventDefault();
    if (readOnly || busy) return;

    setBusy(true);
    setError(null);
    setCopied(false);

    try {
      const payload = {
        label: label.trim() || 'Responder Invite',
        expiresInMinutes: expiresInMinutes === '' ? null : Number(expiresInMinutes),
      };
      const result = await createInvite(incidentId, payload, sessionToken);
      setLatestInviteUrl(result.inviteUrl);
      await onInvitesChanged();
    } catch (err) {
      setError(err.message || 'Failed to generate invite link.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(inviteId) {
    if (readOnly || revokingId) return;
    setRevokingId(inviteId);
    setError(null);
    try {
      await revokeInvite(incidentId, inviteId, sessionToken);
      await onInvitesChanged();
    } catch (err) {
      setError(err.message || 'Failed to revoke invite link.');
    } finally {
      setRevokingId(null);
    }
  }

  async function handleCopy(url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white">Invite Link Management</h2>
          <p className="text-xs text-slate-400">
            Tokens are SHA-256 hashed server-side. Each invite URL can be used successfully once.
          </p>
        </div>
        {readOnly && <StatusPill value="CLOSED" label="Locked (Closed)" />}
      </div>

      {latestInviteUrl && !readOnly && (
        <div className="mt-4 rounded-lg border border-sky-500/30 bg-sky-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-sky-300">
              Shareable One-Time Invite URL
            </span>
            <button
              type="button"
              onClick={() => handleCopy(latestInviteUrl)}
              className="rounded-md bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              {copied ? 'Copied!' : 'Copy Invite Link'}
            </button>
          </div>
          <p className="mt-2 break-all rounded bg-slate-950/80 px-3 py-2 font-mono text-xs text-sky-100">
            {latestInviteUrl}
          </p>
        </div>
      )}

      {!readOnly && (
        <form onSubmit={handleCreateInvite} className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-1">
            <label className="block text-xs font-medium text-slate-300">Invite Label</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={100}
              placeholder="e.g. Alpha Team"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Expiry</label>
            <select
              value={expiresInMinutes}
              onChange={(e) => setExpiresInMinutes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
            >
              <option value="">No expiry (until closed/revoked)</option>
              <option value="15">15 minutes</option>
              <option value="60">1 hour</option>
              <option value="360">6 hours</option>
              <option value="1440">24 hours</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {busy ? 'Generating...' : 'Generate New Invite'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="mt-5 space-y-2">
        {invites.length === 0 ? (
          <p className="text-sm text-slate-400">No invitation links found.</p>
        ) : (
          invites.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-white">{inv.label}</span>
                  <StatusPill value={inv.status} />
                </div>
                <p className="text-xs text-slate-400">
                  Joins: {inv.useCount} • Created {new Date(inv.createdAt).toLocaleString()}
                  {inv.status === 'CONSUMED' && inv.consumedAt
                    ? ` • Consumed ${new Date(inv.consumedAt).toLocaleString()}`
                    : inv.expiresAt
                      ? ` • Expires ${new Date(inv.expiresAt).toLocaleString()}`
                      : ' • No expiry'}
                </p>
              </div>
              {!readOnly && inv.status === 'ACTIVE' && (
                <button
                  type="button"
                  disabled={revokingId === inv.id}
                  onClick={() => handleRevoke(inv.id)}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  {revokingId === inv.id ? 'Revoking...' : 'Revoke'}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
