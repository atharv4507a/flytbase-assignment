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

