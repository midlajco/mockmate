import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  ShieldAlert,
  Trash2,
  Upload,
  UploadCloud,
} from 'lucide-react';
import { ApiError, submitPracticalGitRepo, uploadPracticalZip } from '../api/client';
import type { AssessmentStateResponse } from '../types/api';

const MAX_BYTES = 10 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function ZipUploadPanel({
  assessmentId,
  supportedLanguages,
  latestSubmission,
  onUploaded,
  onOutagePaused,
}: {
  assessmentId: string;
  supportedLanguages: string[];
  latestSubmission: AssessmentStateResponse['submissions'][number] | null;
  onUploaded: (nextState: AssessmentStateResponse) => void;
  onOutagePaused: (message: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [repoUrl, setRepoUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGitRepoSubmit() {
    if (!repoUrl.trim()) {
      setError('Please enter a public GitHub repository URL.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const next = await submitPracticalGitRepo(assessmentId, repoUrl.trim());
      onUploaded(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GEMINI_UNAVAILABLE_PAUSED') {
        onOutagePaused(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Git repository analysis failed.');
    } finally {
      setUploading(false);
    }
  }

  function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    setError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError('Only .zip files are allowed.');
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Selected ZIP file exceeds the 10 MB maximum upload limit.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  }

  async function handleUpload() {
    if (!selectedFile) return;
    setUploading(true);
    setError(null);
    try {
      const next = await uploadPracticalZip(assessmentId, selectedFile);
      setSelectedFile(null);
      onUploaded(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GEMINI_OUTAGE_PAUSED') {
        onOutagePaused(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'ZIP upload failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && (
        <div className="alert alert-err" role="alert">
          <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Upload Dropzone */}
      {!latestSubmission && (
        <div className="zip-dropzone">
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 12,
              background: '#ffffff',
              border: '1px solid var(--border)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-primary)',
            }}
          >
            <Upload size={22} />
          </div>

          <div>
            <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
              Upload your project (ZIP)
            </div>
            <div className="muted" style={{ fontSize: '0.8rem', marginTop: 4 }}>
              Max file size: 10 MB • .zip only ({supportedLanguages.join(', ')})
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,application/zip"
            onChange={handleFileSelect}
            disabled={uploading}
            style={{ display: 'none' }}
            aria-label="Upload project ZIP archive"
          />

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              style={{ padding: '9px 20px' }}
            >
              Choose File
            </button>

            {selectedFile && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleUpload}
                disabled={uploading}
                style={{ padding: '9px 20px' }}
              >
                <UploadCloud size={15} />
                {uploading ? 'Analyzing ZIP...' : 'Upload & Analyze'}
              </button>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              marginTop: 12,
              paddingTop: 12,
              borderTop: '1px solid var(--border)',
              width: '100%',
            }}
          >
            <input
              type="url"
              className="input"
              placeholder="Or paste public GitHub repo URL (e.g. https://github.com/user/repo)"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              disabled={uploading}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleGitRepoSubmit}
              disabled={uploading || !repoUrl.trim()}
              style={{ whiteSpace: 'nowrap' }}
            >
              {uploading ? 'Fetching...' : 'Analyze Repo'}
            </button>
          </div>
        </div>
      )}

      {/* Selected File Pending Upload Row */}
      {!latestSubmission && selectedFile && (
        <div className="zip-file-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <FileArchive size={18} color="#65a30d" />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 600,
                  fontSize: '0.88rem',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {selectedFile.name}
              </div>
              <div className="muted" style={{ fontSize: '0.78rem' }}>
                {formatFileSize(selectedFile.size)}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            style={{ width: 30, height: 30 }}
            onClick={() => {
              setSelectedFile(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
            disabled={uploading}
            aria-label="Remove selected file"
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}

      {/* Uploaded & Analyzed Submission Card */}
      {latestSubmission && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="zip-file-row" style={{ borderColor: 'var(--lime-border)', background: 'var(--lime-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <CheckCircle2 size={20} color="#65a30d" style={{ flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                  {latestSubmission.originalFilename}
                </div>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  {formatFileSize(latestSubmission.sizeBytes)} ·{' '}
                  {latestSubmission.analyzedFiles.length} file(s) inspected statically
                </div>
              </div>
            </div>
            <span className="pill ok" style={{ fontSize: '0.72rem' }}>
              Inspected
            </span>
          </div>

          {latestSubmission.staticAnalysisFindings && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.82rem' }}>
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '12px 14px',
                  background: 'var(--bg-muted)',
                }}
              >
                <strong style={{ display: 'block', marginBottom: 4 }}>
                  Confirmed Static Findings
                </strong>
                <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)' }}>
                  {latestSubmission.staticAnalysisFindings.confirmed.slice(0, 4).map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>

              {latestSubmission.staticAnalysisFindings.inferredOrUncertain.length > 0 && (
                <div className="alert alert-warn" style={{ fontSize: '0.8rem' }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Unverified Without Execution:</strong>{' '}
                    {latestSubmission.staticAnalysisFindings.inferredOrUncertain[0]}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
