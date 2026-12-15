import crypto from 'node:crypto';
import path from 'node:path';
import yauzl from 'yauzl';

export const MAX_ZIP_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_TOTAL_UNCOMPRESSED_BYTES = 30 * 1024 * 1024; // 30 MB bomb guard
const MAX_ARCHIVE_ENTRIES = 1000;
const MAX_COMPRESSION_RATIO = 50;
const MAX_SINGLE_FILE_CHARS = 24_000;
const MAX_TOTAL_EXTRACTED_CHARS = 180_000;

const LANGUAGE_EXTENSIONS: Record<string, string[]> = {
  javascript: ['.js', '.mjs', '.cjs', '.jsx'],
  typescript: ['.ts', '.tsx', '.mts', '.cts'],
  python: ['.py'],
};

const ALWAYS_ALLOWED_TEXT_EXTENSIONS = new Set([
  '.json',
  '.md',
  '.yaml',
  '.yml',
  '.txt',
]);

const NESTED_ARCHIVE_EXTENSIONS = new Set([
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.7z',
  '.rar',
  '.bz2',
  '.xz',
]);

const IGNORED_DIRECTORIES = [
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
  'coverage/',
  '.next/',
  '.venv/',
  '__pycache__/',
];

const IGNORED_FILENAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '.ds_store',
  'thumbs.db',
]);

export class ZipValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipValidationError';
  }
}

export interface ExtractedSourceFile {
  path: string;
  sizeBytes: number;
  truncated: boolean;
  content: string;
}

export interface ZipInspectionResult {
  sha256: string;
  sizeBytes: number;
  projectTreeSummary: string[];
  analyzedFiles: ExtractedSourceFile[];
  skippedFiles: { path: string; reason: string }[];
}

function getAllowedExtensionsForLanguages(supportedLanguages: string[]): Set<string> {
  const allowed = new Set(ALWAYS_ALLOWED_TEXT_EXTENSIONS);
  for (const lang of supportedLanguages) {
    const exts = LANGUAGE_EXTENSIONS[lang.toLowerCase()];
    if (exts) {
      for (const ext of exts) allowed.add(ext);
    }
  }
  return allowed;
}

function validateZipMagicBytes(buffer: Buffer): void {
  if (buffer.length < 4) {
    throw new ZipValidationError('Uploaded file is empty or too small to be a valid ZIP archive.');
  }
  // Standard ZIP local file header PK\x03\x04 (or empty archive PK\x05\x06)
  const isLocalHeader =
    buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  if (!isLocalHeader) {
    throw new ZipValidationError('Invalid file signature. Only standard .zip archives are accepted.');
  }
}

function assertSafeEntryPath(rawName: string): string {
  if (!rawName || rawName.includes('\0')) {
    throw new ZipValidationError('Archive contains an invalid or null-byte filename.');
  }

  const normalized = rawName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new ZipValidationError(`Unsafe absolute path rejected in archive: ${rawName}`);
  }

  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '..')) {
    throw new ZipValidationError(`Path traversal ("..") rejected in archive: ${rawName}`);
  }

  return normalized;
}

function classifySkipReason(normalizedPath: string, allowedExts: Set<string>): string | null {
  const lower = normalizedPath.toLowerCase();

  for (const dir of IGNORED_DIRECTORIES) {
    if (lower.startsWith(dir) || lower.includes(`/${dir}`)) {
      return `Ignored build/dependency directory (${dir.slice(0, -1)})`;
    }
  }

  const base = path.posix.basename(lower);
  if (base === '.env' || (base.startsWith('.env.') && base !== '.env.example')) {
    return 'Skipped secret environment file (.env) for security';
  }
  if (base.endsWith('.pem') || base.endsWith('.key')) {
    return 'Skipped private key file for security';
  }
  if (IGNORED_FILENAMES.has(base)) {
    return 'Skipped lockfile/OS metadata';
  }

  const ext = path.posix.extname(lower);
  if (base === '.env.example') {
    return null;
  }
  if (!allowedExts.has(ext)) {
    return `Unsupported or non-source file extension (${ext || 'none'})`;
  }

  return null;
}

