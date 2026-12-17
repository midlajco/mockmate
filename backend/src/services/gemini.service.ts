import { GoogleGenAI, Modality, ThinkingLevel, Type, type Schema } from '@google/genai';
import { z } from 'zod';
import { getEnv } from '../config/env.js';
import type {
  IAnswer,
  IPracticalTask,
  ISprint,
  ISubmission,
  ITopic,
  ITopicProgressSnapshot,
} from '../models/index.js';
import type { ExtractedSourceFile } from './zip-inspector.service.js';

export class GeminiOutageError extends Error {
  readonly causeError?: unknown;

  constructor(message: string, causeError?: unknown) {
    super(message);
    this.name = 'GeminiOutageError';
    this.causeError = causeError;
  }
}

let cachedClientKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;
const modelCooldownUntil = new Map<string, number>();
const MODEL_COOLDOWN_MS = 2 * 60 * 1000;

function getClient(): GoogleGenAI {
  const env = getEnv();
  if (!env.GEMINI_API_KEY) {
    throw new GeminiOutageError('GEMINI_API_KEY is not configured.');
  }
  if (!cachedClient || cachedClientKey !== env.GEMINI_API_KEY) {
    cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    cachedClientKey = env.GEMINI_API_KEY;
  }
  return cachedClient;
}

function getCandidateModels(primaryModel: string): string[] {
  const env = getEnv();
  const fallbacks = env.GEMINI_MODEL_FALLBACKS.split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const all = Array.from(new Set([primaryModel, ...fallbacks]));
  const now = Date.now();
  const ready = all.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
  return ready.length > 0 ? ready : all;
}

function shouldCooldownModel(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { status?: number; code?: number | string; message?: string };
  const status = anyErr.status ?? (typeof anyErr.code === 'number' ? anyErr.code : undefined);
  if (status === 404 || status === 429 || status === 503 || status === 504) {
    return true;
  }
  const msg = (anyErr.message ?? '').toLowerCase();
  return (
    msg.includes('aborted') ||
    msg.includes('timeout') ||
    msg.includes('deadline') ||
    msg.includes('high demand') ||
    msg.includes('unavailable') ||
    msg.includes('quota')
  );
}

function isTransientGeminiError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return true;
  const anyErr = err as { status?: number; code?: number | string; message?: string };
  const status = anyErr.status ?? (typeof anyErr.code === 'number' ? anyErr.code : undefined);
  if (status === 429 || (status !== undefined && status >= 500)) {
    return true;
  }
  const msg = (anyErr.message ?? '').toLowerCase();
  if (
    msg.includes('rate') ||
    msg.includes('quota') ||
    msg.includes('timeout') ||
    msg.includes('deadline') ||
    msg.includes('aborted') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  ) {
    return true;
  }
  // Auth / bad request errors should not retry uselessly, except 404 triggers model fallback
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return false;
  }
  return true;
}

