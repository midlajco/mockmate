import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type AnswerInputMode = 'voice' | 'text_fallback_after_stt_failure';

export interface IAnswer extends Document {
  assessmentId: Types.ObjectId;
  studentId: Types.ObjectId;
  stage: 'theory' | 'practical';
  sequenceNumber: number;
  topicIds: Types.ObjectId[];
  isFollowUp: boolean;
  parentAnswerId: Types.ObjectId | null;
  questionText: string;
  inputMode: AnswerInputMode;
  voiceRetryCount: 0 | 1;
  sttFailureReason: string | null;
  transcriptText: string;
  aiMicroEvaluation: {
    understandingSignal: 'strong' | 'good' | 'basic' | 'limited' | 'none' | 'unclear';
    followUpNeeded: boolean;
    reasoningNotes: string;
  } | null;
  savedAt: Date;
}

const answerSchema = new Schema<IAnswer>(
  {
    assessmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Assessment',
      required: true,
      index: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      index: true,
    },
    stage: {
      type: String,
      enum: ['theory', 'practical'],
      required: true,
    },
    sequenceNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    topicIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Topic' }],
      default: [],
    },
    isFollowUp: {
      type: Boolean,
      default: false,
      required: true,
    },
    parentAnswerId: {
      type: Schema.Types.ObjectId,
      ref: 'Answer',
      default: null,
    },
    questionText: {
      type: String,
      required: true,
    },
    inputMode: {
      type: String,
      enum: ['voice', 'text_fallback_after_stt_failure'],
      required: true,
    },
    voiceRetryCount: {
      type: Number,
      enum: [0, 1],
      default: 0,
      required: true,
    },
    sttFailureReason: {
      type: String,
      default: null,
    },
    transcriptText: {
      type: String,
      required: true,
    },
    aiMicroEvaluation: {
      type: new Schema(
        {
          understandingSignal: {
            type: String,
            enum: ['strong', 'good', 'basic', 'limited', 'none', 'unclear'],
            required: true,
          },
          followUpNeeded: { type: Boolean, required: true },
          reasoningNotes: { type: String, required: true },
        },
        { _id: false }
      ),
      default: null,
    },
    savedAt: {
      type: Date,
      default: () => new Date(),
      required: true,
    },
  },
  {
    timestamps: false,
    collection: 'answers',
  }
);

answerSchema.index({ assessmentId: 1, sequenceNumber: 1 }, { unique: true });

export const Answer: Model<IAnswer> =
  mongoose.models.Answer || mongoose.model<IAnswer>('Answer', answerSchema);
