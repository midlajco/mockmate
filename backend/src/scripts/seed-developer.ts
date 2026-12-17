import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { Sprint, Student, User } from '../models/index.js';

dotenv.config();

const BCRYPT_ROUNDS = 12;

async function runSeedDeveloper(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run seed:developer.');
  }

  const bridgeonId = (process.env.DEVELOPER_BRIDGEON_ID || 'BRG-DEV-001').trim().toUpperCase();
  const name = process.env.DEVELOPER_NAME || 'MockMate Developer';
  const password =
    process.env.DEMO_DEVELOPER_PASSWORD || process.env.DEMO_STUDENT_PASSWORD || 'Bridgeon@2026';

  await connectDatabase(mongoUri);

  const initialSprint = await Sprint.findOne().sort({ order: 1 });
  if (!initialSprint) {
    throw new Error('No sprints found. Run "npm run import:sprints" first.');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const user = await User.findOneAndUpdate(
    { bridgeonId },
    {
      $set: {
        role: 'developer',
        status: 'active',
      },
      $setOnInsert: {
        bridgeonId,
        passwordHash,
        authProvider: 'local',
        externalLmsUserId: null,
        failedLoginAttempts: 0,
        loginCooldownUntil: null,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true }
  );

  await Student.findOneAndUpdate(
    { userId: user._id },
    {
      $set: {
        maxAttemptsPerCycle: 999,
        skipReviewCooldown: true,
        attemptUnlockAt: null,
      },
      $setOnInsert: {
        userId: user._id,
        name,
        bridgeonId,
        grade: 'Developer Sandbox',
        currentSprintId: initialSprint._id,
        sprintCompletionStatus: 'in_progress',
        currentCycleNumber: 1,
        attemptsUsedInCycle: 0,
        mentorReviewStatus: 'not_started',
        mentorReviewUpdatedAt: null,
        leftBridgeonAt: null,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true }
  );

  console.log(`Seeded/verified developer account: ${name} (${bridgeonId})`);
  await mongoose.disconnect();
}

runSeedDeveloper().catch(async (err) => {
  console.error('Developer seed failed:', err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
