import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { z } from 'zod';
import { connectDatabase } from '../config/database.js';
import { Sprint, Topic } from '../models/index.js';

dotenv.config();

const revisionResourceSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  focusPoints: z.array(z.string().min(1)).default([]),
});

const topicImportSchema = z.object({
  order: z.number().int().min(1),
  code: z.string().min(1),
  title: z.string().min(1),
  learningObjectives: z.array(z.string().min(1)).default([]),
  keyConcepts: z.array(z.string().min(1)).default([]),
  practicalExpectations: z.array(z.string().min(1)).default([]),
  revisionResources: z.array(revisionResourceSchema).default([]),
});

const sprintImportSchema = z.object({
  code: z.string().min(1),
  order: z.number().int().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  targetDurationMinutes: z.number().int().min(15).default(70),
  supportedLanguages: z.array(z.string().min(1)).min(1),
  isActive: z.boolean().default(true),
  version: z.number().int().min(1).default(1),
  topics: z.array(topicImportSchema).min(1),
});

async function runImport(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run import:sprints.');
  }

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const sprintsDir = path.resolve(currentDir, '../../../data/sprints');
  const entries = await fs.readdir(sprintsDir);
  const jsonFiles = entries.filter((f) => f.endsWith('.json')).sort();

  if (jsonFiles.length === 0) {
    throw new Error(`No sprint JSON files found in ${sprintsDir}`);
  }

  await connectDatabase(mongoUri);
  console.log(`Connected to MongoDB. Importing ${jsonFiles.length} sprint file(s)...`);

  for (const file of jsonFiles) {
    const raw = await fs.readFile(path.join(sprintsDir, file), 'utf-8');
    const parsed = sprintImportSchema.parse(JSON.parse(raw));

    const sprintDoc = await Sprint.findOneAndUpdate(
      { code: parsed.code.toLowerCase() },
      {
        $set: {
          order: parsed.order,
          title: parsed.title,
          description: parsed.description,
          targetDurationMinutes: parsed.targetDurationMinutes,
          supportedLanguages: parsed.supportedLanguages,
          isActive: parsed.isActive,
          version: parsed.version,
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    for (const topic of parsed.topics) {
      await Topic.findOneAndUpdate(
        { sprintId: sprintDoc._id, code: topic.code.toLowerCase() },
        {
          $set: {
            order: topic.order,
            title: topic.title,
            learningObjectives: topic.learningObjectives,
            keyConcepts: topic.keyConcepts,
            practicalExpectations: topic.practicalExpectations,
            revisionResources: topic.revisionResources,
          },
        },
        { upsert: true, returnDocument: 'after', runValidators: true }
      );
    }

    console.log(`Imported sprint "${sprintDoc.title}" (${parsed.topics.length} topics).`);
  }

  await mongoose.disconnect();
  console.log('Sprint import complete.');
}

runImport().catch(async (err) => {
  console.error('Sprint import failed:', err instanceof Error ? err.message : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
