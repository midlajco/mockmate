import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type AssessmentStage =
  | 'instructions'
  | 'theory'
  | 'practical'
  | 'evaluating'
  | 'completed'
  | 'aborted_technical';

export type AssessmentStatus =
  | 'in_progress'
  | 'completed'
  | 'failed_outage_paused';

export type TopicAssessmentMode = 'unassessed' | 'direct' | 'indirect';

export interface ITopicProgressSnapshot {
  topicId: Types.ObjectId;
  topicCode: string;
  topicTitle: string;
  coverageMode: TopicAssessmentMode;
  interimNotes: string;
  questionsAsked: number;
}

export interface IPendingQuestion {
  stage: 'theory' | 'practical';
  questionText: string;
  topicIds: Types.ObjectId[];
  isFollowUp: boolean;
  parentAnswerId: Types.ObjectId | null;
  generatedAt: Date;
}

export interface IAssessment extends Document {
  studentId: Types.ObjectId;
  sprintId: Types.ObjectId;
  cycleNumber: number;
  attemptNumber: 1 | 2;
  stage: AssessmentStage;
  status: AssessmentStatus;
  startedAt: Date;
  lastSavedAt: Date;
  completedAt: Date | null;
  currentDifficulty: 'foundational' | 'intermediate' | 'advanced';
  topicProgress: ITopicProgressSnapshot[];
  currentPendingQuestion: IPendingQuestion | null;
  evaluationState: Record<string, unknown>;
  geminiOutagePauseInfo: {
    pausedAt: Date;
    step: string;
    message: string;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

const topicProgressSchema = new Schema<ITopicProgressSnapshot>(
  {
    topicId: { type: Schema.Types.ObjectId, ref: 'Topic', required: true },
    topicCode: { type: String, required: true },
    topicTitle: { type: String, required: true },
    coverageMode: {
      type: String,
      enum: ['unassessed', 'direct', 'indirect'],
      default: 'unassessed',
      required: true,
    },
    interimNotes: { type: String, default: '' },
    questionsAsked: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const pendingQuestionSchema = new Schema<IPendingQuestion>(
  {
    stage: { type: String, enum: ['theory', 'practical'], required: true },
    questionText: { type: String, required: true },
    topicIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Topic' }], default: [] },
    isFollowUp: { type: Boolean, default: false },
    parentAnswerId: { type: Schema.Types.ObjectId, ref: 'Answer', default: null },
    generatedAt: { type: Date, default: () => new Date() },
  },
  { _id: false }
);

const assessmentSchema = new Schema<IAssessment>(
  {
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
    cycleNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    attemptNumber: {
      type: Number,
      enum: [1, 2],
      required: true,
    },
    stage: {
      type: String,
      enum: [
        'instructions',
        'theory',
        'practical',
        'evaluating',
        'completed',
        'aborted_technical',
      ],
      default: 'instructions',
      required: true,
    },
    status: {
      type: String,
      enum: ['in_progress', 'completed', 'failed_outage_paused'],
      default: 'in_progress',
      required: true,
    },
    startedAt: {
      type: Date,
      default: () => new Date(),
      required: true,
    },
    lastSavedAt: {
      type: Date,
      default: () => new Date(),
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    currentDifficulty: {
      type: String,
      enum: ['foundational', 'intermediate', 'advanced'],
      default: 'foundational',
      required: true,
    },
    topicProgress: {
      type: [topicProgressSchema],
      default: [],
    },
    currentPendingQuestion: {
      type: pendingQuestionSchema,
      default: null,
    },
    evaluationState: {
      type: Schema.Types.Mixed,
      default: {},
    },
    geminiOutagePauseInfo: {
      type: new Schema(
        {
          pausedAt: { type: Date, required: true },
          step: { type: String, required: true },
          message: { type: String, required: true },
        },
        { _id: false }
      ),
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'assessments',
  }
);

assessmentSchema.index({ studentId: 1, cycleNumber: 1, attemptNumber: 1 });
assessmentSchema.index({ studentId: 1, status: 1 });

export const Assessment: Model<IAssessment> =
  mongoose.models.Assessment || mongoose.model<IAssessment>('Assessment', assessmentSchema);
