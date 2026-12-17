import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { Sprint, Student, User } from '../models/index.js';

dotenv.config();

interface DemoStudentSeed {
  bridgeonId: string;
  name: string;
  grade: string;
  defaultPassword: string;
  sprintCode?: string;
  maxAttemptsPerCycle?: number;
}

const DEMO_STUDENTS: DemoStudentSeed[] = [
  {
    bridgeonId: 'BRG-2026-001',
    name: 'Aarav Menon',
    grade: 'Cohort B1 — Grade A',
    defaultPassword: process.env.DEMO_STUDENT_PASSWORD || 'Bridgeon@2026',
  },
  {
    bridgeonId: 'BRG-2026-002',
    name: 'Diya Nair',
    grade: 'Cohort B1 — Grade A',
    defaultPassword: process.env.DEMO_STUDENT_PASSWORD || 'Bridgeon@2026',
  },
  {
    bridgeonId: 'BRG-2026-003',
    name: 'Rohan Varma',
    grade: 'Cohort B1 — Grade B',
    defaultPassword: process.env.DEMO_STUDENT_PASSWORD || 'Bridgeon@2026',
  },
  {
    bridgeonId: 'BRG-2026-004',
    name: 'Shahid',
    grade: 'Cohort B1 — Grade A',
    defaultPassword: process.env.DEMO_STUDENT_PASSWORD || 'Bridgeon@2026',
  },
  {
    bridgeonId: 'BRG-2026-005',
    name: 'Muhammed',
    grade: 'Cohort B1 — Grade A',
    defaultPassword: process.env.DEMO_STUDENT_PASSWORD || 'Bridgeon@2026',
    sprintCode: 'js-advance',
  },
  {
    bridgeonId: 'BRG-2026-006',
    name: 'Midlaj',
    grade: 'Cohort B1 — Grade A',
    defaultPassword: process.env.DEMO_STUDENT_PASSWORD || 'Bridgeon@2026',
    sprintCode: 'mongodb-auth-real-apis',
    maxAttemptsPerCycle: 5,
  },
];

const BCRYPT_ROUNDS = 12;

async function runSeed(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run seed:students.');
  }

  await connectDatabase(mongoUri);

  const initialSprint = await Sprint.findOne({ code: 'mongodb-auth-real-apis' });
  if (!initialSprint) {
    throw new Error(
      'Initial sprint "mongodb-auth-real-apis" not found. Run "npm run import:sprints" first.'
    );
  }

  for (const seed of DEMO_STUDENTS) {
    const passwordHash = await bcrypt.hash(seed.defaultPassword, BCRYPT_ROUNDS);
    const normalizedId = seed.bridgeonId.toUpperCase();

    const user = await User.findOneAndUpdate(
      { bridgeonId: normalizedId },
      {
        $setOnInsert: {
          bridgeonId: normalizedId,
          passwordHash,
          role: 'student',
          authProvider: 'local',
          externalLmsUserId: null,
          status: 'active',
          failedLoginAttempts: 0,
          loginCooldownUntil: null,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    const targetSprint = seed.sprintCode
      ? (await Sprint.findOne({ code: seed.sprintCode })) ?? initialSprint
      : initialSprint;

    await Student.findOneAndUpdate(
      { userId: user._id },
      {
        $setOnInsert: {
          userId: user._id,
          name: seed.name,
          bridgeonId: normalizedId,
          grade: seed.grade,
          currentSprintId: targetSprint._id,
          sprintCompletionStatus: 'in_progress',
          currentCycleNumber: 1,
          attemptsUsedInCycle: 0,
          maxAttemptsPerCycle: seed.maxAttemptsPerCycle ?? 2,
          attemptUnlockAt: null,
          mentorReviewStatus: 'not_started',
          mentorReviewUpdatedAt: null,
          leftBridgeonAt: null,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    console.log(`Seeded/verified demo student: ${seed.name} (${normalizedId})`);
  }

  await mongoose.disconnect();
  console.log('Demo student seeding complete.');
}

runSeed().catch(async (err) => {
  console.error('Demo student seed failed:', err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
