import { useEffect, useState } from 'react';
import { fetchIncidentMediaObjectUrl, uploadIncidentMedia } from '../lib/api.js';

const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const ACCEPTED_MEDIA_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

function MediaPreview({ incidentId, asset, sessionToken }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    let objectUrl;
    fetchIncidentMediaObjectUrl(incidentId, asset.id, sessionToken)
      .then((result) => {
        objectUrl = result;
        if (active) setUrl(result);
      })
      .catch((fetchError) => {
        if (active) setError(fetchError.message || 'Media unavailable.');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset.id, incidentId, sessionToken]);

  return (
    <article className="min-w-0 overflow-hidden rounded-lg border border-slate-800 bg-slate-950/70">
      {url && asset.mediaType === 'IMAGE' && <img src={url} alt={asset.originalName} className="aspect-video w-full object-cover" />}
      {url && asset.mediaType === 'VIDEO' && <video src={url} controls preload="metadata" className="aspect-video w-full bg-black object-contain" />}
      {!url && <div className="flex aspect-video items-center justify-center px-3 text-center text-xs text-slate-500">{error || 'Loading protected media…'}</div>}
      <div className="p-3">
        <p className="truncate text-xs font-medium text-slate-200">{asset.originalName}</p>
        <p className="mt-1 text-[11px] text-slate-500">{new Date(asset.createdAt).toLocaleString()} · {(asset.sizeBytes / 1024 / 1024).toFixed(1)} MB</p>
      </div>
    </article>
  );
}

function messageVisibleToParticipant(message, participantId) {
  return !message.recipientId
    || message.senderId === participantId
    || message.recipientId === participantId;
}

export default function CollaborationPanel({
  incidentId,
  sessionToken,
  socket,
  currentParticipant,
  participants = [],
  messages = [],
  mediaAssets = [],
  readOnly,
  onMessage,
  onMediaUploaded,
}) {
  const [text, setText] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const participantId = currentParticipant?.id;
  const visibleMessages = messages.filter((message) => messageVisibleToParticipant(message, participantId));

  function handleSend(event) {
    event.preventDefault();
    const messageText = text.trim();
    if (!socket?.connected || !messageText || sending || readOnly) return;
    setSending(true);
    setError(null);
    const payload = { text: messageText };
    if (recipientId) payload.recipientParticipantId = recipientId;
    socket.timeout(5000).emit('chat:send', payload, (timeoutError, response) => {
      setSending(false);
      if (timeoutError || !response?.ok) {
        setError(response?.error || 'Message was not delivered. Check your connection and try again.');
        return;
      }
      onMessage(response.message);
      setText('');
    });
  }

  async function handleUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploading || readOnly) return;
    if (!ACCEPTED_MEDIA_TYPES.has(file.type)) {
      setError('Choose a JPEG, PNG, WebP, MP4, WebM, or MOV file.');
      return;
    }
    if (file.size === 0 || file.size > MAX_MEDIA_BYTES) {
      setError('Media files must be larger than 0 bytes and no larger than 50 MB.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      await uploadIncidentMedia(incidentId, file, sessionToken);
      await onMediaUploaded();
    } catch (uploadError) {
      setError(uploadError.message || 'Media upload failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Incident Chat</h2>
            <p className="text-xs text-slate-400">Group messages and private participant messages.</p>
          </div>
          {readOnly && <span className="text-xs text-amber-300">Read-only</span>}
        </div>
        <div className="mt-4 flex max-h-80 min-h-40 flex-col gap-2 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          {visibleMessages.length === 0 ? (
            <p className="m-auto text-sm text-slate-500">No messages yet.</p>
          ) : visibleMessages.map((message) => (
            <article key={message.id} className="rounded-md border border-slate-800 bg-slate-900/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sky-200">
                  {message.senderName}{message.recipientName ? ` → ${message.senderId === participantId ? message.recipientName : 'you'}` : ''}
                </span>
                <time className="text-[10px] text-slate-500">{new Date(message.createdAt).toLocaleString()}</time>
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-200">{message.text}</p>
              {message.media && <p className="mt-1 text-xs text-slate-400">Attachment: {message.media.originalName}</p>}
            </article>
          ))}
        </div>
        {!readOnly && (
          <form onSubmit={handleSend} className="mt-3 space-y-2">
            <label className="block text-xs text-slate-400" htmlFor="chat-recipient">Send to</label>
            <select
              id="chat-recipient"
              value={recipientId}
              onChange={(event) => setRecipientId(event.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="">Everyone in this incident</option>
              {participants.filter((person) => person.id !== participantId).map((person) => (
                <option key={person.id} value={person.id}>{person.displayName}</option>
              ))}
            </select>
            <div className="flex gap-2">
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value.slice(0, 2000))}
                maxLength={2000}
                rows={2}
                aria-label="Message"
                placeholder="Write a message…"
                className="min-w-0 flex-1 resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <button type="submit" disabled={sending || !text.trim() || !socket?.connected} className="self-end rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">
                {sending ? 'Sending…' : 'Send'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Shared Media</h2>
            <p className="text-xs text-slate-400">Private to this incident’s participants.</p>
          </div>
          {!readOnly && (
            <label className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700">
              {uploading ? 'Uploading…' : 'Share photo or video'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                disabled={uploading}
                onChange={handleUpload}
                className="sr-only"
              />
            </label>
          )}
        </div>
        {mediaAssets.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No media shared yet.</p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3">
            {mediaAssets.map((asset) => (
              <MediaPreview key={asset.id} incidentId={incidentId} asset={asset} sessionToken={sessionToken} />
            ))}
          </div>
        )}
      </section>
      {error && <div role="alert" className="lg:col-span-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</div>}
    </div>
  );
}