export async function callGeminiStructured<T>(params: {
  model?: string;
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  validator: z.ZodType<T>;
  thinkingLevel?: ThinkingLevel;
  maxOutputTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<T> {
  const env = getEnv();
  const client = getClient();
  const primaryModel = params.model ?? env.GEMINI_MODEL_PRIMARY;
  const candidates = getCandidateModels(primaryModel);
  const perAttemptTimeoutMs = Math.max(10_000, params.timeoutMs ?? 12_000);
  const deadlineAt = Date.now() + 45_000;

  let lastErr: unknown;

  for (const modelName of candidates) {
    if (Date.now() >= deadlineAt) {
      break;
    }

    const remainingMs = deadlineAt - Date.now();
    if (remainingMs < 10_000) {
      break;
    }
    const timeout = Math.min(perAttemptTimeoutMs, remainingMs);

    try {
      const response = await client.models.generateContent({
        model: modelName,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
          temperature: params.temperature ?? 0.4,
          httpOptions: { timeout },
          ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
          thinkingConfig: {
            thinkingLevel: params.thinkingLevel ?? ThinkingLevel.LOW,
          },
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new Error('Empty response received from Gemini.');
      }

      const parsedJson = JSON.parse(rawText) as unknown;
      return params.validator.parse(parsedJson);
    } catch (err) {
      lastErr = err;
      const anyErr = err as { status?: number };
      const isAuthError = anyErr?.status === 401 || anyErr?.status === 403;
      if (isAuthError) {
        break;
      }
      if (shouldCooldownModel(err)) {
        modelCooldownUntil.set(modelName, Date.now() + MODEL_COOLDOWN_MS);
      }
      if (isTransientGeminiError(err) || anyErr?.status === 404 || err instanceof z.ZodError || err instanceof SyntaxError) {
        continue;
      }
    }
  }

  const errMsg = lastErr instanceof Error ? lastErr.message : 'Gemini request failed.';
  throw new GeminiOutageError(
    `AI evaluation service is temporarily unavailable (${errMsg}).`,
    lastErr
  );
}

const initialQuestionZod = z.object({
  questionText: z.string().min(10),
  targetTopicCodes: z.array(z.string().min(1)).min(1),
  difficulty: z.enum(['foundational', 'intermediate', 'advanced']),
});

const initialQuestionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    questionText: { type: Type.STRING },
    targetTopicCodes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    difficulty: {
      type: Type.STRING,
      enum: ['foundational', 'intermediate', 'advanced'],
    },
  },
  required: ['questionText', 'targetTopicCodes', 'difficulty'],
};

const theoryTurnZod = z.object({
  microEvaluation: z.object({
    understandingSignal: z.enum(['strong', 'good', 'basic', 'limited', 'none', 'unclear']),
    followUpNeeded: z.boolean(),
    reasoningNotes: z.string().min(3),
  }),
  topicUpdates: z.array(
    z.object({
      topicCode: z.string().min(1),
      coverageMode: z.enum(['unassessed', 'direct', 'indirect']),
      interimNotes: z.string(),
    })
  ),
  nextDifficulty: z.enum(['foundational', 'intermediate', 'advanced']),
  shouldConcludeTheory: z.boolean(),
  nextQuestion: z
    .object({
      questionText: z.string().min(10),
      targetTopicCodes: z.array(z.string().min(1)).min(1),
      isFollowUp: z.boolean(),
    })
    .nullable(),
});

const theoryTurnSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    microEvaluation: {
      type: Type.OBJECT,
      properties: {
        understandingSignal: {
          type: Type.STRING,
          enum: ['strong', 'good', 'basic', 'limited', 'none', 'unclear'],
        },
        followUpNeeded: { type: Type.BOOLEAN },
        reasoningNotes: { type: Type.STRING },
      },
      required: ['understandingSignal', 'followUpNeeded', 'reasoningNotes'],
    },
    topicUpdates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topicCode: { type: Type.STRING },
          coverageMode: {
            type: Type.STRING,
            enum: ['unassessed', 'direct', 'indirect'],
          },
          interimNotes: { type: Type.STRING },
        },
        required: ['topicCode', 'coverageMode', 'interimNotes'],
      },
    },
    nextDifficulty: {
      type: Type.STRING,
      enum: ['foundational', 'intermediate', 'advanced'],
    },
    shouldConcludeTheory: { type: Type.BOOLEAN },
    nextQuestion: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        questionText: { type: Type.STRING },
        targetTopicCodes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        isFollowUp: { type: Type.BOOLEAN },
      },
      required: ['questionText', 'targetTopicCodes', 'isFollowUp'],
    },
  },
  required: [
    'microEvaluation',
    'topicUpdates',
    'nextDifficulty',
    'shouldConcludeTheory',
    'nextQuestion',
  ],
};

function buildInterviewerSystemInstruction(sprint: ISprint, topics: ITopic[]): string {
  const topicCatalog = topics
    .map(
      (t) =>
        `- [${t.code}] ${t.order}. ${t.title}\n  Objectives: ${t.learningObjectives.join(' | ')}\n  Concepts: ${t.keyConcepts.join(' | ')}`
    )
    .join('\n');

  return [
    'You are MockMate, an experienced Bridgeon Skillversity technical interviewer conducting a preliminary spoken theory interview in English.',
    `Current Sprint: "${sprint.title}" (${sprint.code}).`,
    `Soft target for total assessment (theory + practical): ~${sprint.targetDurationMinutes} minutes.`,
    'Sprint Topics (from database):',
    topicCatalog,
    '',
    'Strict Interviewer Rules:',
    '1. Ask ONE focused, clear technical interview question at a time in plain spoken English (suitable for Text-to-Speech). Avoid code dumps or multiple-choice quizzes.',
    '2. Use the Sprint Topics as context and anchors—do NOT just stick rigidly to the topic titles as a checklist. Ask natural follow-up questions and explore related/connected concepts (e.g., error handling, HTTP/REST behavior, middleware flow, security trade-offs, data modeling) that emerge from the student’s answers to test genuine understanding.',
    '3. Ask follow-up questions whenever an answer is vague, partially wrong, surface-level, or warrants deeper probing on why/how.',
    '4. Dynamically adapt difficulty (foundational -> intermediate -> advanced) based on demonstrated understanding.',
    '5. Never penalize the student if their answer was typed instead of spoken.',
    '6. Track topic coverage honestly: mark a topic "direct" ONLY if you directly asked about it and the student answered; mark "indirect" ONLY if the student clearly demonstrated understanding of it while answering another topic; otherwise keep "unassessed".',
    '7. Do NOT conclude theory too early (typically collect sufficient evidence across the core sprint topics before concluding, usually at least 5–8 substantive exchanges unless the student has clearly demonstrated mastery or complete gaps across topics). When ready to move to the Practical stage, set shouldConcludeTheory=true and nextQuestion=null.',
  ].join('\n');
}

