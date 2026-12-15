import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type ZipLifecycleStatus =
  | 'uploaded_pending_analysis'
  | 'analyzed_pending_report'
  | 'deleted_after_report'
  | 'retained_for_recovery'
  | 'rejected';

export interface ISubmission extends Document {
  assessmentId: Types.ObjectId;
  practicalTaskId: Types.ObjectId;
  studentId: Types.ObjectId;
  originalFilename: string;
  sizeBytes: number;
  sha256: string;
  r2ObjectKey: string;
  zipLifecycleStatus: ZipLifecycleStatus;
  deletedFromR2At: Date | null;
  projectTreeSummary: string[];
  analyzedFiles: { path: string; sizeBytes: number; truncated: boolean }[];
  skippedFiles: { path: string; reason: string }[];
  staticAnalysisFindings: {
    confirmed: string[];
    inferredOrUncertain: string[];
    requirementCoverage: string[];
    codeQualityNotes: string[];
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

const submissionSchema = new Schema<ISubmission>(
  {
    assessmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Assessment',
      required: true,
      index: true,
    },
    practicalTaskId: {
      type: Schema.Types.ObjectId,
      ref: 'PracticalTask',
      required: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      index: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    sha256: {
      type: String,
      required: true,
    },
    r2ObjectKey: {
      type: String,
      required: true,
    },
    zipLifecycleStatus: {
      type: String,
      enum: [
        'uploaded_pending_analysis',
        'analyzed_pending_report',
        'deleted_after_report',
        'retained_for_recovery',
        'rejected',
      ],
      default: 'uploaded_pending_analysis',
      required: true,
    },
    deletedFromR2At: {
      type: Date,
      default: null,
    },
    projectTreeSummary: {
      type: [String],
      default: [],
    },
    analyzedFiles: {
      type: [
        new Schema(
          {
            path: { type: String, required: true },
            sizeBytes: { type: Number, required: true },
            truncated: { type: Boolean, default: false },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    skippedFiles: {
      type: [
        new Schema(
          {
            path: { type: String, required: true },
            reason: { type: String, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    staticAnalysisFindings: {
      type: new Schema(
        {
          confirmed: { type: [String], default: [] },
          inferredOrUncertain: { type: [String], default: [] },
          requirementCoverage: { type: [String], default: [] },
          codeQualityNotes: { type: [String], default: [] },
        },
        { _id: false }
      ),
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'submissions',
  }
);

export const Submission: Model<ISubmission> =
  mongoose.models.Submission || mongoose.model<ISubmission>('Submission', submissionSchema);
