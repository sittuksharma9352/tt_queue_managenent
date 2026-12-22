import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { ACCOUNT_STATUSES, ROLES } from '../domain/types.js';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    // Optional (no longer asked at registration). Kept for older accounts and admin search.
    employeeId: {
      type: String,
      required: false,
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 30,
      match: /^[A-Z0-9_-]+$/,
    },
    // Email and phone are both optional, but every account has at least one of them (checked at registration).
    email: {
      type: String,
      required: false,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    // Digits only, e.g. 9876543210 (Indian numbers lose their +91 / 0 prefix).
    phone: { type: String, required: false, trim: true, match: /^\d{10,15}$/ },
    // Never returned by default queries; bcrypt hash only.
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'PLAYER', required: true },
    accountStatus: { type: String, enum: ACCOUNT_STATUSES, default: 'ACTIVE', required: true },
    totalWins: { type: Number, default: 0, min: 0 },
    totalMatches: { type: Number, default: 0, min: 0 },
    currentStreak: { type: Number, default: 0, min: 0 },
    bestStreak: { type: Number, default: 0, min: 0 },
    // Incremented on logout / password change to invalidate refresh tokens.
    tokenVersion: { type: Number, default: 0, select: false },
    // One-time password reset link made by an admin: only the SHA-256 of the token is stored.
    resetTokenHash: { type: String, default: null, select: false },
    resetTokenExpiresAt: { type: Date, default: null, select: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.password;
        delete ret.tokenVersion;
        delete ret.resetTokenHash;
        delete ret.resetTokenExpiresAt;
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Unique only when set, so any number of accounts can have no employee ID.
userSchema.index(
  { employeeId: 1 },
  { unique: true, name: 'employeeId_unique_if_set', partialFilterExpression: { employeeId: { $type: 'string' } } },
);
userSchema.index({ email: 1 }, { unique: true, name: 'email_unique_if_set', partialFilterExpression: { email: { $type: 'string' } } });
userSchema.index({ phone: 1 }, { unique: true, name: 'phone_unique_if_set', partialFilterExpression: { phone: { $type: 'string' } } });
userSchema.index({ role: 1, accountStatus: 1 });

export type User = InferSchemaType<typeof userSchema>;
export type UserDocument = HydratedDocument<User>;
export const UserModel = model('User', userSchema);
