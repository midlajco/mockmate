import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Code2,
  Download,
  FileJson,
  KeyRound,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  ApiError,
  createDeveloperSprint,
  deleteDeveloperTopic,
  fetchDeveloperSprints,
  getCachedDeveloperSprints,
  importDeveloperSprintJson,
  lockDeveloperMode,
  selectDeveloperSprint,
  unlockDeveloperMode,
  uploadDeveloperTopics,
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import type {
  DeveloperSprintsResponse,
  DeveloperTopicUploadInput,
  ImportSprintJsonPayload,
} from '../types/api';

type ParsedJsonPreview =
  | {
      kind: 'sprint';
      sprint: ImportSprintJsonPayload['sprint'];
      topicsCount: number;
    }
  | {
      kind: 'topics';
      topics: DeveloperTopicUploadInput[];
      topicsCount: number;
    };

const SAMPLE_SPRINT_JSON = JSON.stringify(
  {
    code: 'react-typescript-state',
    order: 2,
    title: 'REACT + TYPESCRIPT + STATE',
    description:
      'Frontend engineering assessment covering React rendering lifecycle, TypeScript strict typing, hooks, state management, and API data fetching.',
    targetDurationMinutes: 70,
    supportedLanguages: ['typescript', 'javascript'],
    isActive: true,
    version: 1,
    topics: [
      {
        order: 1,
        code: 'react-rendering-and-hooks',
        title: 'React Rendering, Hooks & State Boundaries',
        learningObjectives: [
          'Explain reconciliation, key stability, and derived state vs effect anti-patterns.',
          'Type component props, refs, and custom hooks safely in strict TypeScript.',
        ],
        keyConcepts: [
          'useState vs useReducer',
          'useEffect cleanup and dependency arrays',
          'Controlled vs uncontrolled inputs',
        ],
        practicalExpectations: [
          'Avoid redundant state synchronization inside useEffect.',
          'Handle loading, error, and empty UI states cleanly.',
        ],
      },
    ],
  },
  null,
  2
);

function parseLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);
}

function normalizeTopicArray(rawItems: unknown[]): DeveloperTopicUploadInput[] {
  return rawItems.map((item, idx) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error(`Topic item #${idx + 1} must be an object.`);
    }
    const obj = item as Record<string, unknown>;
    if (typeof obj.title !== 'string' || obj.title.trim().length < 2) {
      throw new Error(`Topic item #${idx + 1} is missing a valid "title".`);
    }
    return {
      order: typeof obj.order === 'number' ? obj.order : undefined,
      code: typeof obj.code === 'string' ? obj.code : undefined,
      title: obj.title.trim(),
      learningObjectives: Array.isArray(obj.learningObjectives)
        ? obj.learningObjectives.filter((v): v is string => typeof v === 'string')
        : [],
      keyConcepts: Array.isArray(obj.keyConcepts)
        ? obj.keyConcepts.filter((v): v is string => typeof v === 'string')
        : [],
      practicalExpectations: Array.isArray(obj.practicalExpectations)
        ? obj.practicalExpectations.filter((v): v is string => typeof v === 'string')
        : [],
      revisionResources: Array.isArray(obj.revisionResources)
        ? (obj.revisionResources as DeveloperTopicUploadInput['revisionResources'])
        : [],
    };
  });
}

