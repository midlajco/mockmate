import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IRevisionResource {
  title: string;
  summary: string;
  focusPoints: string[];
}

export interface ITopic extends Document {
  sprintId: Types.ObjectId;
  order: number;
  code: string;
  title: string;
  learningObjectives: string[];
  keyConcepts: string[];
  practicalExpectations: string[];
  revisionResources: IRevisionResource[];
  createdAt: Date;
  updatedAt: Date;
}

const revisionResourceSchema = new Schema<IRevisionResource>(
  {
    title: { type: String, required: true, trim: true },
    summary: { type: String, required: true, trim: true },
    focusPoints: { type: [String], default: [] },
  },
  { _id: false }
);

const topicSchema = new Schema<ITopic>(
  {
    sprintId: {
      type: Schema.Types.ObjectId,
      ref: 'Sprint',
      required: true,
      index: true,
    },
    order: {
      type: Number,
      required: true,
      min: 1,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    learningObjectives: {
      type: [String],
      default: [],
    },
    keyConcepts: {
      type: [String],
      default: [],
    },
    practicalExpectations: {
      type: [String],
      default: [],
    },
    revisionResources: {
      type: [revisionResourceSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: 'topics',
  }
);

topicSchema.index({ sprintId: 1, code: 1 }, { unique: true });
topicSchema.index({ sprintId: 1, order: 1 }, { unique: true });

export const Topic: Model<ITopic> =
  mongoose.models.Topic || mongoose.model<ITopic>('Topic', topicSchema);
