import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChatMessage, Incident, MapAnnotation, MediaAsset, Participant, TimelineEvent } from '../models/index.js';
import { AppError } from '../utils/errors.js';

const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const UPLOAD_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../uploads');

export const MEDIA_MIME_TYPES = {
  'image/jpeg': 'IMAGE',
  'image/png': 'IMAGE',
  'image/webp': 'IMAGE',
  'video/mp4': 'VIDEO',
  'video/webm': 'VIDEO',
  'video/quicktime': 'VIDEO',
};

export function validateMediaContent(mimeType, buffer) {
  if (!Object.hasOwn(MEDIA_MIME_TYPES, mimeType)) {
    throw new AppError(415, 'Only JPEG, PNG, WebP, MP4, WebM, and MOV files are supported.', 'MEDIA_TYPE_UNSUPPORTED');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'The uploaded file is empty.', 'MEDIA_EMPTY');
  }
  if (buffer.length > MAX_MEDIA_BYTES) {
    throw new AppError(413, 'Media files must not exceed 50 MB.', 'MEDIA_TOO_LARGE');
  }

  const validSignature = {
    'image/jpeg': () => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
    'image/png': () => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/webp': () => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
    'video/mp4': () => buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp',
    'video/quicktime': () => buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp',
    'video/webm': () => buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  }[mimeType]();
  if (!validSignature) {
    throw new AppError(415, 'The uploaded file does not match its declared media type.', 'MEDIA_SIGNATURE_INVALID');
  }
  return MEDIA_MIME_TYPES[mimeType];
}

export function mediaStoragePath(uploadRoot, incidentId, filename) {
  if (
    typeof incidentId !== 'string' ||
    typeof filename !== 'string' ||
    /[\\/]/.test(incidentId) ||
    /[\\/]/.test(filename) ||
    incidentId === '.' ||
    incidentId === '..' ||
    filename === '.' ||
    filename === '..'
  ) {
    throw new AppError(400, 'Invalid media storage path.', 'MEDIA_PATH_INVALID');
  }
  const root = resolve(uploadRoot);
  const absolute = resolve(root, incidentId.toString(), filename);
  const pathFromRoot = relative(root, absolute);
  if (!pathFromRoot || pathFromRoot.startsWith('..') || isAbsolute(pathFromRoot)) {
    throw new AppError(400, 'Invalid media storage path.', 'MEDIA_PATH_INVALID');
  }
  return { absolute, relative: pathFromRoot.split(sep).join('/') };
}

function safeOriginalName(value) {
  const name = String(value || 'upload').replaceAll('\\', '/').split('/').pop();
  const safe = (name || 'upload').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 255);
  return safe || 'upload';
}

function lean(query) {
  if (typeof query?.sort === 'function') query = query.sort({ createdAt: 1 });
  if (typeof query?.limit === 'function') query = query.limit(500);
  if (typeof query?.lean === 'function') query = query.lean();
  return query;
}

function mediaMetadata(asset) {
  return {
    id: asset._id.toString(),
    incidentId: asset.incidentId.toString(),
    uploadedById: asset.uploadedById.toString(),
    mediaType: asset.mediaType,
    originalName: asset.originalName,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    createdAt: asset.createdAt,
    contentUrl: `/api/incidents/${asset.incidentId.toString()}/media/${asset._id.toString()}/content`,
  };
}

export function incidentChatFilter(incident, participant) {
  return {
    incidentId: incident._id,
    $or: [
      { recipientId: null },
      { recipientId: { $exists: false } },
      { senderId: participant._id },
      { recipientId: participant._id },
    ],
  };
}

export function collaborationParticipantRoom(incidentId, participantId) {
  return `incident:${incidentId.toString()}:participant:${participantId.toString()}`;
}

export class CollaborationService {
  constructor({
    ChatMessageModel = ChatMessage,
    MediaAssetModel = MediaAsset,
    MapAnnotationModel = MapAnnotation,
    ParticipantModel = Participant,
    IncidentModel = Incident,
    TimelineEventModel = TimelineEvent,
    uploadRoot = UPLOAD_ROOT,
    fileOps = { mkdir, writeFile, unlink, createReadStream },
  } = {}) {
    this.ChatMessageModel = ChatMessageModel;
    this.MediaAssetModel = MediaAssetModel;
    this.MapAnnotationModel = MapAnnotationModel;
    this.ParticipantModel = ParticipantModel;
    this.IncidentModel = IncidentModel;
    this.TimelineEventModel = TimelineEventModel;
    this.uploadRoot = uploadRoot;
    this.fileOps = fileOps;
  }