function parseUploadedJson(rawText: string): ParsedJsonPreview {
  const parsed = JSON.parse(rawText) as unknown;

  if (Array.isArray(parsed)) {
    const topics = normalizeTopicArray(parsed);
    if (topics.length === 0) throw new Error('JSON array contains no topics.');
    return { kind: 'topics', topics, topicsCount: topics.length };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('JSON must be a topic object, an array of topics, or a sprint JSON object.');
  }

  const obj = parsed as Record<string, unknown>;

  if (
    typeof obj.code === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.description === 'string' &&
    Array.isArray(obj.topics)
  ) {
    const topics = normalizeTopicArray(obj.topics);
    if (topics.length === 0) throw new Error('Sprint JSON must include at least one topic.');
    return {
      kind: 'sprint',
      topicsCount: topics.length,
      sprint: {
        code: obj.code,
        order: typeof obj.order === 'number' ? obj.order : undefined,
        title: obj.title,
        description: obj.description,
        targetDurationMinutes:
          typeof obj.targetDurationMinutes === 'number' ? obj.targetDurationMinutes : 70,
        supportedLanguages: Array.isArray(obj.supportedLanguages)
          ? obj.supportedLanguages.filter((v): v is string => typeof v === 'string')
          : ['javascript', 'typescript'],
        isActive: typeof obj.isActive === 'boolean' ? obj.isActive : true,
        version: typeof obj.version === 'number' ? obj.version : 1,
        topics,
      },
    };
  }

  if (Array.isArray(obj.topics)) {
    const topics = normalizeTopicArray(obj.topics);
    if (topics.length === 0) throw new Error('The "topics" array is empty.');
    return { kind: 'topics', topics, topicsCount: topics.length };
  }

  if (typeof obj.title === 'string') {
    const topics = normalizeTopicArray([obj]);
    return { kind: 'topics', topics, topicsCount: 1 };
  }

  throw new Error(
    'Unrecognized JSON format. Expected either a Sprint JSON ({ code, title, description, topics }), { topics: [...] }, an array of topics, or a single topic object.'
  );
}

