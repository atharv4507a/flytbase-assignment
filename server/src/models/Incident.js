import mongoose from 'mongoose';
import { INCIDENT_STATUSES, SEVERITY_LEVELS } from '@flytbase/shared';
import { createSafeSchemaOptions, latitudeField, longitudeField } from './common.js';

const { Schema } = mongoose;

const originSchema = new Schema(
  {
    lat: latitudeField(true),
    lng: longitudeField(true),
  },
  { _id: false },
);

const incidentSchema = new Schema(
  {
    title: {
      type: String,
      required: [true, 'Incident title is required.'],
      trim: true,
      minlength: [2, 'Incident title must be at least 2 characters.'],
      maxlength: [140, 'Incident title cannot exceed 140 characters.'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [2000, 'Incident description cannot exceed 2000 characters.'],
      default: '',
    },
    status: {
      type: String,
      enum: INCIDENT_STATUSES,
      default: 'ACTIVE',
      required: true,
    },
    severity: {
      type: String,
      enum: SEVERITY_LEVELS,
      default: 'HIGH',
      required: true,
    },
    origin: {
      type: originSchema,
      required: [true, 'Incident origin coordinates are required.'],
    },
    createdByParticipantId: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      default: null,
    },
    closedByParticipantId: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      default: null,
    },
    closedAt: {
      type: Date,
      default: null,
    },
  },
  createSafeSchemaOptions({ collection: 'incidents' }),
);

incidentSchema.index({ status: 1, createdAt: -1 });
incidentSchema.index({ createdAt: -1 });

export const Incident = mongoose.models.Incident || mongoose.model('Incident', incidentSchema);
