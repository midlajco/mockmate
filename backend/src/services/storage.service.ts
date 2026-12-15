import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getEnv } from '../config/env.js';

function sanitizeKey(objectKey: string): string {
  const normalized = objectKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
    throw new Error('Invalid storage object key.');
  }
  return normalized;
}

function getLocalRoot(): string {
  const env = getEnv();
  const dir = env.LOCAL_STORAGE_DIR || '.storage';
  if (process.env.VERCEL && !path.isAbsolute(dir)) {
    return path.join(os.tmpdir(), dir);
  }
  return path.resolve(process.cwd(), dir);
}

function resolveSafeLocalPath(objectKey: string): string {
  const root = getLocalRoot();
  const safeKey = sanitizeKey(objectKey);
  const fullPath = path.resolve(root, safeKey);
  if (!fullPath.startsWith(`${root}${path.sep}`)) {
    throw new Error('Unsafe storage path rejected.');
  }
  return fullPath;
}

function getR2Client(): { client: S3Client; bucket: string } {
  const env = getEnv();
  if (
    !env.R2_ACCOUNT_ID ||
    !env.R2_ACCESS_KEY_ID ||
    !env.R2_SECRET_ACCESS_KEY ||
    !env.R2_BUCKET_NAME
  ) {
    throw new Error('Cloudflare R2 credentials are not fully configured.');
  }

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });

  return { client, bucket: env.R2_BUCKET_NAME };
}

export async function putPrivateObject(
  objectKey: string,
  data: Buffer,
  contentType: string
): Promise<void> {
  const env = getEnv();
  const safeKey = sanitizeKey(objectKey);

  if (env.STORAGE_PROVIDER === 'local') {
    const dest = resolveSafeLocalPath(safeKey);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, data);
    return;
  }

  const { client, bucket } = getR2Client();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: safeKey,
      Body: data,
      ContentType: contentType,
    })
  );
}

export async function getPrivateObject(objectKey: string): Promise<Buffer> {
  const env = getEnv();
  const safeKey = sanitizeKey(objectKey);

  if (env.STORAGE_PROVIDER === 'local') {
    const dest = resolveSafeLocalPath(safeKey);
    return fs.readFile(dest);
  }

  const { client, bucket } = getR2Client();
  const result = await client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: safeKey,
    })
  );

  if (!result.Body) {
    throw new Error('Empty object body returned from R2.');
  }

  const bytes = await result.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function deletePrivateObject(objectKey: string): Promise<void> {
  const env = getEnv();
  const safeKey = sanitizeKey(objectKey);

  if (env.STORAGE_PROVIDER === 'local') {
    const dest = resolveSafeLocalPath(safeKey);
    await fs.rm(dest, { force: true });
    return;
  }

  const { client, bucket } = getR2Client();
  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: safeKey,
    })
  );
}