  assertIncidentAccess(incident, participant, { write = false } = {}) {
    if (!participant || participant.incidentId.toString() !== incident._id.toString()) {
      throw new AppError(403, 'Participant is not authorized for this incident.', 'CROSS_INCIDENT_FORBIDDEN');
    }
    if (write && incident.status !== 'ACTIVE') {
      throw new AppError(403, 'Incident is closed. Collaboration is read-only.', 'INCIDENT_CLOSED');
    }
  }

  async listMessages({ incident, participant }) {
    this.assertIncidentAccess(incident, participant);
    const records = await lean(this.ChatMessageModel.find(incidentChatFilter(incident, participant)));
    return records.map((record) => ({
      id: record._id.toString(),
      incidentId: record.incidentId.toString(),
      senderId: record.senderId.toString(),
      senderName: record.senderName,
      recipientId: record.recipientId?.toString?.() ?? null,
      recipientName: record.recipientName ?? null,
      text: record.text,
      mediaId: record.mediaId?.toString?.() ?? null,
      createdAt: record.createdAt,
    }));
  }

  async createMessage({ incident, participant, input }) {
    this.assertIncidentAccess(incident, participant, { write: true });
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > 2000) {
      throw new AppError(400, 'Message text must contain 1 to 2000 characters.', 'CHAT_MESSAGE_INVALID');
    }

    let recipient = null;
    if (input.recipientParticipantId) {
      recipient = await this.ParticipantModel.findOne({
        _id: input.recipientParticipantId,
        incidentId: incident._id,
      });
      if (!recipient) {
        throw new AppError(404, 'Message recipient is not in this incident.', 'CHAT_RECIPIENT_NOT_FOUND');
      }
      if (recipient._id.toString() === participant._id.toString()) {
        throw new AppError(400, 'You cannot send a direct message to yourself.', 'CHAT_RECIPIENT_INVALID');
      }
    }

    let media = null;
    if (input.mediaId) {
      media = await this.MediaAssetModel.findOne({ _id: input.mediaId, incidentId: incident._id });
      if (!media) throw new AppError(404, 'Attached media is not available in this incident.', 'CHAT_MEDIA_NOT_FOUND');
    }

    const saved = await this.ChatMessageModel.create({
      incidentId: incident._id,
      senderId: participant._id,
      senderName: participant.displayName,
      recipientId: recipient?._id ?? null,
      recipientName: recipient?.displayName ?? null,
      text,
      mediaId: media?._id ?? null,
    });
    const message = {
      id: saved._id.toString(),
      incidentId: incident._id.toString(),
      senderId: participant._id.toString(),
      senderName: participant.displayName,
      recipientId: recipient?._id.toString() ?? null,
      recipientName: recipient?.displayName ?? null,
      text: saved.text,
      media: media ? mediaMetadata(media) : null,
      mediaId: media?._id.toString() ?? null,
      createdAt: saved.createdAt,
    };

    try {
      await this.TimelineEventModel.create({
        incidentId: incident._id,
        actorId: participant._id,
        actorName: participant.displayName,
        eventType: 'CHAT_MESSAGE_SENT',
        summary: recipient
          ? `${participant.displayName} sent a private message.`
          : `${participant.displayName} sent a group message.`,
        metadata: { messageId: message.id, isDirect: Boolean(recipient) },
      });
    } catch (error) {
      await this.ChatMessageModel.deleteOne({ _id: saved._id, incidentId: incident._id });
      throw error;
    }

