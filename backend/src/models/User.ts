import mongoose, { Schema, type Document, type Model } from 'mongoose';

export type UserRole = 'student' | 'staff' | 'developer';
export type AuthProvider = 'local' | 'lms_future';
export type UserAccountStatus = 'active' | 'archived';

export interface IUser extends Document {
  bridgeonId: string;
  passwordHash: string;
  role: UserRole;
  authProvider: AuthProvider;
  externalLmsUserId: string | null;
  status: UserAccountStatus;
  failedLoginAttempts: number;
  loginCooldownUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    bridgeonId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['student', 'staff', 'developer'],
      default: 'student',
      required: true,
    },
    authProvider: {
      type: String,
      enum: ['local', 'lms_future'],
      default: 'local',
      required: true,
    },
    externalLmsUserId: {
      type: String,
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'archived'],
      default: 'active',
      required: true,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    loginCooldownUntil: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'users',
  }
);

export const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>('User', userSchema);
