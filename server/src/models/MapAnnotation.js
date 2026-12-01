import mongoose from 'mongoose';
import { ANNOTATION_KINDS, SEVERITY_LEVELS } from '@flytbase/shared';
import {
  createSafeSchemaOptions,
  isValidLatitude,
  isValidLongitude,
  latitudeField,
  longitudeField,
} from './common.js';

const { Schema } = mongoose;

const geometrySchema = new Schema(
  {
    lat: latitudeField(false),
    lng: longitudeField(false),
    radiusM: {
      type: Number,
      min: [1, 'Danger circle radius must be at least 1 meter.'],
      max: [100000, 'Danger circle radius cannot exceed 100000 meters.'],
    },
    points: {
      type: [[Number]],
      default: undefined,
    },
  },
  { _id: false },
);

function isValidGeometryForKind(kind, geometry) {
  if (!geometry || typeof geometry !== 'object') {
    return false;
  }

  if (kind === 'PIN') {
    return isValidLatitude(geometry.lat) && isValidLongitude(geometry.lng);
  }

  if (kind === 'DANGER_CIRCLE') {
    return (
      isValidLatitude(geometry.lat) &&
      isValidLongitude(geometry.lng) &&
      typeof geometry.radiusM === 'number' &&
      Number.isFinite(geometry.radiusM) &&
      geometry.radiusM >= 1
    );
  }

  if (kind === 'DANGER_POLYGON') {
    return (
      Array.isArray(geometry.points) &&
      geometry.points.length >= 3 &&
      geometry.points.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          isValidLatitude(pair[0]) &&
          isValidLongitude(pair[1]),
      )
    );
  }

  return false;
}

const mapAnnotationSchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for a map annotation.'],
    },
    createdById: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      required: [true, 'createdById is required for a map annotation.'],
    },
    updatedById: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      default: null,
    },
    kind: {
      type: String,
      enum: ANNOTATION_KINDS,
      required: [true, 'Annotation kind is required.'],
    },
    title: {
      type: String,
      required: [true, 'Annotation title is required.'],
      trim: true,
      minlength: [1, 'Annotation title cannot be empty.'],
      maxlength: [120, 'Annotation title cannot exceed 120 characters.'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Annotation description cannot exceed 1000 characters.'],
      default: '',
    },
    severity: {
      type: String,
      enum: SEVERITY_LEVELS,
      default: 'INFO',
      required: true,
    },
    geometry: {
      type: geometrySchema,
      required: [true, 'Annotation geometry is required.'],
    },
    isDeleted: {
      type: Boolean,
      default: false,
      required: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  createSafeSchemaOptions({ collection: 'map_annotations' }),
);

mapAnnotationSchema.path('geometry').validate(function validateGeometry(value) {
  return isValidGeometryForKind(this.kind, value);
}, 'Annotation geometry does not match the specified annotation kind.');

mapAnnotationSchema.index({ incidentId: 1, isDeleted: 1, createdAt: 1 });
mapAnnotationSchema.index({ incidentId: 1, kind: 1 });

export const MapAnnotation =
  mongoose.models.MapAnnotation || mongoose.model('MapAnnotation', mapAnnotationSchema);