    return {
      message,
      rooms: recipient
        ? [
            collaborationParticipantRoom(incident._id, participant._id),
            collaborationParticipantRoom(incident._id, recipient._id),
          ]
        : [`incident:${incident._id.toString()}`],
    };
  }

  async listMedia({ incident, participant }) {
    this.assertIncidentAccess(incident, participant);
    const records = await lean(this.MediaAssetModel.find({ incidentId: incident._id }));
    return records.map(mediaMetadata);
  }

  async uploadMedia({ incident, participant, mimeType, originalName, buffer }) {
    this.assertIncidentAccess(incident, participant, { write: true });
    const mediaType = validateMediaContent(mimeType, buffer);
    const incidentId = incident._id.toString();
    const filename = `${crypto.randomUUID()}`;
    const stored = mediaStoragePath(this.uploadRoot, incidentId, filename);
    await this.fileOps.mkdir(dirname(stored.absolute), { recursive: true });
    await this.fileOps.writeFile(stored.absolute, buffer, { flag: 'wx' });

    let asset;
    try {
      asset = await this.MediaAssetModel.create({
        incidentId: incident._id,
        uploadedById: participant._id,
        mediaType,
        originalName: safeOriginalName(originalName),
        mimeType,
        sizeBytes: buffer.length,
        storagePath: stored.relative,
      });
      await this.TimelineEventModel.create({
        incidentId: incident._id,
        actorId: participant._id,
        actorName: participant.displayName,
        eventType: 'MEDIA_SHARED',
        summary: `${participant.displayName} shared ${mediaType.toLowerCase()} media.`,
        metadata: { mediaId: asset._id.toString(), mediaType },
      });
    } catch (error) {
      if (asset) await this.MediaAssetModel.deleteOne({ _id: asset._id, incidentId: incident._id });
      await this.fileOps.unlink(stored.absolute).catch(() => undefined);
      throw error;
    }
    return mediaMetadata(asset);
  }

  async resolveMediaFile({ incident, participant, mediaId }) {
    this.assertIncidentAccess(incident, participant);
    const asset = await this.MediaAssetModel.findOne({ _id: mediaId, incidentId: incident._id });
    if (!asset) throw new AppError(404, 'Media was not found in this incident.', 'MEDIA_NOT_FOUND');
    const stored = mediaStoragePath(this.uploadRoot, incident._id.toString(), asset.storagePath.split('/').pop());
    return { asset, path: stored.absolute };
  }

  async listAnnotations({ incident, participant }) {
    this.assertIncidentAccess(incident, participant);
    const records = await lean(this.MapAnnotationModel.find({ incidentId: incident._id, isDeleted: false }));
    return records.map((record) => ({
      ...record,
      id: record._id.toString(),
      incidentId: record.incidentId.toString(),
      createdById: record.createdById.toString(),
      updatedById: record.updatedById?.toString?.() ?? null,
    }));
  }

  async createAnnotation({ incident, participant, input }) {
    this.assertIncidentAccess(incident, participant, { write: true });
    const annotation = await this.MapAnnotationModel.create({
      ...input,
      incidentId: incident._id,
      createdById: participant._id,
    });
    const eventType = input.kind === 'PIN' ? 'ANNOTATION_ADDED' : 'DANGER_ZONE_ADDED';
    try {
      await this.TimelineEventModel.create({
        incidentId: incident._id,
        actorId: participant._id,
        actorName: participant.displayName,
        eventType,
        summary: `${participant.displayName} added ${input.title}.`,
        metadata: { annotationId: annotation._id.toString(), kind: input.kind },
      });
    } catch (error) {
      await this.MapAnnotationModel.deleteOne({ _id: annotation._id, incidentId: incident._id });
      throw error;
    }
    return {
      ...annotation.toJSON(),
      id: annotation._id.toString(),
      incidentId: incident._id.toString(),
      createdById: participant._id.toString(),
    };
  }

  async removeAnnotation({ incident, participant, annotationId }) {
    this.assertIncidentAccess(incident, participant, { write: true });
    const annotation = await this.MapAnnotationModel.findOne({
      _id: annotationId,
      incidentId: incident._id,
      isDeleted: false,
    });
    if (!annotation) throw new AppError(404, 'Annotation was not found in this incident.', 'ANNOTATION_NOT_FOUND');
    const ownerId = incident.createdByParticipantId?.toString();
    const isCreator = annotation.createdById.toString() === participant._id.toString();
    const isOwner = participant.role === 'ORGANIZER' && ownerId === participant._id.toString();
    if (!isCreator && !isOwner) {
      throw new AppError(403, 'Only the annotation creator or incident owner can remove it.', 'ANNOTATION_DELETE_FORBIDDEN');
    }

    const previousState = {
      isDeleted: annotation.isDeleted,
      deletedAt: annotation.deletedAt,
      updatedById: annotation.updatedById,
    };
    annotation.isDeleted = true;
    annotation.deletedAt = new Date();
    annotation.updatedById = participant._id;
    await annotation.save();
    try {
      await this.TimelineEventModel.create({
        incidentId: incident._id,
        actorId: participant._id,
        actorName: participant.displayName,
        eventType: 'ANNOTATION_REMOVED',
        summary: `${participant.displayName} removed ${annotation.title}.`,
        metadata: { annotationId: annotation._id.toString(), kind: annotation.kind },
      });
    } catch (error) {
      Object.assign(annotation, previousState);
      await annotation.save();
      throw error;
    }
    return { id: annotation._id.toString(), incidentId: incident._id.toString(), removed: true };
  }
}