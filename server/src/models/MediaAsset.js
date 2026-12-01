import mongoose from 'mongoose';
import { createSafeSchemaOptions } from './common.js';

const { Schema } = mongoose;

export const MEDIA_TYPES = ['IMAGE', 'VIDEO'];

const mediaAssetSchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for media assets.'],
    },
    uploadedById: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      required: [true, 'uploadedById is required for media assets.'],
    },
    mediaType: {
      type: String,
      enum: MEDIA_TYPES,
      required: [true, 'mediaType is required.'],
    },
    originalName: {
      type: String,
      required: [true, 'originalName is required.'],
      trim: true,
      maxlength: [255, 'Original filename cannot exceed 255 characters.'],
    },
    mimeType: {
      type: String,
      required: [true, 'mimeType is required.'],
      trim: true,
      maxlength: [120, 'MIME type cannot exceed 120 characters.'],
    },
    sizeBytes: {
      type: Number,
      required: [true, 'sizeBytes is required.'],
      min: [1, 'Media file size must be greater than 0 bytes.'],
      max: [52428800, 'Media file size cannot exceed 50 MB.'],
    },
    storagePath: {
      type: String,
      required: [true, 'storagePath is required.'],
      trim: true,
    },
  },
  createSafeSchemaOptions({ collection: 'media_assets' }),
);

mediaAssetSchema.index({ incidentId: 1, createdAt: -1 });
mediaAssetSchema.index({ incidentId: 1, mediaType: 1 });

export const MediaAsset =
  mongoose.models.MediaAsset || mongoose.model('MediaAsset', mediaAssetSchema);