export function DeveloperPage() {
  const { user, refreshSession, clearLocalSession } = useAuth();
  const isDeveloper = Boolean(user?.isDeveloper);

  const [accessKey, setAccessKey] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [data, setData] = useState<DeveloperSprintsResponse | null>(() =>
    getCachedDeveloperSprints()
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Sprint selection state
  const [selectedSprintId, setSelectedSprintId] = useState('');
  const [resetProgressOnSwitch, setResetProgressOnSwitch] = useState(true);
  const [switchingSprint, setSwitchingSprint] = useState(false);

  // Create new sprint modal/drawer
  const [showCreateSprint, setShowCreateSprint] = useState(false);
  const [newSprintCode, setNewSprintCode] = useState('');
  const [newSprintTitle, setNewSprintTitle] = useState('');
  const [newSprintOrder, setNewSprintOrder] = useState('');
  const [newSprintDescription, setNewSprintDescription] = useState('');
  const [newSprintLanguages, setNewSprintLanguages] = useState('javascript, typescript');
  const [newSprintDuration, setNewSprintDuration] = useState('70');
  const [creatingSprint, setCreatingSprint] = useState(false);

  // Topic upload mode tabs
  const [uploadTab, setUploadTab] = useState<'json' | 'form'>('json');
  const [uploadMode, setUploadMode] = useState<'upsert' | 'replace'>('upsert');
  const [selectAfterImport, setSelectAfterImport] = useState(true);
  const [jsonText, setJsonText] = useState('');
  const [uploadingTopics, setUploadingTopics] = useState(false);

  // Single topic form
  const [topicOrder, setTopicOrder] = useState('');
  const [topicCode, setTopicCode] = useState('');
  const [topicTitle, setTopicTitle] = useState('');
  const [topicObjectives, setTopicObjectives] = useState('');
  const [topicConcepts, setTopicConcepts] = useState('');
  const [topicExpectations, setTopicExpectations] = useState('');
  const [topicRevTitle, setTopicRevTitle] = useState('');
  const [topicRevSummary, setTopicRevSummary] = useState('');

  const [deletingTopicId, setDeletingTopicId] = useState<string | null>(null);

  const loadDeveloperData = useCallback(
    async (force = false) => {
      if (!isDeveloper) return;
      if (!getCachedDeveloperSprints() || force) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetchDeveloperSprints(force);
        setData(res);
        setSelectedSprintId((prev) =>
          prev && res.sprints.some((s) => s.id === prev) ? prev : res.currentSprintId
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearLocalSession();
          return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load developer sprint data.');
      } finally {
        setLoading(false);
      }
    },
    [clearLocalSession, isDeveloper]
  );

  useEffect(() => {
    void loadDeveloperData();
  }, [loadDeveloperData]);

  const selectedSprint = useMemo(() => {
    if (!data) return null;
    return (
      data.sprints.find((s) => s.id === selectedSprintId) ??
      data.sprints.find((s) => s.id === data.currentSprintId) ??
      data.sprints[0] ??
      null
    );
  }, [data, selectedSprintId]);

  const jsonPreview = useMemo<{
    parsed: ParsedJsonPreview | null;
    error: string | null;
  }>(() => {
    if (!jsonText.trim()) return { parsed: null, error: null };
    try {
      return { parsed: parseUploadedJson(jsonText), error: null };
    } catch (err) {
      return {
        parsed: null,
        error: err instanceof Error ? err.message : 'Invalid JSON syntax.',
      };
    }
  }, [jsonText]);

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setUnlocking(true);
    try {
      await unlockDeveloperMode(accessKey);
      await refreshSession();
      setAccessKey('');
      setSuccess('Developer mode unlocked for this session.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify developer access key.');
    } finally {
      setUnlocking(false);
    }
  }

  async function handleLock() {
    setError(null);
    setSuccess(null);
    try {
      await lockDeveloperMode();
      await refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to lock developer session.');
    }
  }

  async function handleSwitchSprint(targetSprintId = selectedSprintId) {
    if (!targetSprintId) return;
    setSwitchingSprint(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await selectDeveloperSprint(targetSprintId, resetProgressOnSwitch);
      await Promise.all([loadDeveloperData(true), refreshSession()]);
      setSuccess(
        `Switched active sprint to Sprint ${String(res.sprintOrder).padStart(2, '0')}: ${res.sprintTitle} (${res.topicCount} topics).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch sprint.');
    } finally {
      setSwitchingSprint(false);
    }
  }

  async function handleCreateSprint(e: FormEvent) {
    e.preventDefault();
    setCreatingSprint(true);
    setError(null);
    setSuccess(null);
    try {
      const parsedOrder = newSprintOrder.trim() ? Number(newSprintOrder.trim()) : undefined;
      const parsedDuration = newSprintDuration.trim()
        ? Number(newSprintDuration.trim())
        : 70;
      const languages = newSprintLanguages
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      const { sprint } = await createDeveloperSprint({
        code: newSprintCode,
        order: parsedOrder,
        title: newSprintTitle,
        description: newSprintDescription,
        targetDurationMinutes: parsedDuration,
        supportedLanguages: languages.length > 0 ? languages : ['javascript', 'typescript'],
        isActive: true,
      });

      await loadDeveloperData(true);
      setSelectedSprintId(sprint.id);
      setShowCreateSprint(false);
      setNewSprintCode('');
      setNewSprintTitle('');
      setNewSprintOrder('');
      setNewSprintDescription('');
      setSuccess(
        `Created Sprint ${String(sprint.order).padStart(2, '0')}: ${sprint.title}. Now upload topics for it below.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create sprint.');
    } finally {
      setCreatingSprint(false);
    }
  }

  function handleJsonFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setJsonText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function handleJsonUploadSubmit(targetMode: 'auto' | 'topics_only' = 'auto') {
    if (!jsonPreview.parsed) {
      setError(jsonPreview.error ?? 'Paste or choose a valid JSON file first.');
      return;
    }

    setUploadingTopics(true);
    setError(null);
    setSuccess(null);

    try {
      if (jsonPreview.parsed.kind === 'sprint' && targetMode === 'auto') {
        const res = await importDeveloperSprintJson({
          sprint: jsonPreview.parsed.sprint,
          mode: uploadMode,
          selectAfterImport,
          resetProgress: resetProgressOnSwitch,
        });
        await Promise.all([loadDeveloperData(true), refreshSession()]);
        setSelectedSprintId(res.sprintId);
        setSuccess(
          `Imported sprint "${res.sprintTitle}" with ${res.uploadedCount} topic(s) (${res.totalSprintTopics} total).`
        );
      } else {
        if (!selectedSprint) {
          throw new Error('Select a target sprint first.');
        }
        const topics =
          jsonPreview.parsed.kind === 'sprint'
            ? jsonPreview.parsed.sprint.topics
            : jsonPreview.parsed.topics;

        const res = await uploadDeveloperTopics(selectedSprint.id, uploadMode, topics);
        await loadDeveloperData(true);
        setSuccess(
          `Uploaded ${res.uploadedCount} topic(s) to "${res.sprintTitle}" (${res.totalSprintTopics} total topics).`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload topics.');
    } finally {
      setUploadingTopics(false);
    }
  }

  async function handleSingleTopicSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedSprint) {
      setError('Select a sprint first.');
      return;
    }
    setUploadingTopics(true);
    setError(null);
    setSuccess(null);

    try {
      const parsedOrder = topicOrder.trim() ? Number(topicOrder.trim()) : undefined;
      const revResources =
        topicRevTitle.trim() && topicRevSummary.trim()
          ? [
              {
                title: topicRevTitle.trim(),
                summary: topicRevSummary.trim(),
                focusPoints: parseLines(topicConcepts).slice(0, 4),
              },
            ]
          : undefined;

      const res = await uploadDeveloperTopics(selectedSprint.id, 'upsert', [
        {
          order: parsedOrder,
          code: topicCode.trim() || undefined,
          title: topicTitle.trim(),
          learningObjectives: parseLines(topicObjectives),
          keyConcepts: parseLines(topicConcepts),
          practicalExpectations: parseLines(topicExpectations),
          revisionResources: revResources,
        },
      ]);

      await loadDeveloperData(true);
      setTopicOrder('');
      setTopicCode('');
      setTopicTitle('');
      setTopicObjectives('');
      setTopicConcepts('');
      setTopicExpectations('');
      setTopicRevTitle('');
      setTopicRevSummary('');
      setSuccess(
        `Saved topic to "${res.sprintTitle}" (${res.totalSprintTopics} total topics).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add topic.');
    } finally {
      setUploadingTopics(false);
    }
  }

  async function handleDeleteTopic(topicId: string, title: string) {
    if (!window.confirm(`Delete topic "${title}" from this sprint?`)) {
      return;
    }
    setDeletingTopicId(topicId);
    setError(null);
    setSuccess(null);
    try {
      const res = await deleteDeveloperTopic(topicId);
      await loadDeveloperData(true);
      setSuccess(`Deleted topic "${res.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete topic.');
    } finally {
      setDeletingTopicId(null);
    }
  }

  function handleExportSelectedSprint() {
    if (!selectedSprint) return;
    const payload = {
      code: selectedSprint.code,
      order: selectedSprint.order,
      title: selectedSprint.title,
      description: selectedSprint.description,
      targetDurationMinutes: selectedSprint.targetDurationMinutes,
      supportedLanguages: selectedSprint.supportedLanguages,
      isActive: selectedSprint.isActive,
      version: selectedSprint.version,
      topics: selectedSprint.topics.map((t) => ({
        order: t.order,
        code: t.code,
        title: t.title,
        learningObjectives: t.learningObjectives,
        keyConcepts: t.keyConcepts,
        practicalExpectations: t.practicalExpectations,
        revisionResources: t.revisionResources,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sprint-${String(selectedSprint.order).padStart(2, '0')}-${selectedSprint.code}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!isDeveloper) {
    return (
      <main className="page-wrap">
        <header className="page-header-bar">
          <div className="page-back-title">
            <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
              <ArrowLeft size={16} />
            </Link>
            <span>Developer Console</span>
          </div>
          <span className="pill warn">
            <Lock size={13} /> Developer Only
          </span>
        </header>

        <section className="card" style={{ maxWidth: 520 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <Code2 size={20} color="var(--cobalt)" />
            <h1 className="section-title" style={{ margin: 0 }}>
              Unlock Developer Controls
            </h1>
          </div>
          <p className="muted" style={{ marginTop: 0, lineHeight: 1.55 }}>
            Sprint switching and topic uploads are restricted to authorized developers. Enter your
            server-configured Developer Access Key or sign in with a developer Bridgeon account.
          </p>

          {error && (
            <div className="alert alert-err" style={{ marginBottom: 14 }}>
              <ShieldAlert size={16} />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="alert alert-ok" style={{ marginBottom: 14 }}>
              <CheckCircle2 size={16} />
              <span>{success}</span>
            </div>
          )}

          <form onSubmit={handleUnlock}>
            <div className="form-field">
              <label htmlFor="devAccessKey" className="form-label">
                Developer Access Key
              </label>
              <div className="input-wrap">
                <span className="input-icon-left">
                  <KeyRound size={16} />
                </span>
                <input
                  id="devAccessKey"
                  type="password"
                  className="input has-left-icon"
                  placeholder="Enter DEVELOPER_ACCESS_KEY"
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                  disabled={unlocking}
                  required
                />
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={unlocking || !accessKey.trim()}>
              {unlocking ? 'Verifying...' : 'Unlock Developer Mode'}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="page-wrap">
      <header className="page-header-bar">
        <div className="page-back-title">
          <Link to="/dashboard" className="back-icon-link" aria-label="Back to Dashboard">
            <ArrowLeft size={16} />
          </Link>
          <span>Developer Console</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="pill ok">
            <Code2 size={13} />
            {user?.role === 'developer' ? 'Developer Role' : 'Session Unlocked'} ({user?.bridgeonId})
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadDeveloperData(true)}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : undefined} />
            Refresh
          </button>
          {user?.role !== 'developer' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleLock}>
              <Lock size={14} />
              Lock Mode
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="alert alert-err" role="alert">
          <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-ok" role="status">
          <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{success}</span>
        </div>
      )}

      {/* 1. Choose Sprint */}
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Layers size={18} color="var(--cobalt)" />
              Choose Active Sprint
            </h2>
            <p className="muted" style={{ margin: 0 }}>
              Switch the assigned sprint for your testing session or create a new sprint.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowCreateSprint((prev) => !prev)}
          >
            <Plus size={14} />
            {showCreateSprint ? 'Close New Sprint Form' : 'New Sprint'}
          </button>
        </div>

        {showCreateSprint && (
          <form
            onSubmit={handleCreateSprint}
            style={{
              background: 'var(--bg-muted)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: 18,
            }}
          >
            <h3 style={{ margin: '0 0 12px', fontSize: '0.96rem', fontWeight: 700 }}>
              Create New Sprint
            </h3>
            <div className="grid-2">
              <div className="form-field">
                <label className="form-label" htmlFor="newSprintTitle">
                  Sprint Title
                </label>
                <input
                  id="newSprintTitle"
                  type="text"
                  className="input"
                  placeholder="REACT + TYPESCRIPT + STATE"
                  value={newSprintTitle}
                  onChange={(e) => setNewSprintTitle(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="newSprintCode">
                  Sprint Code (slug)
                </label>
                <input
                  id="newSprintCode"
                  type="text"
                  className="input"
                  placeholder="react-typescript-state"
                  value={newSprintCode}
                  onChange={(e) => setNewSprintCode(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="newSprintOrder">
                  Order (optional — auto next if blank)
                </label>
                <input
                  id="newSprintOrder"
                  type="number"
                  min={1}
                  className="input"
                  placeholder="2"
                  value={newSprintOrder}
                  onChange={(e) => setNewSprintOrder(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="newSprintLangs">
                  Supported Languages (comma separated)
                </label>
                <input
                  id="newSprintLangs"
                  type="text"
                  className="input"
                  value={newSprintLanguages}
                  onChange={(e) => setNewSprintLanguages(e.target.value)}
                />
              </div>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="newSprintDesc">
                Description
              </label>
              <textarea
                id="newSprintDesc"
                className="input"
                rows={2}
                placeholder="Core learning outcomes and practical focus for this sprint..."
                value={newSprintDescription}
                onChange={(e) => setNewSprintDescription(e.target.value)}
                required
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ width: 160 }}>
                <label className="form-label" htmlFor="newSprintDuration" style={{ display: 'block', marginBottom: 4 }}>
                  Duration (min)
                </label>
                <input
                  id="newSprintDuration"
                  type="number"
                  min={15}
                  max={300}
                  className="input"
                  value={newSprintDuration}
                  onChange={(e) => setNewSprintDuration(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ marginTop: 18 }}
                disabled={creatingSprint}
              >
                {creatingSprint ? 'Creating...' : 'Create Sprint'}
              </button>
            </div>
          </form>
        )}

        {loading && !data ? (
          <p className="muted">Loading sprints...</p>
        ) : data ? (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: 12,
              }}
            >
              {data.sprints.map((sprint) => {
                const isActiveStudentSprint = sprint.id === data.currentSprintId;
                const isSelected = sprint.id === selectedSprint?.id;
                return (
                  <div
                    key={sprint.id}
                    onClick={() => setSelectedSprintId(sprint.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedSprintId(sprint.id);
                      }
                    }}
                    style={{
                      textAlign: 'left',
                      cursor: 'pointer',
                      border: isSelected ? '2px solid var(--cobalt)' : '1px solid var(--border)',
                      background: isSelected ? 'var(--bg-card)' : 'var(--bg-page)',
                      borderRadius: 'var(--radius-md)',
                      padding: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      transition: 'border-color 0.2s ease, background-color 0.2s ease',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span className="eyebrow">
                        Sprint {String(sprint.order).padStart(2, '0')} · {sprint.code}
                      </span>
                      {isActiveStudentSprint && <span className="pill ok">Active Sprint</span>}
                    </div>
                    <strong style={{ fontSize: '0.96rem' }}>{sprint.title}</strong>
                    <span className="muted" style={{ fontSize: '0.82rem', lineHeight: 1.45 }}>
                      {sprint.description}
                    </span>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      <span className="pill info">{sprint.topicsCount} topics</span>
                      <span className="pill info">{sprint.targetDurationMinutes} min</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                paddingTop: 6,
                borderTop: '1px solid var(--border-light)',
              }}
            >
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={resetProgressOnSwitch}
                  onChange={(e) => setResetProgressOnSwitch(e.target.checked)}
                />
                <span>
                  Reset attempt count &amp; close unfinished attempts from previous sprints when
                  switching
                </span>
              </label>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {selectedSprint && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleExportSelectedSprint}
                  >
                    <Download size={14} />
                    Export Sprint JSON
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={switchingSprint || !selectedSprint}
                  onClick={() => void handleSwitchSprint(selectedSprint?.id)}
                >
                  {switchingSprint
                    ? 'Switching...'
                    : selectedSprint?.id === data.currentSprintId
                      ? 'Re-apply / Reset Current Sprint'
                      : `Use Sprint ${selectedSprint ? String(selectedSprint.order).padStart(2, '0') : ''}`}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* 2. Upload Topics */}
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Upload size={18} color="var(--cobalt)" />
              Upload Topics
              {selectedSprint
                ? ` — Sprint ${String(selectedSprint.order).padStart(2, '0')}: ${selectedSprint.title}`
                : ''}
            </h2>
            <p className="muted" style={{ margin: 0 }}>
              Import a sprint/topics JSON file or add topics manually to the selected sprint.
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`btn btn-sm ${uploadTab === 'json' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setUploadTab('json')}
            >
              <FileJson size={14} />
              JSON Upload
            </button>
            <button
              type="button"
              className={`btn btn-sm ${uploadTab === 'form' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setUploadTab('form')}
            >
              <Plus size={14} />
              Single Topic Form
            </button>
          </div>
        </div>

        {uploadTab === 'json' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} />
                Choose `.json` File
                <input
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={handleJsonFileChange}
                />
              </label>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setJsonText(SAMPLE_SPRINT_JSON)}
              >
                Load Sample Sprint JSON
              </button>

              <select
                className="input"
                style={{ width: 'auto', padding: '7px 12px', fontSize: '0.82rem' }}
                value={uploadMode}
                onChange={(e) => setUploadMode(e.target.value as 'upsert' | 'replace')}
                aria-label="Topic upload mode"
              >
                <option value="upsert">Merge / Upsert by topic code</option>
                <option value="replace">Replace all existing topics in sprint</option>
              </select>
            </div>

            <textarea
              className="input"
              rows={11}
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.8rem' }}
              placeholder='Paste Sprint JSON ({ code, title, description, topics: [...] }) or Topic Array ([{ order, code, title, learningObjectives, keyConcepts, practicalExpectations }])'
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
            />

            {jsonPreview.error && (
              <div className="alert alert-err">
                <ShieldAlert size={16} />
                <span>{jsonPreview.error}</span>
              </div>
            )}

            {jsonPreview.parsed && (
              <div className="alert alert-info" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div>
                  {jsonPreview.parsed.kind === 'sprint' ? (
                    <span>
                      Detected <strong>Full Sprint JSON</strong>: "{jsonPreview.parsed.sprint.title}"
                      with <strong>{jsonPreview.parsed.topicsCount} topic(s)</strong>.
                    </span>
                  ) : (
                    <span>
                      Detected <strong>{jsonPreview.parsed.topicsCount} topic(s)</strong> ready for{' '}
                      <strong>{selectedSprint?.title ?? 'selected sprint'}</strong>.
                    </span>
                  )}
                </div>
                {jsonPreview.parsed.kind === 'sprint' && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={selectAfterImport}
                      onChange={(e) => setSelectAfterImport(e.target.checked)}
                    />
                    <span>Switch to imported sprint immediately</span>
                  </label>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {jsonPreview.parsed?.kind === 'sprint' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={uploadingTopics}
                    onClick={() => void handleJsonUploadSubmit('auto')}
                  >
                    {uploadingTopics ? 'Importing...' : 'Import Sprint + Topics'}
                  </button>
                  {selectedSprint && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={uploadingTopics}
                      onClick={() => void handleJsonUploadSubmit('topics_only')}
                    >
                      Upload Topics Only into {selectedSprint.title}
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={uploadingTopics || !jsonPreview.parsed || !selectedSprint}
                  onClick={() => void handleJsonUploadSubmit('topics_only')}
                >
                  {uploadingTopics ? 'Uploading...' : 'Upload Topics to Selected Sprint'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSingleTopicSubmit}>
            <div className="grid-2">
              <div className="form-field">
                <label className="form-label" htmlFor="topicTitle">
                  Topic Title
                </label>
                <input
                  id="topicTitle"
                  type="text"
                  className="input"
                  placeholder="PostgreSQL Indexing & Query Optimization"
                  value={topicTitle}
                  onChange={(e) => setTopicTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid-2" style={{ gap: 12 }}>
                <div className="form-field">
                  <label className="form-label" htmlFor="topicCode">
                    Topic Code (optional slug)
                  </label>
                  <input
                    id="topicCode"
                    type="text"
                    className="input"
                    placeholder="postgres-indexing"
                    value={topicCode}
                    onChange={(e) => setTopicCode(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="topicOrder">
                    Order (auto if blank)
                  </label>
                  <input
                    id="topicOrder"
                    type="number"
                    min={1}
                    className="input"
                    placeholder={String((selectedSprint?.topicsCount ?? 0) + 1)}
                    value={topicOrder}
                    onChange={(e) => setTopicOrder(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="grid-2">
              <div className="form-field">
                <label className="form-label" htmlFor="topicObjectives">
                  Learning Objectives (one per line)
                </label>
                <textarea
                  id="topicObjectives"
                  className="input"
                  rows={4}
                  placeholder="Explain B-tree vs GIN indexes&#10;Analyze EXPLAIN ANALYZE output"
                  value={topicObjectives}
                  onChange={(e) => setTopicObjectives(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="topicConcepts">
                  Key Concepts (one per line)
                </label>
                <textarea
                  id="topicConcepts"
                  className="input"
                  rows={4}
                  placeholder="Composite index column ordering&#10;Sequential scan vs index scan"
                  value={topicConcepts}
                  onChange={(e) => setTopicConcepts(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="form-field">
                <label className="form-label" htmlFor="topicExpectations">
                  Practical Expectations (one per line)
                </label>
                <textarea
                  id="topicExpectations"
                  className="input"
                  rows={3}
                  placeholder="Add indexes for filter + sort queries"
                  value={topicExpectations}
                  onChange={(e) => setTopicExpectations(e.target.value)}
                />
              </div>
              <div>
                <div className="form-field">
                  <label className="form-label" htmlFor="topicRevTitle">
                    Revision Resource Title (optional)
                  </label>
                  <input
                    id="topicRevTitle"
                    type="text"
                    className="input"
                    placeholder="Indexing Deep Dive"
                    value={topicRevTitle}
                    onChange={(e) => setTopicRevTitle(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="topicRevSummary">
                    Revision Summary (optional)
                  </label>
                  <input
                    id="topicRevSummary"
                    type="text"
                    className="input"
                    placeholder="Review query planner choices and composite index order."
                    value={topicRevSummary}
                    onChange={(e) => setTopicRevSummary(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={uploadingTopics || !selectedSprint || !topicTitle.trim()}
            >
              {uploadingTopics ? 'Saving Topic...' : 'Add / Update Topic'}
            </button>
          </form>
        )}
      </section>

      {/* 3. Existing Topics in Selected Sprint */}
      {selectedSprint && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <h2 className="section-title" style={{ margin: 0 }}>
              Topics in Sprint {String(selectedSprint.order).padStart(2, '0')} ({selectedSprint.topics.length})
            </h2>
            <span className="eyebrow">{selectedSprint.code}</span>
          </div>

          {selectedSprint.topics.length === 0 ? (
            <div className="alert alert-warn">
              <ShieldAlert size={16} />
              <span>No topics uploaded to this sprint yet. Upload topics above before starting an assessment.</span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {selectedSprint.topics.map((topic) => (
                <details
                  key={topic.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '13px 16px',
                    background: 'var(--bg-page)',
                  }}
                >
                  <summary
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    <span>
                      {String(topic.order).padStart(2, '0')}. {topic.title}{' '}
                      <span className="muted" style={{ fontWeight: 400, fontSize: '0.8rem' }}>
                        ({topic.code})
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={deletingTopicId === topic.id}
                      onClick={(e) => {
                        e.preventDefault();
                        void handleDeleteTopic(topic.id, topic.title);
                      }}
                      title="Delete topic"
                    >
                      <Trash2 size={13} />
                      {deletingTopicId === topic.id ? 'Removing...' : 'Delete'}
                    </button>
                  </summary>

                  <div className="grid-2" style={{ marginTop: 12, fontSize: '0.84rem' }}>
                    <div>
                      <strong>Learning Objectives</strong>
                      <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                        {topic.learningObjectives.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <strong>Key Concepts</strong>
                      <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                        {topic.keyConcepts.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
