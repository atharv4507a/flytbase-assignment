import mongoose from 'mongoose';
import { createSafeSchemaOptions } from './common.js';

const { Schema } = mongoose;

export const TIMELINE_EVENT_TYPES = [
  'INCIDENT_CREATED',
  'PARTICIPANT_JOINED',
  'PARTICIPANT_STATE_CHANGED',
  'PARTICIPANT_LOCATION_SHARING_STARTED',
  'PARTICIPANT_LOCATION_SHARING_STOPPED',
  'CHAT_MESSAGE_SENT',
  'DRONE_STATE_CHANGED',
  'DRONE_ASSOCIATED',
  'DRONE_DISASSOCIATED',
  'ANNOTATION_ADDED',
  'DANGER_ZONE_ADDED',
  'ANNOTATION_UPDATED',
  'ANNOTATION_REMOVED',
  'MEDIA_SHARED',
  'INCIDENT_CLOSED',
];

const timelineEventSchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for timeline events.'],
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      default: null,
    },
    actorName: {
      type: String,
      required: [true, 'actorName is required for timeline events.'],
      trim: true,
      maxlength: [80, 'actorName cannot exceed 80 characters.'],
    },
    eventType: {
      type: String,
      enum: TIMELINE_EVENT_TYPES,
      required: [true, 'eventType is required.'],
    },
    summary: {
      type: String,
      required: [true, 'Timeline summary is required.'],
      trim: true,
      maxlength: [500, 'Timeline summary cannot exceed 500 characters.'],
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    createdAt: {
      type: Date,
      default: Date.now,
      required: true,
      immutable: true,
    },
  },
  createSafeSchemaOptions({
    collection: 'timeline_events',
    timestamps: false,
  }),
);

timelineEventSchema.index({ incidentId: 1, createdAt: 1 });
timelineEventSchema.index({ incidentId: 1, eventType: 1, createdAt: 1 });

export const TimelineEvent =
  mongoose.models.TimelineEvent || mongoose.model('TimelineEvent', timelineEventSchema);
