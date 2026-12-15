import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type PreliminaryResult = 'PASS' | 'FAIL';
export type TopicEvaluationStatus = 'Direct' | 'Indirect' | 'Insufficient Evidence';

export interface ITopicRatingEntry {
  topicId: Types.ObjectId;
  topicTitle: string;
  rating: 1 | 2 | 3 | 4 | 5 | null;
  status: TopicEvaluationStatus;
  supportingEvidence: string[];
}

export interface IReport extends Document {
  assessmentId: Types.ObjectId;
  studentId: Types.ObjectId;
  sprintId: Types.ObjectId;
  bridgeonIdSnapshot: string;
  studentNameSnapshot: string;
  gradeSnapshot: string;
  sprintTitleSnapshot: string;
  cycleNumber: number;
  attemptNumber: 1 | 2;
  preliminaryResult: PreliminaryResult;
  preliminaryDisclosure: string;
  theoryResults: {
    summary: string;
    totalQuestions: number;
    strengths: string[];
    gaps: string[];
  };
  practicalResults: {
    summary: string;
    tasksEvaluated: number;
    zipSubmitted: boolean;
    implementationFeedback: string[];
  };
  topicRatings: ITopicRatingEntry[];
  weightingAndThreshold: {
    theoryWeightPercent: number;
    practicalWeightPercent: number;
    passThresholdExplanation: string;
  };
  overallSummary: string;
  evaluationReasoning: string;
  strengths: string[];
  weaknesses: string[];
  revisionRecommendations: string[];
  assumptionsAndLimitations: string[];
  pdfR2Key: string | null;
  pdfGeneratedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const topicRatingSchema = new Schema<ITopicRatingEntry>(
  {
    topicId: { type: Schema.Types.ObjectId, ref: 'Topic', required: true },
    topicTitle: { type: String, required: true },
    rating: { type: Number, enum: [1, 2, 3, 4, 5], default: null },
    status: {
      type: String,
      enum: ['Direct', 'Indirect', 'Insufficient Evidence'],
      required: true,
    },
    supportingEvidence: { type: [String], default: [] },
  },
  { _id: false }
);

const reportSchema = new Schema<IReport>(
  {
    assessmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Assessment',
      required: true,
      unique: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      index: true,
    },
    sprintId: {
      type: Schema.Types.ObjectId,
      ref: 'Sprint',
      required: true,
    },
    bridgeonIdSnapshot: { type: String, required: true },
    studentNameSnapshot: { type: String, required: true },
    gradeSnapshot: { type: String, required: true },
    sprintTitleSnapshot: { type: String, required: true },
    cycleNumber: { type: Number, required: true, min: 1 },
    attemptNumber: { type: Number, enum: [1, 2], required: true },
    preliminaryResult: {
      type: String,
      enum: ['PASS', 'FAIL'],
      required: true,
    },
    preliminaryDisclosure: {
      type: String,
      default:
        'This MockMate assessment result is preliminary and AI-assisted. Your actual Bridgeon Skillversity mentor retains full authority over the official sprint review decision.',
      required: true,
    },
    theoryResults: {
      type: new Schema(
        {
          summary: { type: String, required: true },
          totalQuestions: { type: Number, required: true, min: 0 },
          strengths: { type: [String], default: [] },
          gaps: { type: [String], default: [] },
        },
        { _id: false }
      ),
      required: true,
    },
    practicalResults: {
      type: new Schema(
        {
          summary: { type: String, required: true },
          tasksEvaluated: { type: Number, required: true, min: 0 },
          zipSubmitted: { type: Boolean, required: true },
          implementationFeedback: { type: [String], default: [] },
        },
        { _id: false }
      ),
      required: true,
    },
    topicRatings: {
      type: [topicRatingSchema],
      default: [],
    },
    weightingAndThreshold: {
      type: new Schema(
        {
          theoryWeightPercent: { type: Number, required: true, min: 0, max: 100 },
          practicalWeightPercent: { type: Number, required: true, min: 0, max: 100 },
          passThresholdExplanation: { type: String, required: true },
        },
        { _id: false }
      ),
      required: true,
    },
    overallSummary: { type: String, required: true },
    evaluationReasoning: { type: String, required: true },
    strengths: { type: [String], default: [] },
    weaknesses: { type: [String], default: [] },
    revisionRecommendations: { type: [String], default: [] },
    assumptionsAndLimitations: { type: [String], default: [] },
    pdfR2Key: { type: String, default: null },
    pdfGeneratedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'reports',
  }
);

reportSchema.index({ studentId: 1, createdAt: -1 });

export const Report: Model<IReport> =
  mongoose.models.Report || mongoose.model<IReport>('Report', reportSchema);