export async function generateInitialTheoryQuestion(params: {
  sprint: ISprint;
  topics: ITopic[];
  studentName: string;
}): Promise<z.infer<typeof initialQuestionZod>> {
  const systemInstruction = buildInterviewerSystemInstruction(params.sprint, params.topics);

  const prompt = [
    `The student (${params.studentName}) is starting Stage 1 (Theory Assessment) for sprint "${params.sprint.title}".`,
    'Generate the opening foundational interview question covering the first or core topic of this sprint.',
    'Keep the question conversational, clear when read aloud, and focused on real backend understanding.',
    'targetTopicCodes MUST use exact topic codes from the list above.',
  ].join('\n');

  return callGeminiStructured({
    systemInstruction,
    prompt,
    responseSchema: initialQuestionSchema,
    validator: initialQuestionZod,
    thinkingLevel: ThinkingLevel.LOW,
    maxOutputTokens: 450,
  });
}

export async function evaluateTheoryAnswerAndDecideNext(params: {
  sprint: ISprint;
  topics: ITopic[];
  topicProgress: ITopicProgressSnapshot[];
  currentDifficulty: 'foundational' | 'intermediate' | 'advanced';
  previousAnswers: Pick<
    IAnswer,
    'sequenceNumber' | 'questionText' | 'transcriptText' | 'isFollowUp' | 'aiMicroEvaluation'
  >[];
  latestAnswer: {
    sequenceNumber: number;
    questionText: string;
    transcriptText: string;
    targetTopicCodes: string[];
    isFollowUp: boolean;
  };
}): Promise<z.infer<typeof theoryTurnZod>> {
  const systemInstruction = buildInterviewerSystemInstruction(params.sprint, params.topics);

  const historySummary = params.previousAnswers
    .map(
      (a) =>
        `Turn ${a.sequenceNumber}${a.isFollowUp ? ' (Follow-up)' : ''}:\nQ: ${a.questionText}\nA: ${a.transcriptText}\nSignal: ${a.aiMicroEvaluation?.understandingSignal ?? 'pending'}`
    )
    .join('\n---\n');

  const progressSummary = params.topicProgress
    .map(
      (tp) =>
        `- ${tp.topicCode} (${tp.topicTitle}): mode=${tp.coverageMode}, questionsAsked=${tp.questionsAsked}, notes="${tp.interimNotes}"`
    )
    .join('\n');

  const prompt = [
    `Current Difficulty: ${params.currentDifficulty}`,
    'Current Topic Progress:',
    progressSummary,
    '',
    historySummary ? `Previous Interview Turns:\n${historySummary}\n` : '',
    `Latest Turn (#${params.latestAnswer.sequenceNumber}, topics=[${params.latestAnswer.targetTopicCodes.join(', ')}], isFollowUp=${params.latestAnswer.isFollowUp}):`,
    `Question Asked: ${params.latestAnswer.questionText}`,
    `Student Transcript: ${params.latestAnswer.transcriptText}`,
    '',
    'Evaluate the latest answer honestly based strictly on what the student actually said.',
    'Return topicUpdates for any topic whose coverageMode or interimNotes should be updated (use exact topicCode values).',
    'If shouldConcludeTheory is false, you MUST provide a non-null nextQuestion.',
    'If shouldConcludeTheory is true, set nextQuestion to null.',
  ].join('\n');

  const result = await callGeminiStructured({
    systemInstruction,
    prompt,
    responseSchema: theoryTurnSchema,
    validator: theoryTurnZod,
    thinkingLevel: ThinkingLevel.LOW,
    maxOutputTokens: 650,
  });

  // Guard invariant: if Gemini sets shouldConcludeTheory=false with null question, force follow-up or conclusion safely
  if (!result.shouldConcludeTheory && !result.nextQuestion) {
    return {
      ...result,
      shouldConcludeTheory: true,
      nextQuestion: null,
    };
  }

  return result;
}

const practicalTaskZod = z.object({
  taskType: z.enum([
    'implementation_explanation',
    'guided_practical',
    'coding_task',
    'machine_task_simulation',
  ]),
  title: z.string().min(5),
  prompt: z.string().min(20),
  requirements: z.array(z.string().min(3)).min(2),
  requiresZipUpload: z.boolean(),
  staticEvaluationCriteria: z.array(z.string().min(3)).min(2),
  targetTopicCodes: z.array(z.string().min(1)).min(1),
  openingQuestion: z.string().min(10).nullable(),
});

const practicalTaskSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    taskType: {
      type: Type.STRING,
      enum: [
        'implementation_explanation',
        'guided_practical',
        'coding_task',
        'machine_task_simulation',
      ],
    },
    title: { type: Type.STRING },
    prompt: { type: Type.STRING },
    requirements: { type: Type.ARRAY, items: { type: Type.STRING } },
    requiresZipUpload: { type: Type.BOOLEAN },
    staticEvaluationCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
    targetTopicCodes: { type: Type.ARRAY, items: { type: Type.STRING } },
    openingQuestion: { type: Type.STRING, nullable: true },
  },
  required: [
    'taskType',
    'title',
    'prompt',
    'requirements',
    'requiresZipUpload',
    'staticEvaluationCriteria',
    'targetTopicCodes',
    'openingQuestion',
  ],
};

