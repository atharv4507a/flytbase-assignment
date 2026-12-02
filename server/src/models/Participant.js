import mongoose from 'mongoose';
import { CONNECTION_STATES, PARTICIPANT_ROLES } from '@flytbase/shared';
import { createSafeSchemaOptions, latitudeField, longitudeField } from './common.js';

const { Schema } = mongoose;

const participantLocationSchema = new Schema(
  {
    lat: latitudeField(true),
    lng: longitudeField(true),
    accuracy: {
      type: Number,
      min: 0,
      default: null,
    },
    sourceTimestamp: {
      type: Date,
      default: null,
    },
    source: {
      type: String,
      enum: ['GPS', 'SIMULATED'],
      default: 'SIMULATED',
      required: true,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  { _id: false },
);

const participantSchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for a participant.'],
    },
    inviteLinkId: {
      type: Schema.Types.ObjectId,
      ref: 'InviteLink',
      default: null,
    },
    displayName: {
      type: String,
      required: [true, 'Display name is required.'],
      trim: true,
      minlength: [1, 'Display name cannot be empty.'],
      maxlength: [60, 'Display name cannot exceed 60 characters.'],
    },
    role: {
      type: String,
      enum: PARTICIPANT_ROLES,
      required: true,
    },
    responderTag: {
      type: String,
      trim: true,
      maxlength: [40, 'Responder tag cannot exceed 40 characters.'],
      default: '',
    },
    color: {
      type: String,
      required: true,
      trim: true,
      match: [/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex code.'],
      default: '#38BDF8',
    },
    sessionTokenHash: {
      type: String,
      required: [true, 'sessionTokenHash is required.'],
      unique: true,
      trim: true,
      select: false,
    },
    lastLocation: {
      type: participantLocationSchema,
      default: null,
    },
    isLocationSharing: {
      type: Boolean,
      default: false,
      required: true,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    lastRttMs: {
      type: Number,
      min: 0,
      default: null,
    },
    connectionState: {
      type: String,
      enum: CONNECTION_STATES,
      default: 'LIVE',
      required: true,
    },
    locationState: {
      type: String,
      enum: CONNECTION_STATES,
      default: 'UNAVAILABLE',
      required: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  createSafeSchemaOptions({ collection: 'participants' }, ['sessionTokenHash']),
);

participantSchema.index({ incidentId: 1, joinedAt: 1 });
participantSchema.index({ incidentId: 1, connectionState: 1 });

export const Participant =
  mongoose.models.Participant || mongoose.model('Participant', participantSchema);
