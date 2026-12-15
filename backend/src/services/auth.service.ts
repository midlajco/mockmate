import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import type { CookieOptions, Response } from 'express';
import { getEnv } from '../config/env.js';
import { Session, Student, User, type IStudent, type IUser } from '../models/index.js';

export const SESSION_COOKIE_NAME = 'mockmate_sid';

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    message: string,
    code?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function hashSessionToken(rawToken: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
}

export function hashUserAgent(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  return crypto.createHash('sha256').update(userAgent).digest('hex').slice(0, 32);
}

export function getSessionCookieOptions(maxAgeMs: number): CookieOptions {
  const env = getEnv();
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function clearSessionCookie(res: Response): void {
  const env = getEnv();
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

function assertSessionSecret(): string {
  const env = getEnv();
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    throw new HttpError(
      503,
      'Authentication service is not configured (SESSION_SECRET missing).',
      'SERVICE_UNAVAILABLE'
    );
  }
  return env.SESSION_SECRET;
}

export interface LoginResult {
  rawToken: string;
  expiresAt: Date;
  maxAgeMs: number;
  user: {
    id: string;
    bridgeonId: string;
    role: string;
  };
  student: {
    id: string;
    name: string;
    bridgeonId: string;
    grade: string;
  };
}

export async function loginStudentWithBridgeonId(
  bridgeonIdInput: string,
  password: string,
  userAgent?: string
): Promise<LoginResult> {
  const env = getEnv();
  const sessionSecret = assertSessionSecret();
  const normalizedId = bridgeonIdInput.trim().toUpperCase();

  const user = await User.findOne({ bridgeonId: normalizedId }).select('+passwordHash');
  if (!user) {
    throw new HttpError(401, 'Invalid Bridgeon ID or password.', 'INVALID_CREDENTIALS');
  }

  if (user.status !== 'active') {
    throw new HttpError(
      403,
      'This account is archived and no longer active.',
      'ACCOUNT_ARCHIVED'
    );
  }

  if (user.role !== 'student') {
    throw new HttpError(
      403,
      'Only student accounts can access this portal.',
      'FORBIDDEN_ROLE'
    );
  }

  const now = new Date();
  if (user.loginCooldownUntil && user.loginCooldownUntil > now) {
    const remainingSeconds = Math.ceil(
      (user.loginCooldownUntil.getTime() - now.getTime()) / 1000
    );
    throw new HttpError(
      429,
      `Too many failed login attempts. Please try again in ${Math.ceil(remainingSeconds / 60)} minute(s).`,
      'LOGIN_COOLDOWN',
      { retryAfterSeconds: remainingSeconds, cooldownUntil: user.loginCooldownUntil.toISOString() }
    );
  }

  // If an old cooldown expired, reset counter before checking password
  if (user.loginCooldownUntil && user.loginCooldownUntil <= now) {
    user.failedLoginAttempts = 0;
    user.loginCooldownUntil = null;
  }

  const passwordValid = await bcrypt.compare(password, user.passwordHash);
  if (!passwordValid) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= env.AUTH_RATE_LIMIT_MAX_ATTEMPTS) {
      user.loginCooldownUntil = new Date(
        now.getTime() + env.AUTH_COOLDOWN_MINUTES * 60 * 1000
      );
      user.failedLoginAttempts = 0;
    }
    await user.save();

    if (user.loginCooldownUntil) {
      throw new HttpError(
        429,
        `Too many failed login attempts. Login is temporarily paused for ${env.AUTH_COOLDOWN_MINUTES} minutes.`,
        'LOGIN_COOLDOWN',
        { cooldownUntil: user.loginCooldownUntil.toISOString() }
      );
    }

    throw new HttpError(401, 'Invalid Bridgeon ID or password.', 'INVALID_CREDENTIALS');
  }

  const student = await Student.findOne({ userId: user._id });
  if (!student) {
    throw new HttpError(
      404,
      'Student profile not found for this Bridgeon ID.',
      'STUDENT_PROFILE_MISSING'
    );
  }

  // Clear failed attempt state on success
  if (user.failedLoginAttempts > 0 || user.loginCooldownUntil !== null) {
    user.failedLoginAttempts = 0;
    user.loginCooldownUntil = null;
    await user.save();
  }

  // Enforce single active session per student: revoke all prior unrevoked sessions
  await Session.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: now } }
  );

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken, sessionSecret);

  const idleMs = env.SESSION_IDLE_TIMEOUT_MINUTES * 60 * 1000;
  const maxLifetimeMs = env.SESSION_TTL_HOURS * 60 * 60 * 1000;
  const initialExpiryMs = Math.min(idleMs, maxLifetimeMs);
  const expiresAt = new Date(now.getTime() + initialExpiryMs);

  await Session.create({
    userId: user._id,
    tokenHash,
    revokedAt: null,
    expiresAt,
    lastActivityAt: now,
    userAgentHash: hashUserAgent(userAgent),
  });

  return {
    rawToken,
    expiresAt,
    maxAgeMs: maxLifetimeMs,
    user: {
      id: String(user._id),
      bridgeonId: user.bridgeonId,
      role: user.role,
    },
    student: {
      id: String(student._id),
      name: student.name,
      bridgeonId: student.bridgeonId,
      grade: student.grade,
    },
  };
}

export interface AuthenticatedContext {
  user: IUser;
  student: IStudent;
  sessionId: string;
}

const SLIDING_UPDATE_THROTTLE_MS = 5 * 60 * 1000;

export async function validateAndRefreshSession(
  rawToken: string
): Promise<AuthenticatedContext | null> {
  const env = getEnv();
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken, env.SESSION_SECRET);
  const now = new Date();

  const session = await Session.findOne({
    tokenHash,
    revokedAt: null,
    expiresAt: { $gt: now },
  });

  if (!session) {
    return null;
  }

  const maxLifetimeMs = env.SESSION_TTL_HOURS * 60 * 60 * 1000;
  const absoluteCap = new Date(session.createdAt.getTime() + maxLifetimeMs);
  if (absoluteCap <= now) {
    session.revokedAt = now;
    await session.save();
    return null;
  }

  const user = await User.findById(session.userId);
  if (!user || user.status !== 'active') {
    session.revokedAt = now;
    await session.save();
    return null;
  }

  const student = await Student.findOne({ userId: user._id });
  if (!student) {
    return null;
  }

  // Sliding idle-timeout renewal throttled to avoid redundant DB writes on rapid requests
  const timeSinceLastActivity = now.getTime() - session.lastActivityAt.getTime();
  if (timeSinceLastActivity >= SLIDING_UPDATE_THROTTLE_MS) {
    const idleMs = env.SESSION_IDLE_TIMEOUT_MINUTES * 60 * 1000;
    const candidateExpiry = new Date(now.getTime() + idleMs);
    session.lastActivityAt = now;
    session.expiresAt = candidateExpiry < absoluteCap ? candidateExpiry : absoluteCap;
    await session.save();
  }

  return {
    user,
    student,
    sessionId: String(session._id),
  };
}

export async function revokeSessionByRawToken(rawToken: string): Promise<void> {
  const env = getEnv();
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken, env.SESSION_SECRET);
  await Session.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}