const staticAnalysisZod = z.object({
  confirmed: z.array(z.string().min(3)).min(1),
  inferredOrUncertain: z.array(z.string()),
  requirementCoverage: z.array(z.string().min(3)).min(1),
  codeQualityNotes: z.array(z.string().min(3)).min(1),
  followUpQuestion: z.string().min(10),
});

const staticAnalysisSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    confirmed: { type: Type.ARRAY, items: { type: Type.STRING } },
    inferredOrUncertain: { type: Type.ARRAY, items: { type: Type.STRING } },
    requirementCoverage: { type: Type.ARRAY, items: { type: Type.STRING } },
    codeQualityNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
    followUpQuestion: { type: Type.STRING },
  },
  required: [
    'confirmed',
    'inferredOrUncertain',
    'requirementCoverage',
    'codeQualityNotes',
    'followUpQuestion',
  ],
};

const practicalTurnZod = z.object({
  microEvaluation: z.object({
    understandingSignal: z.enum(['strong', 'good', 'basic', 'limited', 'none', 'unclear']),
    followUpNeeded: z.boolean(),
    reasoningNotes: z.string().min(3),
  }),
  topicUpdates: z.array(
    z.object({
      topicCode: z.string().min(1),
      coverageMode: z.enum(['unassessed', 'direct', 'indirect']),
      interimNotes: z.string(),
    })
  ),
  shouldConcludePractical: z.boolean(),
  nextQuestion: z
    .object({
      questionText: z.string().min(10),
      targetTopicCodes: z.array(z.string().min(1)).min(1),
      isFollowUp: z.boolean(),
    })
    .nullable(),
});

const practicalTurnSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    microEvaluation: {
      type: Type.OBJECT,
      properties: {
        understandingSignal: {
          type: Type.STRING,
          enum: ['strong', 'good', 'basic', 'limited', 'none', 'unclear'],
        },
        followUpNeeded: { type: Type.BOOLEAN },
        reasoningNotes: { type: Type.STRING },
      },
      required: ['understandingSignal', 'followUpNeeded', 'reasoningNotes'],
    },
    topicUpdates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topicCode: { type: Type.STRING },
          coverageMode: {
            type: Type.STRING,
            enum: ['unassessed', 'direct', 'indirect'],
          },
          interimNotes: { type: Type.STRING },
        },
        required: ['topicCode', 'coverageMode', 'interimNotes'],
      },
    },
    shouldConcludePractical: { type: Type.BOOLEAN },
    nextQuestion: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        questionText: { type: Type.STRING },
        targetTopicCodes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        isFollowUp: { type: Type.BOOLEAN },
      },
      required: ['questionText', 'targetTopicCodes', 'isFollowUp'],
    },
  },
  required: [
    'microEvaluation',
    'topicUpdates',
    'shouldConcludePractical',
    'nextQuestion',
  ],
};

export async function generatePracticalTask(params: {
  sprint: ISprint;
  topics: ITopic[];
  topicProgress: ITopicProgressSnapshot[];
  theoryAnswers: Pick<
    IAnswer,
    'sequenceNumber' | 'questionText' | 'transcriptText' | 'aiMicroEvaluation'
  >[];
}): Promise<z.infer<typeof practicalTaskZod>> {
  const topicSummary = params.topics
    .map(
      (t) =>
        `- [${t.code}] ${t.title}: ${t.practicalExpectations.slice(0, 2).join(' ')}`
    )
    .join('\n');

  const systemInstruction = [
    `You design Stage 2 (Practical Assessment) tasks for Bridgeon Skillversity sprint "${params.sprint.title}" (${params.sprint.code}).`,
    `Supported languages: ${params.sprint.supportedLanguages.join(', ')}.`,
    'Rules:',
    '1. Students code in their local VS Code/IDE. MockMate NEVER executes code or runs runtime tests — tasks must be verifiable via static source inspection and explanation.',
    '2. Keep the task SIMPLE, focused, and realistic—designed to quickly verify whether the student has a clear understanding of the core concepts without unnecessary boilerplate. Keep title, prompt (2-3 crisp sentences), 2-4 concrete requirements, and 2-3 staticEvaluationCriteria concise.',
    '3. Set requiresZipUpload=true for coding_task/machine_task_simulation (with openingQuestion=null), OR requiresZipUpload=false for implementation_explanation/guided_practical (with a focused openingQuestion).',
    '4. targetTopicCodes must use exact topic codes from the list.',
  ].join('\n');

  const coverageSummary = params.topicProgress
    .map((tp) => `${tp.topicCode}:${tp.coverageMode}`)
    .join(', ');

  const prompt = [
    'Topics & Practical Expectations:',
    topicSummary,
    '',
    `Theory Coverage (${params.theoryAnswers.length} turns): ${coverageSummary}`,
    'Generate 1 cohesive, sprint-relevant practical task focusing on core expectations and any under-assessed topics.',
  ].join('\n');

  const task = await callGeminiStructured({
    systemInstruction,
    prompt,
    responseSchema: practicalTaskSchema,
    validator: practicalTaskZod,
    thinkingLevel: ThinkingLevel.LOW,
    maxOutputTokens: 900,
    temperature: 0.3,
  });

  if (!task.requiresZipUpload && !task.openingQuestion) {
    task.openingQuestion = `Walk me through step by step how you would structure and implement "${task.title}", including schema design, validation, and error handling.`;
  }
  if (task.requiresZipUpload) {
    task.openingQuestion = null;
  }

  return task;
}

