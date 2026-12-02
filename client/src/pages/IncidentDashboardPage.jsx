import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  closeIncident,
  createIncidentAnnotation,
  fetchCollaboration,
  fetchIncidentDashboard,
  removeIncidentAnnotation,
} from '../lib/api.js';
import {
  getIncidentSession,
  updateRecentIncidentStatus,
} from '../lib/session.js';
import InviteManager from '../components/InviteManager.jsx';
import StatusPill from '../components/StatusPill.jsx';
import DroneAssociationPanel from '../components/DroneAssociationPanel.jsx';
import ParticipantLocationControl from '../components/ParticipantLocationControl.jsx';
import CollaborationPanel from '../components/CollaborationPanel.jsx';

const IncidentMap = lazy(() => import('../components/IncidentMap.jsx'));

function appendUnique(items, item) {
  return items.some((existing) => existing.id === item.id) ? items : [...items, item];
}

export default function IncidentDashboardPage({ incidentId, initialInviteUrl, navigate, socket, realtimeReady }) {
  const session = getIncidentSession(incidentId);
  const sessionToken = session?.sessionToken || null;

  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [closing, setClosing] = useState(false);
  const [collaboration, setCollaboration] = useState({ chatMessages: [], mediaAssets: [], annotations: [] });

  const loadDashboard = useCallback(async () => {
    if (!sessionToken) {
      setLoading(false);
      setError('No active session token found for this incident. Join via an invite link.');
      return;
    }

    try {
      const data = await fetchIncidentDashboard(incidentId, sessionToken);
      setDashboard(data);
      updateRecentIncidentStatus(incidentId, data.incident.status);
      setError(null);
    } catch (err) {
      setError(err.message || 'Unable to load incident dashboard.');
    } finally {
      setLoading(false);
    }
  }, [incidentId, sessionToken]);

  const loadCollaboration = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const data = await fetchCollaboration(incidentId, sessionToken);
      setCollaboration(data);
    } catch (err) {
      setError(err.message || 'Unable to load incident collaboration history.');
    }
  }, [incidentId, sessionToken]);

  useEffect(() => {
    setLoading(true);
    loadDashboard();
    loadCollaboration();
  }, [loadDashboard, loadCollaboration]);

  useEffect(() => {
    if (!socket) return undefined;
    let hasConnected = false;
    const handleConnect = () => {
      if (hasConnected) {
        void loadDashboard();
        void loadCollaboration();
      }
      hasConnected = true;
    };
    socket.on('connect', handleConnect);
    return () => socket.off('connect', handleConnect);
  }, [loadCollaboration, loadDashboard, socket]);

  useEffect(() => {
    if (!socket) return undefined;
    const handleChatMessage = (message) => {
      if (message?.incidentId !== incidentId) return;
      setCollaboration((current) => ({
        ...current,
        chatMessages: appendUnique(current.chatMessages, message),
      }));
    };
    const handleMediaShared = (asset) => {
      if (asset?.incidentId !== incidentId) return;
      setCollaboration((current) => ({
        ...current,
        mediaAssets: appendUnique(current.mediaAssets, asset),
      }));
    };
    const handleAnnotationCreated = (event) => {
      if (event?.incidentId !== incidentId || !event.annotation) return;
      setCollaboration((current) => ({
        ...current,
        annotations: appendUnique(current.annotations, event.annotation),
      }));
    };
    const handleAnnotationRemoved = (event) => {
      if (event?.incidentId !== incidentId) return;
      setCollaboration((current) => ({
        ...current,
        annotations: current.annotations.filter((item) => item.id !== event.id),
      }));
    };
    socket.on('chat:message', handleChatMessage);
    socket.on('media:shared', handleMediaShared);
    socket.on('annotation:created', handleAnnotationCreated);
    socket.on('annotation:removed', handleAnnotationRemoved);
    return () => {
      socket.off('chat:message', handleChatMessage);
      socket.off('media:shared', handleMediaShared);
      socket.off('annotation:created', handleAnnotationCreated);
      socket.off('annotation:removed', handleAnnotationRemoved);
    };
  }, [incidentId, socket]);

  useEffect(() => {
    if (!socket) return undefined;
    const handleIncidentClosed = (event) => {
      if (event?.incidentId === incidentId) void loadDashboard();
    };
    socket.on('incident:closed', handleIncidentClosed);
    return () => socket.off('incident:closed', handleIncidentClosed);
  }, [incidentId, loadDashboard, socket]);

  async function handleCloseIncident() {
    if (!sessionToken || closing) return;
    setClosing(true);
    setError(null);

    try {
      await closeIncident(incidentId, sessionToken);
      setConfirmClose(false);
      await loadDashboard();
    } catch (err) {
      setError(err.message || 'Failed to close incident.');
    } finally {
      setClosing(false);
    }
  }

  async function handleCreateAnnotation(input) {
    try {
      const { annotation } = await createIncidentAnnotation(incidentId, input, sessionToken);
      setCollaboration((current) => ({
        ...current,
        annotations: appendUnique(current.annotations, annotation),
      }));
    } catch (err) {
      setError(err.message || 'Unable to save map annotation.');
      throw err;
    }
  }

  async function handleRemoveAnnotation(annotationId) {
    try {
      await removeIncidentAnnotation(incidentId, annotationId, sessionToken);
      setCollaboration((current) => ({
        ...current,
        annotations: current.annotations.filter((item) => item.id !== annotationId),
      }));
    } catch (err) {
      setError(err.message || 'Unable to remove map annotation.');
      throw err;
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-300">
        Loading incident workspace...
      </div>
    );
  }

  if (error && !dashboard) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
        <h2 className="text-lg font-semibold text-rose-200">Access Restricted</h2>
        <p className="mt-2 text-sm text-rose-100/90">{error}</p>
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

  const {
    incident,
    currentParticipant,
    participants,
    invites,
    timelineEvents,
    readOnly,
  } = dashboard;
  const isOrganizer = currentParticipant.role === 'ORGANIZER';

  return (
    <div className="space-y-6">
      {readOnly && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-5 py-3 text-sm text-amber-100">
          <strong className="font-semibold">Incident Closed — Read-Only Historical Review:</strong>{' '}
          All live modifications and invitation links are permanently locked.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill value={incident.status} />
              <StatusPill value={incident.severity} />
              <StatusPill
                value={currentParticipant.role}
                label={`You: ${currentParticipant.displayName} (${currentParticipant.role})`}
              />
            </div>
            <h2 className="text-2xl font-semibold text-white">{incident.title}</h2>
            {incident.description && (
              <p className="max-w-3xl text-sm text-slate-300">{incident.description}</p>
            )}
            <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-400">
              <span>
                Origin:{' '}
                <code className="font-mono text-slate-200">
                  {incident.origin.lat.toFixed(5)}, {incident.origin.lng.toFixed(5)}
                </code>
              </span>
              <span>Created: {new Date(incident.createdAt).toLocaleString()}</span>
              {incident.closedAt && (
                <span>Closed: {new Date(incident.closedAt).toLocaleString()}</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadDashboard}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Refresh
            </button>

            {isOrganizer && !readOnly && !confirmClose && (
              <button
                type="button"
                onClick={() => setConfirmClose(true)}
                className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
              >
                Close Incident
              </button>
            )}
          </div>
        </div>

        {isOrganizer && !readOnly && confirmClose && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-4">
            <p className="text-sm text-rose-100">
              Closing this incident will revoke all active invite links and permanently switch all
              participants to read-only review.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={closing}
                onClick={handleCloseIncident}
                className="rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {closing ? 'Closing...' : 'Confirm Close Incident'}
              </button>
            </div>
          </div>
        )}
      </section>

      <ParticipantLocationControl
        incidentId={incident.id}
        sessionToken={sessionToken}
        readOnly={readOnly}
        initiallySharing={currentParticipant.isLocationSharing}
      />

      <Suspense fallback={<div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">Loading incident map...</div>}>
        <IncidentMap
          incident={incident}
          drones={dashboard.drones || []}
          participants={participants}
          annotations={collaboration.annotations}
          currentParticipant={currentParticipant}
          isOwner={isOrganizer}
          readOnly={readOnly}
          onCreateAnnotation={handleCreateAnnotation}
          onRemoveAnnotation={handleRemoveAnnotation}
          socket={socket}
          realtimeReady={realtimeReady}
        />
      </Suspense>

      <CollaborationPanel
        incidentId={incident.id}
        sessionToken={sessionToken}
        socket={socket}
        currentParticipant={currentParticipant}
        participants={participants}
        messages={collaboration.chatMessages}
        mediaAssets={collaboration.mediaAssets}
        readOnly={readOnly}
        onMessage={(message) => setCollaboration((current) => ({
          ...current,
          chatMessages: appendUnique(current.chatMessages, message),
        }))}
        onMediaUploaded={loadCollaboration}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">
              Participants ({participants.length})
            </h2>
            <span className="text-xs text-slate-400">Incident-scoped roster</span>
          </div>

          <div className="mt-4 space-y-2.5">
            {participants.map((p) => {
              const isSelf = p.id === currentParticipant.id;
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-3 w-3 rounded-full ring-2 ring-slate-800"
                      style={{ backgroundColor: p.color }}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">{p.displayName}</span>
                        {isSelf && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        {p.responderTag || p.role} • Joined{' '}
                        {new Date(p.joinedAt).toLocaleTimeString()}
                      </p>
                    </div>
                  </div>
                  <StatusPill value={p.role} />
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <h2 className="text-base font-semibold text-white">
            Incident Timeline ({timelineEvents.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Chronological audit log of lifecycle & membership events.
          </p>

          <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto pr-1">
            {timelineEvents.map((ev) => (
              <div
                key={ev.id}
                className="rounded-lg border border-slate-800 bg-slate-950/70 px-4 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-sky-300">
                    {ev.eventType}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-200">{ev.summary}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <DroneAssociationPanel
        incidentId={incident.id}
        sessionToken={sessionToken}
        participant={currentParticipant}
        drones={dashboard.drones || []}
        readOnly={readOnly}
        socket={socket}
        onDronesChanged={loadDashboard}
      />

      {isOrganizer && (
        <InviteManager
          incidentId={incident.id}
          sessionToken={sessionToken}
          invites={invites}
          readOnly={readOnly}
          initialInviteUrl={initialInviteUrl}
          onInvitesChanged={loadDashboard}
        />
      )}
    </div>
  );
}
