import mongoose from 'mongoose';
import { createSafeSchemaOptions } from './common.js';

const { Schema } = mongoose;

const chatMessageSchema = new Schema(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'incidentId is required for chat messages.'],
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      required: [true, 'senderId is required for chat messages.'],
    },
    senderName: {
      type: String,
      required: [true, 'senderName is required for chat messages.'],
      trim: true,
      maxlength: [80, 'senderName cannot exceed 80 characters.'],
    },
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: 'Participant',
      default: null,
    },
    recipientName: {
      type: String,
      trim: true,
      maxlength: [80, 'recipientName cannot exceed 80 characters.'],
      default: null,
    },
    text: {
      type: String,
      trim: true,
      maxlength: [2000, 'Chat message cannot exceed 2000 characters.'],
      default: '',
    },
    mediaId: {
      type: Schema.Types.ObjectId,
      ref: 'MediaAsset',
      default: null,
    },
  },
  createSafeSchemaOptions({ collection: 'chat_messages' }),
);

chatMessageSchema.pre('validate', function ensureTextOrMedia(next) {
  const hasText = typeof this.text === 'string' && this.text.trim().length > 0;
  const hasMedia = Boolean(this.mediaId);
  if (!hasText && !hasMedia) {
    this.invalidate('text', 'Chat message must contain non-empty text or an attached media asset.');
  }
  next();
});

chatMessageSchema.index({ incidentId: 1, createdAt: 1 });
chatMessageSchema.index({ incidentId: 1, recipientId: 1, createdAt: 1 });

export const ChatMessage =
  mongoose.models.ChatMessage || mongoose.model('ChatMessage', chatMessageSchema);