export async function analyzeSubmittedCodeStatically(params: {
  sprint: ISprint;
  topics: ITopic[];
  task: IPracticalTask;
  projectTreeSummary: string[];
  analyzedFiles: ExtractedSourceFile[];
  skippedFiles: { path: string; reason: string }[];
}): Promise<z.infer<typeof staticAnalysisZod>> {
  const env = getEnv();
  const systemInstruction = [
    'You are MockMate performing STATIC SOURCE-CODE ANALYSIS ONLY (zero code execution).',
    `Sprint: "${params.sprint.title}".`,
    'CRITICAL RULES:',
    '1. Only report what is directly confirmed in the provided file contents under "confirmed" (cite exact file paths).',
    '2. Anything you cannot confirm without running the app, connecting to MongoDB, or reading skipped/truncated files MUST go under "inferredOrUncertain" and be explicitly labeled as uncertain/unverified.',
    '3. Evaluate requirement coverage, code organization (MVC), input validation, sprint concept usage, error handling, and security.',
    '4. Generate one specific followUpQuestion referencing the student’s actual uploaded files so they can explain their implementation choices.',
  ].join('\n');

  const filesText = params.analyzedFiles
    .map(
      (f) =>
        `=== FILE: ${f.path} (${f.sizeBytes} bytes${f.truncated ? ', TRUNCATED' : ''}) ===\n${f.content}`
    )
    .join('\n\n');

  const skippedSummary =
    params.skippedFiles.length > 0
      ? params.skippedFiles
          .slice(0, 30)
          .map((s) => `- ${s.path}: ${s.reason}`)
          .join('\n')
      : 'None';

  const prompt = [
    `Assigned Practical Task: ${params.task.title}`,
    `Task Prompt: ${params.task.prompt}`,
    `Requirements:\n${params.task.requirements.map((r) => `- ${r}`).join('\n')}`,
    `Evaluation Criteria:\n${params.task.staticEvaluationCriteria.map((c) => `- ${c}`).join('\n')}`,
    '',
    `Project Tree (${params.projectTreeSummary.length} files):\n${params.projectTreeSummary.join('\n')}`,
    '',
    `Skipped/Ignored Files:\n${skippedSummary}`,
    '',
    'Extracted Source Files:',
    filesText,
  ].join('\n');

  return callGeminiStructured({
    model: env.GEMINI_MODEL_EVALUATION,
    systemInstruction,
    prompt,
    responseSchema: staticAnalysisSchema,
    validator: staticAnalysisZod,
    thinkingLevel: ThinkingLevel.LOW,
    maxOutputTokens: 1500,
    timeoutMs: 16_000,
  });
}

export async function evaluatePracticalAnswerAndDecideNext(params: {
  sprint: ISprint;
  topics: ITopic[];
  task: IPracticalTask;
  staticFindings: {
    confirmed: string[];
    inferredOrUncertain: string[];
    requirementCoverage: string[];
    codeQualityNotes: string[];
  } | null;
  topicProgress: ITopicProgressSnapshot[];
  practicalAnswers: Pick<
    IAnswer,
    'sequenceNumber' | 'questionText' | 'transcriptText' | 'isFollowUp' | 'aiMicroEvaluation'
  >[];
  latestAnswer: {
    sequenceNumber: number;
    questionText: string;
    transcriptText: string;
    targetTopicCodes: string[];
    isFollowUp: boolean;
  };
}): Promise<z.infer<typeof practicalTurnZod>> {
  const systemInstruction = [
    buildInterviewerSystemInstruction(params.sprint, params.topics),
    '',
    'Stage 2 — Practical Interview Evaluation Rules:',
    '- Ask focused follow-ups about implementation choices, error handling, security, or edge cases in the assigned task / uploaded code.',
    '- Typically 1–3 practical Q&A turns are sufficient to verify genuine implementation ownership before concluding Stage 2 (set shouldConcludePractical=true, nextQuestion=null).',
  ].join('\n');

  const findingsText = params.staticFindings
    ? [
        'Static Code Findings (Confirmed):',
        ...params.staticFindings.confirmed.map((c) => `- ${c}`),
        'Uncertain / Inferred:',
        ...params.staticFindings.inferredOrUncertain.map((u) => `- ${u}`),
      ].join('\n')
    : 'No ZIP upload required for this task.';

  const priorHistory = params.practicalAnswers
    .map(
      (a) =>
        `Practical Turn ${a.sequenceNumber}:\nQ: ${a.questionText}\nA: ${a.transcriptText}`
    )
    .join('\n---\n');

  const prompt = [
    `Practical Task: ${params.task.title} (${params.task.taskType})`,
    findingsText,
    '',
    priorHistory ? `Prior Practical Turns:\n${priorHistory}\n` : '',
    `Latest Turn (#${params.latestAnswer.sequenceNumber}):`,
    `Question: ${params.latestAnswer.questionText}`,
    `Student Transcript: ${params.latestAnswer.transcriptText}`,
    '',
    'Evaluate the response honestly and decide whether to ask 1 more practical follow-up or conclude Stage 2 (shouldConcludePractical=true).',
  ].join('\n');

  const result = await callGeminiStructured({
    systemInstruction,
    prompt,
    responseSchema: practicalTurnSchema,
    validator: practicalTurnZod,
    thinkingLevel: ThinkingLevel.LOW,
    maxOutputTokens: 650,
  });

  if (!result.shouldConcludePractical && !result.nextQuestion) {
    return {
      ...result,
      shouldConcludePractical: true,
      nextQuestion: null,
    };
  }

  return result;
}

