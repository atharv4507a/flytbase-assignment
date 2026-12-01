import mongoose from 'mongoose';
import { createSafeSchemaOptions, createTelemetryFields } from './common.js';

const { Schema } = mongoose;

const droneTelemetrySchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for telemetry records.'],
    },
    droneId: {
      type: Schema.Types.ObjectId,
      ref: 'Drone',
      required: [true, 'droneId is required for telemetry records.'],
    },
    ...createTelemetryFields(),
  },
  createSafeSchemaOptions({
    collection: 'drone_telemetries',
    timestamps: false,
  }),
);

droneTelemetrySchema.index({ incidentId: 1, droneId: 1, recordedAt: -1 });
droneTelemetrySchema.index({ incidentId: 1, recordedAt: -1 });

export const DroneTelemetry =
  mongoose.models.DroneTelemetry || mongoose.model('DroneTelemetry', droneTelemetrySchema);