function scoreFilePriority(filePath: string): number {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('package.json')) return 100;
  if (
    lower.includes('server.') ||
    lower.includes('app.') ||
    lower.includes('index.') ||
    lower.includes('main.')
  ) {
    return 90;
  }
  if (
    lower.includes('/routes/') ||
    lower.includes('/controllers/') ||
    lower.includes('/models/') ||
    lower.includes('/middleware/') ||
    lower.includes('/services/') ||
    lower.includes('/validators/')
  ) {
    return 80;
  }
  if (lower.endsWith('.ts') || lower.endsWith('.js')) return 60;
  return 30;
}

function readEntryBufferBounded(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
  maxBytesRemaining: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zipfile.openReadStream(entry, (err, readStream) => {
      if (err || !readStream) {
        reject(err ?? new ZipValidationError(`Failed to read archive entry: ${entry.fileName}`));
        return;
      }

      const chunks: Buffer[] = [];
      let totalRead = 0;
      let aborted = false;

      readStream.on('data', (chunk: Buffer) => {
        totalRead += chunk.length;
        if (totalRead > maxBytesRemaining) {
          aborted = true;
          readStream.destroy();
          reject(
            new ZipValidationError(
              'Archive uncompressed payload exceeds the 30 MB security limit.'
            )
          );
          return;
        }
        chunks.push(chunk);
      });

      readStream.on('error', (streamErr) => {
        if (!aborted) reject(streamErr);
      });

      readStream.on('end', () => {
        if (!aborted) {
          resolve(Buffer.concat(chunks));
        }
      });
    });
  });
}