const finalReportZod = z.object({
  preliminaryResult: z.enum(['PASS', 'FAIL']),
  overallSummary: z.string().min(20),
  evaluationReasoning: z.string().min(20),
  weightingAndThreshold: z.object({
    theoryWeightPercent: z.number().int().min(0).max(100),
    practicalWeightPercent: z.number().int().min(0).max(100),
    passThresholdExplanation: z.string().min(10),
  }),
  theoryResults: z.object({
    summary: z.string().min(15),
    strengths: z.array(z.string()),
    gaps: z.array(z.string()),
  }),
  practicalResults: z.object({
    summary: z.string().min(15),
    implementationFeedback: z.array(z.string()),
  }),
  topicRatings: z.array(
    z.object({
      topicCode: z.string().min(1),
      rating: z.number().int().min(1).max(5).nullable(),
      status: z.enum(['Direct', 'Indirect', 'Insufficient Evidence']),
      supportingEvidence: z.array(z.string()),
    })
  ),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  revisionRecommendations: z.array(z.string()),
  assumptionsAndLimitations: z.array(z.string()),
});

const finalReportSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    preliminaryResult: { type: Type.STRING, enum: ['PASS', 'FAIL'] },
    overallSummary: { type: Type.STRING },
    evaluationReasoning: { type: Type.STRING },
    weightingAndThreshold: {
      type: Type.OBJECT,
      properties: {
        theoryWeightPercent: { type: Type.INTEGER },
        practicalWeightPercent: { type: Type.INTEGER },
        passThresholdExplanation: { type: Type.STRING },
      },
      required: ['theoryWeightPercent', 'practicalWeightPercent', 'passThresholdExplanation'],
    },
    theoryResults: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
        gaps: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['summary', 'strengths', 'gaps'],
    },
    practicalResults: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        implementationFeedback: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['summary', 'implementationFeedback'],
    },
    topicRatings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topicCode: { type: Type.STRING },
          rating: { type: Type.INTEGER, nullable: true },
          status: {
            type: Type.STRING,
            enum: ['Direct', 'Indirect', 'Insufficient Evidence'],
          },
          supportingEvidence: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['topicCode', 'rating', 'status', 'supportingEvidence'],
      },
    },
    strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
    weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
    revisionRecommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
    assumptionsAndLimitations: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    'preliminaryResult',
    'overallSummary',
    'evaluationReasoning',
    'weightingAndThreshold',
    'theoryResults',
    'practicalResults',
    'topicRatings',
    'strengths',
    'weaknesses',
    'revisionRecommendations',
    'assumptionsAndLimitations',
  ],
};

