import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface ISprint extends Document {
  code: string;
  order: number;
  title: string;
  description: string;
  targetDurationMinutes: number;
  supportedLanguages: string[];
  isActive: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const sprintSchema = new Schema<ISprint>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    order: {
      type: Number,
      required: true,
      unique: true,
      min: 1,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    targetDurationMinutes: {
      type: Number,
      default: 70,
      min: 15,
      required: true,
    },
    supportedLanguages: {
      type: [String],
      default: ['javascript', 'typescript'],
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'sprints',
  }
);

export const Sprint: Model<ISprint> =
  mongoose.models.Sprint || mongoose.model<ISprint>('Sprint', sprintSchema);
