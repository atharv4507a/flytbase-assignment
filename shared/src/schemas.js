import { z } from 'zod';
import { SEVERITY_LEVELS } from './constants.js';

export const databaseHealthSchema = z.object({
  connected: z.boolean(),
  state: z.enum(['disconnected', 'connected', 'connecting', 'disconnecting', 'uninitialized']),
  readyState: z.number().int().min(0).max(99),
});

export const healthResponseSchema = z.object({
  ok: z.boolean(),
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  database: databaseHealthSchema,
});

export const coordinatesSchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
});

export const participantLocationUpdateSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().min(0).max(100000),
  timestamp: z.number().finite().positive().refine(
    (timestamp) => timestamp <= Date.now() + 60000,
    'Location timestamp cannot be in the future.',
  ),
}).strict();

const participantIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid participant identifier.');
const mediaIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid media identifier.');
const annotationPointSchema = z.tuple([
  z.number().finite().min(-90).max(90),
  z.number().finite().min(-180).max(180),
]);
const annotationFields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional().default(''),
  severity: z.enum(SEVERITY_LEVELS).optional().default('INFO'),
};

export const chatMessageSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  recipientParticipantId: participantIdSchema.optional(),
  mediaId: mediaIdSchema.optional(),
}).strict();

export const mapAnnotationSchema = z.discriminatedUnion('kind', [
  z.object({
    ...annotationFields,
    kind: z.literal('PIN'),
    geometry: z.object({
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
    }).strict(),
  }).strict(),
  z.object({
    ...annotationFields,
    kind: z.literal('DANGER_CIRCLE'),
    geometry: z.object({
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
      radiusM: z.number().finite().min(1).max(100000),
    }).strict(),
  }).strict(),
  z.object({
    ...annotationFields,
    kind: z.literal('DANGER_POLYGON'),
    geometry: z.object({
      points: z.array(annotationPointSchema).min(3).max(200),
    }).strict(),
  }).strict(),
]);

export const createIncidentSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(140),
  description: z.string().trim().max(2000).optional().default(''),
  severity: z.enum(SEVERITY_LEVELS).optional().default('HIGH'),
  origin: coordinatesSchema,
  organizerName: z.string().trim().min(1, 'Organizer name is required').max(60),
  organizerTag: z.string().trim().max(40).optional().default('Commander'),
});

export const createInviteSchema = z.object({
  label: z.string().trim().min(1).max(100).optional().default('Responder Invite'),
  expiresInMinutes: z
    .union([z.coerce.number().int().min(1).max(43200), z.null()])
    .optional()
    .default(null),
});

export const joinIncidentSchema = z.object({
  displayName: z.string().trim().min(1, 'Display name is required').max(60),
  responderTag: z.string().trim().max(40).optional().default('Responder'),
});