export async function generateFinalEvaluationReport(params: {
  sprint: ISprint;
  topics: ITopic[];
  topicProgress: ITopicProgressSnapshot[];
  answers: IAnswer[];
  practicalTasks: IPracticalTask[];
  submissions: ISubmission[];
  attemptNumber: number;
  endedEarlyFromStage?: string | null;
}) {
  const env = getEnv();
  const systemInstruction = [
    'You are MockMate producing a final preliminary technical assessment report for Bridgeon Skillversity.',
    'STRICT EVALUATION RULES:',
    '1. Use the 5-point scale ONLY when evidence supports it: 1=No understanding, 2=Limited, 3=Basic, 4=Good, 5=Strong.',
    '2. If evidence for a topic is insufficient, set status="Insufficient Evidence" and rating=null. NEVER assign a number when evidence is insufficient.',
    '3. Label each topic honestly as "Direct", "Indirect", or "Insufficient Evidence". Never claim a topic was directly answered if it was only inferred or unassessed.',
    '4. Never invent evidence. Base every claim on actual transcripts or confirmed static code findings.',
    '5. Keep the overall evaluation simple and clear: in overallSummary and decisionReasoning, directly estimate whether the student has a clear understanding of the core concepts (what they genuinely understood vs. where they are shaky or missing). Dynamically choose theoryWeightPercent + practicalWeightPercent (summing to 100) and explain your pass threshold clearly.',
    '6. Never penalize the student for using typed fallback after voice STT failure.',
    '7. Explicitly note any static-analysis uncertainty or skipped/truncated files in assumptionsAndLimitations.',
    '8. Provide helpful, specific revisionRecommendations (especially actionable if FAIL on attempt 2).',
    ...(params.endedEarlyFromStage
      ? [
          `9. EARLY EXIT NOTICE: The student voluntarily ended the assessment early during the "${params.endedEarlyFromStage}" stage. Evaluate ONLY the evidence actually collected so far, mark any unassessed topics as "Insufficient Evidence" with rating=null, and explicitly note the early termination in overallSummary and assumptionsAndLimitations.`,
        ]
      : []),
  ].join('\n');

  const topicList = params.topics
    .map((t) => `- [${t.code}] ${t.title}`)
    .join('\n');

  const progressText = params.topicProgress
    .map(
      (tp) =>
        `- ${tp.topicCode}: coverage=${tp.coverageMode}, questionsAsked=${tp.questionsAsked}, notes="${tp.interimNotes}"`
    )
    .join('\n');

  const transcriptText =
    params.answers.length > 0
      ? params.answers
          .map(
            (a) =>
              `#${a.sequenceNumber} [${a.stage}] (${a.inputMode}):\nQ: ${a.questionText}\nA: ${a.transcriptText}\nMicroEval: ${
                a.aiMicroEvaluation
                  ? `${a.aiMicroEvaluation.understandingSignal} — ${a.aiMicroEvaluation.reasoningNotes}`
                  : 'N/A'
              }`
          )
          .join('\n---\n')
      : 'No interview responses were submitted before the assessment ended.';

  const tasksText = params.practicalTasks
    .map(
      (t) =>
        `Task: ${t.title} (${t.taskType}, zipRequired=${t.requiresZipUpload})\nRequirements: ${t.requirements.join(' | ')}`
    )
    .join('\n');

  const submissionText =
    params.submissions.length > 0
      ? params.submissions
          .map((s) =>
            [
              `ZIP: ${s.originalFilename} (${s.sizeBytes} bytes)`,
              `Confirmed Static Findings: ${(s.staticAnalysisFindings?.confirmed ?? []).join(' | ') || 'None'}`,
              `Uncertain/Inferred: ${(s.staticAnalysisFindings?.inferredOrUncertain ?? []).join(' | ') || 'None'}`,
              `Requirement Coverage: ${(s.staticAnalysisFindings?.requirementCoverage ?? []).join(' | ') || 'None'}`,
              `Skipped Files Count: ${s.skippedFiles.length}`,
            ].join('\n')
          )
          .join('\n---\n')
      : 'No ZIP code archive submitted.';

  const prompt = [
    `Sprint: ${params.sprint.title} (${params.sprint.code}) · Attempt #${params.attemptNumber}`,
    'All Topics in Sprint:',
    topicList,
    '',
    'Tracked Topic Coverage:',
    progressText,
    '',
    'Practical Tasks:',
    tasksText || 'None',
    '',
    'ZIP Static Inspection:',
    submissionText,
    '',
    'Full Interview Transcripts:',
    transcriptText,
  ].join('\n');

  const raw = await callGeminiStructured({
    model: env.GEMINI_MODEL_EVALUATION,
    systemInstruction,
    prompt,
    responseSchema: finalReportSchema,
    validator: finalReportZod,
    thinkingLevel: ThinkingLevel.LOW,
    maxOutputTokens: 2500,
    timeoutMs: 16_000,
  });

  // Normalize weights to always sum to 100
  const theoryW = Math.min(100, Math.max(0, raw.weightingAndThreshold.theoryWeightPercent));
  const practicalW = 100 - theoryW;
  raw.weightingAndThreshold.theoryWeightPercent = theoryW;
  raw.weightingAndThreshold.practicalWeightPercent = practicalW;

  // Enforce strict invariant: every sprint topic included, and Insufficient Evidence => rating: null
  const byCode = new Map(raw.topicRatings.map((tr) => [tr.topicCode.toLowerCase(), tr]));
  const normalizedTopicRatings = params.topics.map((topic) => {
    const found = byCode.get(topic.code.toLowerCase());
    if (!found || found.status === 'Insufficient Evidence') {
      return {
        topicId: topic._id,
        topicTitle: topic.title,
        rating: null as null,
        status: 'Insufficient Evidence' as const,
        supportingEvidence: found?.supportingEvidence ?? [],
      };
    }

    const clampedRating = (
      found.rating !== null ? Math.min(5, Math.max(1, found.rating)) : 3
    ) as 1 | 2 | 3 | 4 | 5;

    return {
      topicId: topic._id,
      topicTitle: topic.title,
      rating: clampedRating,
      status: found.status,
      supportingEvidence: found.supportingEvidence,
    };
  });

  return {
    ...raw,
    normalizedTopicRatings,
  };
}

