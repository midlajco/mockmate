import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type PracticalTaskType =
  | 'implementation_explanation'
  | 'guided_practical'
  | 'coding_task'
  | 'machine_task_simulation';

export type PracticalTaskStatus = 'assigned' | 'submitted' | 'evaluated';

export interface IPracticalTask extends Document {
  assessmentId: Types.ObjectId;
  sprintId: Types.ObjectId;
  topicIds: Types.ObjectId[];
  taskType: PracticalTaskType;
  title: string;
  prompt: string;
  requirements: string[];
  requiresZipUpload: boolean;
  staticEvaluationCriteria: string[];
  status: PracticalTaskStatus;
  createdAt: Date;
  updatedAt: Date;
}

const practicalTaskSchema = new Schema<IPracticalTask>(
  {
    assessmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Assessment',
      required: true,
      index: true,
    },
    sprintId: {
      type: Schema.Types.ObjectId,
      ref: 'Sprint',
      required: true,
    },
    topicIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Topic' }],
      default: [],
    },
    taskType: {
      type: String,
      enum: [
        'implementation_explanation',
        'guided_practical',
        'coding_task',
        'machine_task_simulation',
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    prompt: {
      type: String,
      required: true,
    },
    requirements: {
      type: [String],
      default: [],
    },
    requiresZipUpload: {
      type: Boolean,
      default: false,
      required: true,
    },
    staticEvaluationCriteria: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: ['assigned', 'submitted', 'evaluated'],
      default: 'assigned',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'practicalTasks',
  }
);

export const PracticalTask: Model<IPracticalTask> =
  mongoose.models.PracticalTask ||
  mongoose.model<IPracticalTask>('PracticalTask', practicalTaskSchema);
