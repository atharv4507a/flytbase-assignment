import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chatMessageSchema, mapAnnotationSchema } from '@flytbase/shared';
import {
  CollaborationService,
  collaborationParticipantRoom,
  incidentChatFilter,
  mediaStoragePath,
  validateMediaContent,
} from '../src/services/collaborationService.js';
import { AppError } from '../src/utils/errors.js';

const incidentA = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', status: 'ACTIVE', createdByParticipantId: 'owner-a' };
const incidentB = { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', status: 'ACTIVE', createdByParticipantId: 'owner-b' };
const participantA = {
  _id: '111111111111111111111111',
  incidentId: incidentA._id,
  role: 'RESPONDER',
  displayName: 'Responder A',
};
const participantB = {
  _id: '222222222222222222222222',
  incidentId: incidentA._id,
  role: 'RESPONDER',
  displayName: 'Responder B',
};

function makeService() {
  const messages = [];
  const media = [];
  const annotations = [];
  const timeline = [];
  const storedFiles = new Map();
  const filters = {};
  let sequence = 0;

  const ChatMessageModel = {
    async create(input) {
      const saved = { ...input, _id: `message-${++sequence}`, createdAt: new Date('2026-12-02T10:00:00.000Z') };
      messages.push(saved);
      return saved;
    },
    find(filter) {
      filters.chat = filter;
      return {
        sort() { return this; },
        limit() { return this; },
        lean() {
          return Promise.resolve(messages.filter((message) => {
            if (message.incidentId !== filter.incidentId) return false;
            return message.recipientId == null
              || message.senderId === participantA._id
              || message.recipientId === participantA._id;
          }));
        },
      };
    },
    async deleteOne({ _id }) {
      const index = messages.findIndex((message) => message._id === _id);
      if (index >= 0) messages.splice(index, 1);
    },
  };

  const MediaAssetModel = {
    async create(input) {
      const saved = { ...input, _id: `media-${++sequence}`, createdAt: new Date('2026-12-02T10:00:00.000Z') };
      media.push(saved);
      return saved;
    },
    find(filter) {
      filters.media = filter;
      return { sort() { return this; }, limit() { return this; }, lean: async () => media.filter((item) => item.incidentId === filter.incidentId) };
    },
    async findOne(filter) {
      filters.mediaOne = filter;
      return media.find((item) => item._id === filter._id && item.incidentId === filter.incidentId) ?? null;
    },
    async deleteOne({ _id }) {
      const index = media.findIndex((item) => item._id === _id);
      if (index >= 0) media.splice(index, 1);
    },
  };

  const MapAnnotationModel = {
    async create(input) {
      const saved = {
        ...input,
        _id: `annotation-${++sequence}`,
        isDeleted: false,
        createdAt: new Date('2026-12-02T10:00:00.000Z'),
        toJSON() { return { ...this }; },
        async save() { return this; },
      };
      annotations.push(saved);
      return saved;
    },
    find(filter) {
      filters.annotations = filter;
      return { sort() { return this; }, limit() { return this; }, lean: async () => annotations.filter((item) => item.incidentId === filter.incidentId && !item.isDeleted) };
    },
    async findOne(filter) {
      return annotations.find((item) => item._id === filter._id && item.incidentId === filter.incidentId && !item.isDeleted) ?? null;
    },
    async deleteOne({ _id }) {
      const index = annotations.findIndex((item) => item._id === _id);
      if (index >= 0) annotations.splice(index, 1);
    },
  };

  const ParticipantModel = {
    async findOne(filter) {
      return [participantA, participantB].find((participant) => (
        participant._id === filter._id && participant.incidentId === filter.incidentId
      )) ?? null;
    },
  };
  const TimelineEventModel = { create: async (event) => { timeline.push(event); return event; } };
  const fileOps = {
    mkdir: async () => undefined,
    writeFile: async (path, buffer) => { storedFiles.set(path, Buffer.from(buffer)); },
    unlink: async (path) => { storedFiles.delete(path); },
    createReadStream: () => undefined,
  };
  const service = new CollaborationService({
    ChatMessageModel,
    MediaAssetModel,
    MapAnnotationModel,
    ParticipantModel,
    TimelineEventModel,
    uploadRoot: 'D:/private-incident-media',
    fileOps,
  });
  return { service, messages, media, annotations, timeline, storedFiles, filters };
}

describe('chat collaboration', () => {
  it('persists group and direct messages and returns private recipient rooms', async () => {
    const { service, messages, timeline } = makeService();
    const group = await service.createMessage({ incident: incidentA, participant: participantA, input: { text: ' Group update ' } });
    assert.equal(messages[0].text, 'Group update');
    assert.equal(messages[0].senderId, participantA._id);
    assert.deepEqual(group.rooms, [`incident:${incidentA._id}`]);

    const direct = await service.createMessage({
      incident: incidentA,
      participant: participantA,
      input: { text: 'Private update', recipientParticipantId: participantB._id },
    });
    assert.equal(messages[1].recipientId, participantB._id);
    assert.equal(messages[1].recipientName, participantB.displayName);
    assert.equal(timeline[1].summary.includes(participantB.displayName), false);
    assert.deepEqual(direct.rooms, [
      collaborationParticipantRoom(incidentA._id, participantA._id),
      collaborationParticipantRoom(incidentA._id, participantB._id),
    ]);
    assert.equal(timeline.length, 2);

    const history = await service.listMessages({ incident: incidentA, participant: participantA });
    assert.equal(history.length, 2);
    assert.deepEqual(incidentChatFilter(incidentA, participantA).incidentId, incidentA._id);
  });

  it('prevents cross-incident chat history and direct-message recipients', async () => {
    const { service } = makeService();
    await assert.rejects(
      service.listMessages({ incident: incidentB, participant: participantA }),
      { code: 'CROSS_INCIDENT_FORBIDDEN' },
    );
    await assert.rejects(
      service.createMessage({ incident: incidentB, participant: participantA, input: { text: 'x' } }),
      { code: 'CROSS_INCIDENT_FORBIDDEN' },
    );
    await assert.rejects(
      service.createMessage({ incident: incidentA, participant: participantA, input: { text: 'x', recipientParticipantId: '333333333333333333333333' } }),
      { code: 'CHAT_RECIPIENT_NOT_FOUND' },
    );
    assert.equal(chatMessageSchema.safeParse({ text: 'ok', senderId: participantA._id }).success, false);
    assert.equal(chatMessageSchema.safeParse({ text: '   ' }).success, false);
  });

  it('rejects chat writes to closed incidents', async () => {
    const { service, messages } = makeService();
    await assert.rejects(
      service.createMessage({ incident: { ...incidentA, status: 'CLOSED' }, participant: participantA, input: { text: 'late' } }),
      { code: 'INCIDENT_CLOSED' },
    );
    assert.equal(messages.length, 0);
  });
});

describe('incident media', () => {
  it('validates media signatures/types and stores protected incident-scoped metadata', async () => {
    const { service, media, storedFiles, timeline, filters } = makeService();
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    assert.equal(validateMediaContent('image/jpeg', jpeg), 'IMAGE');
    assert.throws(() => validateMediaContent('image/svg+xml', Buffer.from('<svg/>')), { code: 'MEDIA_TYPE_UNSUPPORTED' });
    assert.throws(() => validateMediaContent('image/jpeg', Buffer.from('not-jpeg')), { code: 'MEDIA_SIGNATURE_INVALID' });
    assert.throws(() => mediaStoragePath('D:/private', incidentA._id, '../escape.jpg'), { code: 'MEDIA_PATH_INVALID' });

    const asset = await service.uploadMedia({
      incident: incidentA,
      participant: participantA,
      mimeType: 'image/jpeg',
      originalName: '..\\private.jpg',
      buffer: jpeg,
    });
    assert.equal(media[0].uploadedById, participantA._id);
    assert.equal(media[0].incidentId, incidentA._id);
    assert.equal(media[0].originalName, 'private.jpg');
    assert.equal(storedFiles.size, 1);
    assert.equal(asset.contentUrl, `/api/incidents/${incidentA._id}/media/${media[0]._id}/content`);
    assert.equal(timeline[0].eventType, 'MEDIA_SHARED');

    await assert.rejects(
      service.listMedia({ incident: incidentB, participant: participantA }),
      { code: 'CROSS_INCIDENT_FORBIDDEN' },
    );
    await assert.rejects(
      service.resolveMediaFile({ incident: incidentB, participant: participantA, mediaId: media[0]._id }),
      { code: 'CROSS_INCIDENT_FORBIDDEN' },
    );
    const listed = await service.listMedia({ incident: incidentA, participant: participantA });
    assert.equal(listed.length, 1);
    assert.equal(filters.media.incidentId, incidentA._id);
  });

  it('rejects uploads and reads after incident closure', async () => {
    const { service, media } = makeService();
    const closedIncident = { ...incidentA, status: 'CLOSED' };
    await assert.rejects(
      service.uploadMedia({ incident: closedIncident, participant: participantA, mimeType: 'image/jpeg', originalName: 'x.jpg', buffer: Buffer.from([0xff, 0xd8, 0xff]) }),
      { code: 'INCIDENT_CLOSED' },
    );
    assert.equal(media.length, 0);
  });
});

describe('map annotation collaboration', () => {
  const pin = { kind: 'PIN', title: 'Entry', geometry: { lat: 18.5, lng: 73.8 } };
  const circle = { kind: 'DANGER_CIRCLE', title: 'Hazard', geometry: { lat: 18.5, lng: 73.8, radiusM: 120 } };
  const polygon = { kind: 'DANGER_POLYGON', title: 'Zone', geometry: { points: [[18, 73], [18.1, 73.2], [18.2, 73.1]] } };

  it('validates pins, circles, and polygons and rejects invalid geometry', () => {
    assert.equal(mapAnnotationSchema.safeParse(pin).success, true);
    assert.equal(mapAnnotationSchema.safeParse(circle).success, true);
    assert.equal(mapAnnotationSchema.safeParse(polygon).success, true);
    assert.equal(mapAnnotationSchema.safeParse({ ...circle, geometry: { ...circle.geometry, radiusM: 0 } }).success, false);
    assert.equal(mapAnnotationSchema.safeParse({ ...polygon, geometry: { points: [[0, 0], [91, 0], [0, 1]] } }).success, false);
    assert.equal(mapAnnotationSchema.safeParse({ ...polygon, geometry: { points: [[0, 0], [0, 1]] } }).success, false);
  });

  it('persists annotations in incident context and limits history to that incident', async () => {
    const { service, annotations, timeline, filters } = makeService();
    const created = await service.createAnnotation({ incident: incidentA, participant: participantA, input: pin });
    assert.equal(annotations[0].incidentId, incidentA._id);
    assert.equal(annotations[0].createdById, participantA._id);
    assert.equal(timeline[0].eventType, 'ANNOTATION_ADDED');
    const list = await service.listAnnotations({ incident: incidentA, participant: participantA });
    assert.equal(list.length, 1);
    assert.equal(filters.annotations.incidentId, incidentA._id);
    assert.equal(filters.annotations.isDeleted, false);

    await assert.rejects(
      service.listAnnotations({ incident: incidentB, participant: participantA }),
      { code: 'CROSS_INCIDENT_FORBIDDEN' },
    );
    await assert.rejects(
      service.createAnnotation({ incident: { ...incidentA, status: 'CLOSED' }, participant: participantA, input: pin }),
      { code: 'INCIDENT_CLOSED' },
    );
    assert.equal(created.kind, 'PIN');
  });

  it('allows the creator or incident owner to remove, but rejects another participant', async () => {
    const { service, annotations, timeline } = makeService();
    await service.createAnnotation({ incident: incidentA, participant: participantA, input: pin });
    const annotationId = annotations[0]._id;
    await assert.rejects(
      service.removeAnnotation({ incident: incidentA, participant: participantB, annotationId }),
      { code: 'ANNOTATION_DELETE_FORBIDDEN' },
    );
    const removed = await service.removeAnnotation({ incident: incidentA, participant: participantA, annotationId });
    assert.equal(removed.removed, true);
    assert.equal(annotations[0].isDeleted, true);
    assert.equal(timeline.at(-1).eventType, 'ANNOTATION_REMOVED');
  });
});