import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { ACTIVE_ENTRY_STATUSES, ENTRY_STATUSES, type EntryStatus } from '../domain/types.js';

const queueEntrySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sessionId: { type: Schema.Types.ObjectId, ref: 'GameSession', required: true },
    // Server-generated, strictly increasing per session (atomic counter). Never from the client.
    queueNumber: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ENTRY_STATUSES, default: 'WAITING', required: true },
    // Denormalized flag so a partial unique index can guarantee one active entry per user.
    active: { type: Boolean, default: true, required: true },
    partnerId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    teamId: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    // My open "be my partner" request (one at a time, expires) and who already said no to me.
    switchRequestTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    switchRequestAt: { type: Date, default: null },
    switchDeclinedBy: { type: [Schema.Types.ObjectId], default: [] },
    // While I have no partner: players who must not be asked to join me (said no, or just left me).
    // A switch between others took my partner: I must get someone before my turn is passed over.
    leftBySwitch: { type: Boolean, default: false },
    offerNotFor: { type: [Schema.Types.ObjectId], default: [] },
    joinedAt: { type: Date, default: () => new Date(), required: true },
    calledAt: { type: Date, default: null },
    checkedInAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    exitReason: { type: String, default: null, maxlength: 200 },
  },
  { timestamps: true, optimisticConcurrency: true },
);

export function isActiveEntryStatus(status: EntryStatus): boolean {
  return ACTIVE_ENTRY_STATUSES.includes(status);
}

// Keep `active` in sync whenever a document is saved.
queueEntrySchema.pre('validate', function syncActive() {
  this.active = isActiveEntryStatus(this.status as EntryStatus);
});

// A user can be in at most one active queue entry at any time (anti-duplicate QR scan).
queueEntrySchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { active: true }, name: 'uniq_active_entry_per_user' },
);
queueEntrySchema.index({ sessionId: 1, queueNumber: 1 }, { unique: true });
queueEntrySchema.index({ sessionId: 1, active: 1, status: 1, queueNumber: 1 });
queueEntrySchema.index({ userId: 1, createdAt: -1 });

export type QueueEntry = InferSchemaType<typeof queueEntrySchema>;
export type QueueEntryDocument = HydratedDocument<QueueEntry>;
export const QueueEntryModel = model('QueueEntry', queueEntrySchema);
