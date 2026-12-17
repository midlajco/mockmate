import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type SprintCompletionStatus =
  | 'in_progress'
  | 'passed_mockmate_pending_mentor'
  | 'completed';

export type MentorReviewStatus = 'not_started' | 'pending' | 'passed' | 'failed';

export interface IStudent extends Document {
  userId: Types.ObjectId;
  name: string;
  bridgeonId: string;
  grade: string;
  currentSprintId: Types.ObjectId;
  sprintCompletionStatus: SprintCompletionStatus;
  currentCycleNumber: number;
  attemptsUsedInCycle: number;
  maxAttemptsPerCycle?: number;
  skipReviewCooldown?: boolean;
  attemptUnlockAt: Date | null;
  mentorReviewStatus: MentorReviewStatus;
  mentorReviewUpdatedAt: Date | null;
  leftBridgeonAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const studentSchema = new Schema<IStudent>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    bridgeonId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    grade: {
      type: String,
      required: true,
      trim: true,
    },
    currentSprintId: {
      type: Schema.Types.ObjectId,
      ref: 'Sprint',
      required: true,
    },
    sprintCompletionStatus: {
      type: String,
      enum: ['in_progress', 'passed_mockmate_pending_mentor', 'completed'],
      default: 'in_progress',
      required: true,
    },
    currentCycleNumber: {
      type: Number,
      default: 1,
      min: 1,
      required: true,
    },
    attemptsUsedInCycle: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    maxAttemptsPerCycle: {
      type: Number,
      default: 5,
      min: 1,
    },
    skipReviewCooldown: {
      type: Boolean,
      default: true,
    },
    attemptUnlockAt: {
      type: Date,
      default: null,
    },
    mentorReviewStatus: {
      type: String,
      enum: ['not_started', 'pending', 'passed', 'failed'],
      default: 'not_started',
      required: true,
    },
    mentorReviewUpdatedAt: {
      type: Date,
      default: null,
    },
    leftBridgeonAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'students',
  }
);

export const Student: Model<IStudent> =
  mongoose.models.Student || mongoose.model<IStudent>('Student', studentSchema);
