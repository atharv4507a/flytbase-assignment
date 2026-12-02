import mongoose from 'mongoose';
import { CONNECTION_STATES } from '@flytbase/shared';
import { createSafeSchemaOptions, createTelemetryFields } from './common.js';

const { Schema } = mongoose;

export const DRONE_SIM_MODES = [
  'ORBIT',
  'PATROL',
  'HOVER',
  'FAULT_DELAY',
  'FAULT_STALE',
  'FAULT_DISCONNECT',
  'FAULT_UNAVAILABLE',
];

const latestTelemetrySchema = new Schema(createTelemetryFields(), { _id: false });

const droneSchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for a drone.'],
    },
    simulatorDeviceId: {
      type: String,
      trim: true,
      default: undefined,
    },
    callsign: {
      type: String,
      required: [true, 'Drone callsign is required.'],
      trim: true,
      minlength: [1, 'Callsign cannot be empty.'],
      maxlength: [32, 'Callsign cannot exceed 32 characters.'],
      default: 'DRONE-01',
    },
    simMode: {
      type: String,
      enum: DRONE_SIM_MODES,
      default: 'ORBIT',
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    telemetryState: {
      type: String,
      enum: CONNECTION_STATES,
      default: 'UNAVAILABLE',
      required: true,
    },
    videoState: {
      type: String,
      enum: CONNECTION_STATES,
      default: 'UNAVAILABLE',
      required: true,
    },
    latestTelemetry: {
      type: latestTelemetrySchema,
      default: null,
    },
    lastTelemetryAt: {
      type: Date,
      default: null,
    },
    lastVideoAt: {
      type: Date,
      default: null,
    },
  },
  createSafeSchemaOptions({ collection: 'drones' }),
);

droneSchema.index({ incidentId: 1, callsign: 1 }, { unique: true });
droneSchema.index(
  { simulatorDeviceId: 1 },
  { unique: true, partialFilterExpression: { simulatorDeviceId: { $type: 'string' } } },
);

export const Drone = mongoose.models.Drone || mongoose.model('Drone', droneSchema);
