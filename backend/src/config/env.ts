import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  FRONTEND_ORIGIN: z
    .string()
    .default('http://localhost:5173')
    .refine(
      (value) =>
        value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
          .every((item) => {
            try {
              new URL(item);
              return true;
            } catch {
              return false;
            }
          }),
      'FRONTEND_ORIGIN must be a valid URL or comma-separated list of URLs'
    ),
  STRICT_STARTUP_CHECK: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),

  MONGODB_URI: z.string().trim().optional(),

  SESSION_SECRET: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(12),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().positive().default(120),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  AUTH_RATE_LIMIT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  AUTH_COOLDOWN_MINUTES: z.coerce.number().int().positive().default(15),

  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL_PRIMARY: z.string().trim().default('gemini-4-hydrogen'),
  GEMINI_MODEL_EVALUATION: z.string().trim().default('gemini-4-hydrogen'),
  GEMINI_MODEL_FALLBACKS: z
    .string()
    .trim()
    .default('gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.6-flash'),
  GEMINI_LIVE_MODEL: z.string().trim().default('gemini-3.8-live'),
  GEMINI_LIVE_VOICE: z.string().trim().default('Kore'),

  VOICE_PROVIDER: z.enum(['web_speech', 'gcp']).default('web_speech'),
  GCP_PROJECT_ID: z.string().trim().optional(),
  GCP_LOCATION: z.string().trim().default('global'),
  GCP_SPEECH_RECOGNIZER_ID: z.string().trim().default('_'),
  GOOGLE_APPLICATION_CREDENTIALS_JSON: z.string().trim().optional(),

  STORAGE_PROVIDER: z.enum(['local', 'r2']).default('local'),
  LOCAL_STORAGE_DIR: z.string().trim().default('.storage'),
  R2_ACCOUNT_ID: z.string().trim().optional(),
  R2_ACCESS_KEY_ID: z.string().trim().optional(),
  R2_SECRET_ACCESS_KEY: z.string().trim().optional(),
  R2_BUCKET_NAME: z.string().trim().optional(),

  DEVELOPER_ACCESS_KEY: z.string().trim().optional(),
  DEVELOPER_BRIDGEON_IDS: z.string().trim().default(''),
});

export type AppEnv = z.infer<typeof rawEnvSchema>;

export interface ServiceReadinessItem {
  configured: boolean;
  mode?: string;
  reason?: string;
}

export interface ExternalReadinessSummary {
  database: ServiceReadinessItem;
  session: ServiceReadinessItem;
  gemini: ServiceReadinessItem;
  speechToText: ServiceReadinessItem;
  textToSpeech: ServiceReadinessItem;
  r2Storage: ServiceReadinessItem;
  allAssessmentServicesReady: boolean;
}

let cachedEnv: AppEnv | null = null;

function isValidGcpJson(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return typeof parsed.client_email === 'string' && typeof parsed.private_key === 'string';
  } catch {
    return false;
  }
}

export function getDeveloperBridgeonIds(env: AppEnv = getEnv()): Set<string> {
  return new Set(
    env.DEVELOPER_BRIDGEON_IDS.split(',')
      .map((id) => id.trim().toUpperCase())
      .filter(Boolean)
  );
}

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = rawEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getExternalReadiness(env: AppEnv = getEnv()): ExternalReadinessSummary {
  const database: ServiceReadinessItem = env.MONGODB_URI
    ? { configured: true }
    : { configured: false, reason: 'MONGODB_URI is not set' };

  const session: ServiceReadinessItem =
    env.SESSION_SECRET && env.SESSION_SECRET.length >= 32
      ? { configured: true }
      : { configured: false, reason: 'SESSION_SECRET must be at least 32 characters' };

  const gemini: ServiceReadinessItem = env.GEMINI_API_KEY
    ? { configured: true }
    : { configured: false, reason: 'GEMINI_API_KEY is not set' };

  let speechToText: ServiceReadinessItem;
  let textToSpeech: ServiceReadinessItem;

  if (env.VOICE_PROVIDER === 'web_speech') {
    speechToText = {
      configured: true,
      mode: 'web_speech',
      reason: 'Zero-Card MVP: Browser Web Speech API with typing fallback',
    };
    textToSpeech = {
      configured: true,
      mode: 'web_speech',
      reason: 'Zero-Card MVP: Browser Web Speech Synthesis',
    };
  } else {
    const gcpCredsOk = isValidGcpJson(env.GOOGLE_APPLICATION_CREDENTIALS_JSON);
    const gcpReason = !env.GCP_PROJECT_ID
      ? 'GCP_PROJECT_ID is not set'
      : !gcpCredsOk
        ? 'GOOGLE_APPLICATION_CREDENTIALS_JSON is missing or invalid JSON'
        : undefined;

    speechToText = gcpReason
      ? { configured: false, mode: 'gcp', reason: gcpReason }
      : { configured: true, mode: 'gcp' };

    textToSpeech = gcpReason
      ? { configured: false, mode: 'gcp', reason: gcpReason }
      : { configured: true, mode: 'gcp' };
  }

  let r2Storage: ServiceReadinessItem;
  if (env.STORAGE_PROVIDER === 'local') {
    r2Storage = {
      configured: true,
      mode: 'local',
      reason: `Zero-Card MVP: Private local storage (${env.LOCAL_STORAGE_DIR})`,
    };
  } else {
    const r2Missing = [
      !env.R2_ACCOUNT_ID && 'R2_ACCOUNT_ID',
      !env.R2_ACCESS_KEY_ID && 'R2_ACCESS_KEY_ID',
      !env.R2_SECRET_ACCESS_KEY && 'R2_SECRET_ACCESS_KEY',
      !env.R2_BUCKET_NAME && 'R2_BUCKET_NAME',
    ].filter(Boolean) as string[];

    r2Storage =
      r2Missing.length === 0
        ? { configured: true, mode: 'r2' }
        : { configured: false, mode: 'r2', reason: `Missing R2 env vars: ${r2Missing.join(', ')}` };
  }

  const allAssessmentServicesReady =
    database.configured &&
    session.configured &&
    gemini.configured &&
    speechToText.configured &&
    textToSpeech.configured &&
    r2Storage.configured;

  return {
    database,
    session,
    gemini,
    speechToText,
    textToSpeech,
    r2Storage,
    allAssessmentServicesReady,
  };
}

/**
 * Enforces fail-fast startup validation in production or when STRICT_STARTUP_CHECK=true.
 * Never falls back to fake credentials.
 */
export function assertStartupReadiness(env: AppEnv = getEnv()): ExternalReadinessSummary {
  const readiness = getExternalReadiness(env);
  const mustBeStrict = env.NODE_ENV === 'production' || Boolean(env.STRICT_STARTUP_CHECK);

  if (mustBeStrict && !readiness.allAssessmentServicesReady) {
    const failures = Object.entries(readiness)
      .filter((entry): entry is [string, ServiceReadinessItem] => {
        const [, val] = entry;
        return typeof val === 'object' && val !== null && 'configured' in val && !val.configured;
      })
      .map(([key, val]) => `${key}: ${val.reason ?? 'not configured'}`);

    throw new Error(
      `Strict startup check failed. Missing required production services -> ${failures.join(' | ')}`
    );
  }

  return readiness;
}
