import crypto from 'node:crypto';
import { env } from '../config/env.js';

const PARTICIPANT_COLORS = [
  '#38BDF8',
  '#34D399',
  '#FBBF24',
  '#F472B6',
  '#A78BFA',
  '#FB7185',
  '#2DD4BF',
  '#FB923C',
];

export function generateSecureToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function buildInviteUrl(rawToken) {
  const baseOrigin = env.CLIENT_ORIGIN.replace(/\/+$/, '');
  return `${baseOrigin}/join/${rawToken}`;
}

export function pickParticipantColor(index) {
  return PARTICIPANT_COLORS[Math.abs(index) % PARTICIPANT_COLORS.length];
}
