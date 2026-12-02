import mongoose from 'mongoose';
import { createSafeSchemaOptions } from './common.js';

const { Schema } = mongoose;

const inviteLinkSchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for an invite link.'],
    },
    createdByParticipantId: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      default: null,
    },
    tokenHash: {
      type: String,
      required: [true, 'tokenHash is required.'],
      unique: true,
      trim: true,
      select: false,
    },
    label: {
      type: String,
      trim: true,
      maxlength: [100, 'Invite label cannot exceed 100 characters.'],
      default: 'Responder Invite',
    },
    isRevoked: {
      type: Boolean,
      default: false,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    useCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isConsumed: {
      type: Boolean,
      default: false,
      required: true,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    consumedByParticipantId: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      default: null,
    },
  },
  createSafeSchemaOptions({ collection: 'invite_links' }, ['tokenHash']),
);

inviteLinkSchema.index({ incidentId: 1, isRevoked: 1, createdAt: -1 });

export const InviteLink =
  mongoose.models.InviteLink || mongoose.model('InviteLink', inviteLinkSchema);