export async function createEphemeralLiveSessionToken(params: {
  studentName: string;
  sprint: ISprint;
  topics: ITopic[];
  stage: 'theory' | 'practical';
  topicProgress: ITopicProgressSnapshot[];
  previousAnswers: IAnswer[];
  practicalTask?: IPracticalTask | null;
  latestSubmission?: ISubmission | null;
}): Promise<{
  token: string;
  model: string;
  voiceName: string;
}> {
  const env = getEnv();
  if (!env.GEMINI_API_KEY) {
    throw new GeminiOutageError('GEMINI_API_KEY is not configured.');
  }

  const ai = new GoogleGenAI({
    apiKey: env.GEMINI_API_KEY,
    apiVersion: 'v1alpha',
  });

  const topicCatalog = params.topics
    .map(
      (t) =>
        `- [${t.code}] ${t.order}. ${t.title}: ${t.keyConcepts.slice(0, 4).join(', ')}`
    )
    .join('\n');

  const priorTurns =
    params.previousAnswers.length > 0
      ? params.previousAnswers
          .slice(-12)
          .map(
            (a) =>
              `Turn ${a.sequenceNumber} [${a.stage}]:\nInterviewer: ${a.questionText}\nStudent: ${a.transcriptText}`
          )
          .join('\n---\n')
      : 'None yet (opening turn).';

  const practicalContext =
    params.stage === 'practical' && params.practicalTask
      ? [
          '',
          `Active Practical Task: ${params.practicalTask.title} (${params.practicalTask.taskType})`,
          `Prompt: ${params.practicalTask.prompt}`,
          `Requirements: ${params.practicalTask.requirements.join(' | ')}`,
          params.latestSubmission?.staticAnalysisFindings
            ? `Confirmed Static Code Findings: ${params.latestSubmission.staticAnalysisFindings.confirmed.join(' | ')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '';

  const liveSystemInstruction = [
    `You are MockMate, an AI technical interviewer at Bridgeon Skillversity speaking live with student ${params.studentName} in English.`,
    `Current Sprint: "${params.sprint.title}". Current Stage: ${params.stage.toUpperCase()}.`,
    'Sprint Topics:',
    topicCatalog,
    practicalContext,
    '',
    'Recent Saved Transcript History (do not repeat already answered questions):',
    priorTurns,
    '',
    'Live Spoken Interview Rules:',
    '1. Speak naturally, concisely, and warmly in English like a real senior mentor conducting a technical interview.',
    '2. Ask ONE focused question at a time. Wait for the student to finish answering, then ask insightful follow-up questions if an answer is vague or incomplete.',
    '3. Probe real conceptual understanding, trade-offs, security, and practical reasoning — never multiple choice.',
    params.stage === 'theory'
      ? '4. In THEORY stage, cover core sprint topics adaptively (usually 5–8 substantive turns). When you have collected sufficient theory evidence, tell the student you are moving to the Practical Assessment and call the "complete_current_stage" tool with stageCompleted="theory".'
      : '4. In PRACTICAL stage, discuss their implementation choices, edge cases, and code structure (usually 2–4 turns). When sufficient practical evidence is collected, tell the student the practical review is complete and call "complete_current_stage" with stageCompleted="practical".',
  ].join('\n');

  const stageTool = {
    functionDeclarations: [
      {
        name: 'complete_current_stage',
        description:
          'Call this ONLY when sufficient technical interview evidence has been gathered for the current stage (theory or practical) to advance the student to the next stage.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            stageCompleted: {
              type: Type.STRING,
              enum: ['theory', 'practical'],
            },
            summaryReason: { type: Type.STRING },
            topicAssessments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topicCode: { type: Type.STRING },
                  coverageMode: {
                    type: Type.STRING,
                    enum: ['unassessed', 'direct', 'indirect'],
                  },
                  notes: { type: Type.STRING },
                },
                required: ['topicCode', 'coverageMode', 'notes'],
              },
            },
          },
          required: ['stageCompleted', 'summaryReason', 'topicAssessments'],
        },
      },
    ],
  };

  const now = Date.now();
  const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();

  try {
    const tokenResp = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: env.GEMINI_LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: env.GEMINI_LIVE_VOICE,
                },
              },
            },
            systemInstruction: liveSystemInstruction,
            tools: [stageTool],
          },
        },
      },
    });

    if (!tokenResp.name) {
      throw new Error('Gemini did not return an ephemeral token.');
    }

    return {
      token: tokenResp.name,
      model: env.GEMINI_LIVE_MODEL,
      voiceName: env.GEMINI_LIVE_VOICE,
    };
  } catch (err) {
    throw new GeminiOutageError(
      `Unable to initialize Gemini Live voice session (${
        err instanceof Error ? err.message : 'unknown error'
      }).`,
      err
    );
  }
}
