import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ApiError, skipPracticalStage, startPracticalStage, submitPracticalAnswer } from '../api/client';
import {
  useSpeechRecognitionWithFallback,
  useSpeechSynthesis,
} from '../hooks/useVoiceInterview';
import type { AssessmentStateResponse } from '../types/api';
import { ZipUploadPanel } from './ZipUploadPanel';

const GeminiLivePanel = lazy(() =>
  import('./GeminiLivePanel').then((m) => ({ default: m.GeminiLivePanel }))
);

export function PracticalAssessmentPanel({
  state,
  onStateChange,
  onOutagePaused,
  practicalMode,
}: {
  state: AssessmentStateResponse;
  onStateChange: (next: AssessmentStateResponse) => void;
  onOutagePaused: (message: string) => void;
  practicalMode: 'gemini_live' | 'turn_based';
}) {
  const [initializing, setInitializing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tts = useSpeechSynthesis();
  const stt = useSpeechRecognitionWithFallback();

  const task = state.practicalTasks[0] ?? null;
  const latestSubmission = state.submissions[0] ?? null;
  const activeQuestion = state.assessment.currentPendingQuestion;

  const requestedAssessmentRef = useRef<string | null>(null);
  const onStateChangeRef = useRef(onStateChange);
  const onOutagePausedRef = useRef(onOutagePaused);
  onStateChangeRef.current = onStateChange;
  onOutagePausedRef.current = onOutagePaused;

  useEffect(() => {
    if (task || state.assessment.status !== 'in_progress') return;
    if (requestedAssessmentRef.current === state.assessment.id) return;
    requestedAssessmentRef.current = state.assessment.id;

    let cancelled = false;
    setInitializing(true);
    setError(null);
    startPracticalStage(state.assessment.id)
      .then((next) => {
        if (!cancelled) onStateChangeRef.current(next);
      })
      .catch((err) => {
        if (cancelled) return;
        requestedAssessmentRef.current = null;
        if (err instanceof ApiError && err.code === 'GEMINI_OUTAGE_PAUSED') {
          onOutagePausedRef.current(err.message);
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to generate practical task.');
      })
      .finally(() => {
        if (!cancelled) setInitializing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [task, state.assessment.id, state.assessment.status]);

  useEffect(() => {
    if (practicalMode === 'turn_based' && activeQuestion && activeQuestion.stage === 'practical') {
      stt.resetForNextQuestion();
      tts.speak(activeQuestion.questionText);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practicalMode, activeQuestion?.generatedAt, activeQuestion?.questionText]);

  async function handleSkipPractical() {
    setError(null);
    setSubmitting(true);
    try {
      tts.stopSpeaking();
      const next = await skipPracticalStage(state.assessment.id);
      onStateChange(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GEMINI_UNAVAILABLE_PAUSED') {
        onOutagePaused(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to skip practical task.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitPracticalAnswer() {
    if (!activeQuestion) return;
    const text = stt.transcript.trim();
    if (!text) {
      setError('Please record or enter your explanation before submitting.');
      return;
    }
    stt.stopListening();
    tts.stopSpeaking();
    setSubmitting(true);
    setError(null);

    try {
      const next = await submitPracticalAnswer(state.assessment.id, {
        transcriptText: text,
        inputMode: stt.typingUnlocked ? 'text_fallback_after_stt_failure' : 'voice',
        voiceRetryCount: stt.voiceRetryCount,
        ...(stt.sttFailureReason ? { sttFailureReason: stt.sttFailureReason } : {}),
      });
      onStateChange(next);
      stt.resetForNextQuestion();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GEMINI_OUTAGE_PAUSED') {
        onOutagePaused(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to save practical response.');
    } finally {
      setSubmitting(false);
    }
  }

  if (initializing) {
    return (
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <Loader2 size={18} className="spin" color="#65a30d" />
        <span className="muted">
          Preparing your sprint-specific practical task...
        </span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {error && (
        <div className="alert alert-err" role="alert">
          <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      <div className="practical-split">
        {/* Left: Task Prompt & Requirements */}
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {task && (
            <>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 9,
                    background: 'var(--bg-muted)',
                    border: '1px solid var(--border)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Code2 size={17} />
                </div>
                <div>
                  <h2 style={{ margin: '0 0 4px', fontSize: '1.14rem', fontWeight: 700 }}>
                    {task.title}
                  </h2>
                  <p className="muted" style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.55 }}>
                    {task.prompt}
                  </p>
                </div>
              </div>

              <div>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: 10 }}>
                  Requirements
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {task.requirements.map((req, idx) => {
                    const checked = Boolean(latestSubmission) && idx < 2;
                    return (
                      <div
                        key={req}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 10,
                          fontSize: '0.88rem',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <span
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 5,
                            marginTop: 1,
                            flexShrink: 0,
                            display: 'grid',
                            placeItems: 'center',
                            background: checked ? 'var(--lime)' : '#ffffff',
                            border: checked ? '1px solid var(--lime-deep)' : '1.5px solid #d1d5db',
                            color: '#0d0f12',
                          }}
                        >
                          {checked && <Check size={12} strokeWidth={3} />}
                        </span>
                        <span style={{ lineHeight: 1.45 }}>{req}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Right: ZIP Upload + Practical Discussion */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleSkipPractical}
              disabled={submitting}
            >
              I can&apos;t do this / Skip
            </button>
          </div>
          {task?.requiresZipUpload && (
            <ZipUploadPanel
              assessmentId={state.assessment.id}
              supportedLanguages={state.sprint.supportedLanguages}
              latestSubmission={latestSubmission}
              onUploaded={onStateChange}
              onOutagePaused={onOutagePaused}
            />
          )}

          {activeQuestion && activeQuestion.stage === 'practical' && (
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <strong style={{ fontSize: '0.94rem' }}>Practical Discussion</strong>

              {practicalMode === 'gemini_live' ? (
                <Suspense fallback={<div className="muted">Loading Gemini Live voice module...</div>}>
                  <GeminiLivePanel
                    state={state}
                    onStateSynced={onStateChange}
                    compact
                  />
                </Suspense>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="pill info">
                      {activeQuestion.isFollowUp ? 'Follow-up' : 'Implementation Question'}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => tts.speak(activeQuestion.questionText)}
                        disabled={!tts.supported || tts.isMuted}
                      >
                        <Volume2 size={14} /> Replay
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          if (!tts.isMuted) tts.stopSpeaking();
                          tts.setIsMuted(!tts.isMuted);
                        }}
                      >
                        {tts.isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      background: 'var(--bg-muted)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-md)',
                      padding: 14,
                      fontWeight: 600,
                      fontSize: '0.92rem',
                      lineHeight: 1.5,
                    }}
                  >
                    {activeQuestion.questionText}
                  </div>

                  {stt.sttError && (
                    <div className={`alert ${stt.typingUnlocked ? 'alert-info' : 'alert-warn'}`}>
                      <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{stt.sttError}</span>
                    </div>
                  )}

                  {!stt.typingUnlocked ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                        {!stt.isListening ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={stt.startListening}
                            disabled={submitting}
                          >
                            <Mic size={15} />
                            {stt.transcript
                              ? 'Record More'
                              : stt.voiceRetryCount === 1
                                ? 'Retry Voice (1 Left)'
                                : 'Start Voice Answer'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={stt.stopListening}
                          >
                            <MicOff size={15} /> Stop Mic
                          </button>
                        )}
                        {stt.isListening && <span className="pill ok">Listening...</span>}
                      </div>

                      {(stt.transcript || stt.interimText) && (
                        <div
                          style={{
                            border: '1px solid var(--border)',
                            borderRadius: 'var(--radius-md)',
                            padding: 12,
                            fontSize: '0.88rem',
                          }}
                        >
                          {stt.transcript}{' '}
                          <span className="muted" style={{ fontStyle: 'italic' }}>
                            {stt.interimText}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="form-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="practicalFallback" className="form-label">
                        <Keyboard size={14} /> Typed Answer (No Penalty Fallback)
                      </label>
                      <textarea
                        id="practicalFallback"
                        className="input"
                        rows={4}
                        placeholder="Explain your implementation in English..."
                        value={stt.transcript}
                        onChange={(e) => stt.setTranscript(e.target.value)}
                        disabled={submitting}
                      />
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleSubmitPracticalAnswer}
                      disabled={submitting || stt.isListening || !stt.transcript.trim()}
                    >
                      <Send size={14} />
                      {submitting ? 'Saving...' : 'Submit Answer'}
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