export async function inspectZipBufferSafely(
  buffer: Buffer,
  supportedLanguages: string[]
): Promise<ZipInspectionResult> {
  if (buffer.length > MAX_ZIP_UPLOAD_BYTES) {
    throw new ZipValidationError('ZIP archive exceeds the 10 MB maximum upload limit.');
  }

  validateZipMagicBytes(buffer);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const allowedExts = getAllowedExtensionsForLanguages(supportedLanguages);

  const zipfile = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zf) => {
      if (err || !zf) {
        reject(new ZipValidationError('Corrupted or unreadable ZIP archive.'));
        return;
      }
      resolve(zf);
    });
  });

  const projectTreeSummary: string[] = [];
  const skippedFiles: { path: string; reason: string }[] = [];
  const candidateFiles: ExtractedSourceFile[] = [];

  let entryCount = 0;
  let declaredUncompressedSum = 0;
  let actualInflatedSum = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      zipfile.on('error', (err) => {
        reject(new ZipValidationError(`Invalid ZIP structure: ${err.message}`));
      });

      zipfile.on('end', () => {
        resolve();
      });

      zipfile.on('entry', async (entry: yauzl.Entry) => {
        try {
          entryCount += 1;
          if (entryCount > MAX_ARCHIVE_ENTRIES) {
            throw new ZipValidationError(
              `Archive exceeds maximum allowed entry count (${MAX_ARCHIVE_ENTRIES}).`
            );
          }

          // Reject encrypted entries
          if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
            throw new ZipValidationError(
              `Encrypted archive entry rejected: ${entry.fileName}`
            );
          }

          // Reject Unix symlinks (mode 0120000)
          const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (unixMode === 0o120000) {
            throw new ZipValidationError(
              `Symbolic link rejected in archive: ${entry.fileName}`
            );
          }

          const normalizedPath = assertSafeEntryPath(entry.fileName);

          // Skip directory entries cleanly
          if (normalizedPath.endsWith('/')) {
            zipfile.readEntry();
            return;
          }

          const ext = path.posix.extname(normalizedPath.toLowerCase());
          if (NESTED_ARCHIVE_EXTENSIONS.has(ext)) {
            throw new ZipValidationError(
              `Nested archive files are not permitted: ${normalizedPath}`
            );
          }

          // Compression bomb header checks
          declaredUncompressedSum += entry.uncompressedSize;
          if (declaredUncompressedSum > MAX_TOTAL_UNCOMPRESSED_BYTES) {
            throw new ZipValidationError(
              'Archive uncompressed size exceeds the 30 MB security limit.'
            );
          }

          if (entry.uncompressedSize > 65_536) {
            if (entry.compressedSize === 0) {
              throw new ZipValidationError(
                `Suspicious compression header rejected: ${normalizedPath}`
              );
            }
            const ratio = entry.uncompressedSize / entry.compressedSize;
            if (ratio > MAX_COMPRESSION_RATIO) {
              throw new ZipValidationError(
                `Suspicious compression ratio (${Math.round(ratio)}:1) rejected: ${normalizedPath}`
              );
            }
          }

          const skipReason = classifySkipReason(normalizedPath, allowedExts);
          if (skipReason) {
            if (skippedFiles.length < 200) {
              skippedFiles.push({ path: normalizedPath, reason: skipReason });
            }
            zipfile.readEntry();
            return;
          }

          if (projectTreeSummary.length < 300) {
            projectTreeSummary.push(normalizedPath);
          }

          const remainingBudget = MAX_TOTAL_UNCOMPRESSED_BYTES - actualInflatedSum;
          const fileBuf = await readEntryBufferBounded(zipfile, entry, remainingBudget);
          actualInflatedSum += fileBuf.length;

          // Verify decoded buffer looks like UTF-8 text (reject binary disguised with .js/.ts extension)
          if (fileBuf.includes(0)) {
            skippedFiles.push({
              path: normalizedPath,
              reason: 'Skipped binary content inside text-named file',
            });
            zipfile.readEntry();
            return;
          }

          const rawText = fileBuf.toString('utf8');
          const truncated = rawText.length > MAX_SINGLE_FILE_CHARS;
          const content = truncated
            ? `${rawText.slice(0, MAX_SINGLE_FILE_CHARS)}\n/* [TRUNCATED FOR CONTEXT LIMIT] */`
            : rawText;

          candidateFiles.push({
            path: normalizedPath,
            sizeBytes: fileBuf.length,
            truncated,
            content,
          });

          zipfile.readEntry();
        } catch (err) {
          reject(err);
        }
      });

      zipfile.readEntry();
    });
  } finally {
    zipfile.close();
  }

  if (candidateFiles.length === 0) {
    throw new ZipValidationError(
      'No inspectable source files matched the sprint language rules after filtering ignored directories.'
    );
  }

  // Prioritize core backend architecture files within Gemini context budget
  candidateFiles.sort((a, b) => scoreFilePriority(b.path) - scoreFilePriority(a.path));

  const analyzedFiles: ExtractedSourceFile[] = [];
  let charBudget = 0;

  for (const file of candidateFiles) {
    if (charBudget >= MAX_TOTAL_EXTRACTED_CHARS) {
      skippedFiles.push({
        path: file.path,
        reason: 'Skipped due to static analysis context size cap',
      });
      continue;
    }

    const available = MAX_TOTAL_EXTRACTED_CHARS - charBudget;
    if (file.content.length <= available) {
      analyzedFiles.push(file);
      charBudget += file.content.length;
    } else {
      analyzedFiles.push({
        ...file,
        truncated: true,
        content: `${file.content.slice(0, available)}\n/* [TRUNCATED DUE TO TOTAL CONTEXT CAP] */`,
      });
      charBudget = MAX_TOTAL_EXTRACTED_CHARS;
    }
  }

  return {
    sha256,
    sizeBytes: buffer.length,
    projectTreeSummary,
    analyzedFiles,
    skippedFiles,
  };
}
