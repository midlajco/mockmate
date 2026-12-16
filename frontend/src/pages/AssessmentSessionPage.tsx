import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  Check,
  CheckCircle2,
  Flag,
  Keyboard,
  Mic,
  MicOff,
  MoreVertical,
  RefreshCw,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ApiError,
  endAssessmentEarly,
  fetchActiveAssessment,
  finalizeAssessment,
  getCachedActiveAssessment,
  resumeAssessment,
  submitTheoryAnswer,
} from '../api/client';
import { AssessmentProgressBar } from '../components/AssessmentProgressBar';
import { LiveTranscriptPanel } from '../components/LiveTranscriptPanel';
import { PracticalAssessmentPanel } from '../components/PracticalAssessmentPanel';
import { useAuth } from '../context/AuthContext';
import {
  useSpeechRecognitionWithFallback,
  useSpeechSynthesis,
} from '../hooks/useVoiceInterview';
import type { AssessmentStateResponse } from '../types/api';

const GeminiLivePanel = lazy(() =>
  import('../components/GeminiLivePanel').then((m) => ({ default: m.GeminiLivePanel }))
);

export function AssessmentSessionPage() {
  const { clearLocalSession } = useAuth();
  const navigate = useNavigate();

  const [state, setState] = useState<AssessmentStateResponse | null>(() =>
    getCachedActiveAssessment()
  );
  const [loading, setLoading] = useState(() => getCachedActiveAssessment() === null);
  const [submitting, setSubmitting] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [confirmingEarlyEnd, setConfirmingEarlyEnd] = useState(false);
  const [endingEarly, setEndingEarly] = useState(false);
  const [interviewMode, setInterviewMode] = useState<'gemini_live' | 'turn_based'>('gemini_live');
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const autoFinalizeAttemptedRef = useRef<string | null>(null);
  const lastSpokenQuestionRef = useRef<string | null>(null);

  const tts = useSpeechSynthesis();
  const stt = useSpeechRecognitionWithFallback();

  const loadActive = useCallback(async () => {
    if (!getCachedActiveAssessment()) {
      setLoading(true);
    }
    setError(null);
    try {
      const { active } = await fetchActiveAssessment();
      if (!active) {
        navigate('/assessment/instructions', { replace: true });
        return;
      }
      setState(active);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearLocalSession();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load active assessment.');
    } finally {
      setLoading(false);
    }
  }, [clearLocalSession, navigate]);

  useEffect(() => {
    void loadActive();
  }, [loadActive]);

  const activeQuestion = state?.assessment.currentPendingQuestion ?? null;
  const activeQuestionGeneratedAt = activeQuestion?.generatedAt ?? null;
  const activeQuestionText = activeQuestion?.questionText ?? null;
  const { resetForNextQuestion } = stt;
  const { speak } = tts;

  useEffect(() => {
    if (interviewMode !== 'turn_based' || !activeQuestionText || !activeQuestionGeneratedAt) {
      return;
    }
    const key = `${activeQuestionGeneratedAt}:${activeQuestionText}`;
    if (lastSpokenQuestionRef.current !== key) {
      lastSpokenQuestionRef.current = key;
      resetForNextQuestion();
      speak(activeQuestionText);
    }
  }, [interviewMode, activeQuestionGeneratedAt, activeQuestionText, resetForNextQuestion, speak]);

  async function handleSubmitAnswer() {
    if (!state || !activeQuestion) return;
    const finalText = stt.transcript.trim();
    if (!finalText) {
      setError('Please record or enter your answer before submitting.');
      return;
    }

    stt.stopListening();
    tts.stopSpeaking();
    setSubmitting(true);
    setError(null);

    try {
      const updated = await submitTheoryAnswer(state.assessment.id, {
        transcriptText: finalText,
        inputMode: stt.typingUnlocked ? 'text_fallback_after_stt_failure' : 'voice',
        voiceRetryCount: stt.voiceRetryCount,
        ...(stt.sttFailureReason ? { sttFailureReason: stt.sttFailureReason } : {}),
      });
      setState(updated);
      stt.resetForNextQuestion();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearLocalSession();
        return;
      }
      if (err instanceof ApiError && err.code === 'GEMINI_OUTAGE_PAUSED') {
        setError(err.message);
        await loadActive();
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to save your answer.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResumeFromOutage() {
    if (!state) return;
    setResuming(true);
    setError(null);
    try {
      const updated = await resumeAssessment(state.assessment.id);
      if (
        'reportId' in updated &&
        typeof (updated as unknown as { reportId?: string }).reportId === 'string'
      ) {
        const res = updated as unknown as { reportId: string };
        navigate(`/reports/${res.reportId}`, { replace: true });
        return;
      }
      setState(updated);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'AI service is still temporarily unavailable. Your saved answers remain safe.'
      );
    } finally {
      setResuming(false);
    }
  }

  const handleFinalizeAssessment = useCallback(async () => {
    if (!state) return;
    setFinalizing(true);
    setError(null);
    try {
      const result = await finalizeAssessment(state.assessment.id);
      navigate(`/reports/${result.reportId}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearLocalSession();
        return;
      }
      if (err instanceof ApiError && err.code === 'GEMINI_OUTAGE_PAUSED') {
        setError(err.message);
        await loadActive();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Report generation failed. Your answers and uploaded files are retained safely.'
      );
    } finally {
      setFinalizing(false);
    }
  }, [state, navigate, clearLocalSession, loadActive]);

  async function handleConfirmEarlyEnd() {
    if (!state) return;
    stt.stopListening();
    tts.stopSpeaking();
    setEndingEarly(true);
    setError(null);
    try {
      const result = await endAssessmentEarly(state.assessment.id);
      navigate(`/reports/${result.reportId}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearLocalSession();
        return;
      }
      if (
        err instanceof ApiError &&
        (err.code === 'GEMINI_OUTAGE_PAUSED' || err.code === 'REPORT_GENERATION_FAILED')
      ) {
        setError(err.message);
        setConfirmingEarlyEnd(false);
        await loadActive();
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to end and evaluate assessment.');
    } finally {
      setEndingEarly(false);
    }
  }

  useEffect(() => {
    if (
      state &&
      state.assessment.stage === 'evaluating' &&
      state.assessment.status === 'in_progress' &&
      autoFinalizeAttemptedRef.current !== state.assessment.id
    ) {
      autoFinalizeAttemptedRef.current = state.assessment.id;
      void handleFinalizeAssessment();
    }
  }, [state, handleFinalizeAssessment]);

  if (loading) {
    return (
      <main className="page-wrap">
        <div className="card">Restoring your autosaved assessment state...</div>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="page-wrap">
        <div className="alert alert-err">
          <ShieldAlert size={18} />
          <span>{error ?? 'No active assessment found.'}</span>
        </div>
      </main>
    );
  }

  const { assessment, answers } = state;
  const isPausedOutage = assessment.status === 'failed_outage_paused';
  const stageTitle =
    assessment.stage === 'practical'
      ? 'Practical Assessment'
      : assessment.stage === 'evaluating'
        ? 'Final Evaluation'
        : 'Theory Interview';

  const currentTopicId = activeQuestion?.topicIds[0];
  const currentTopicIndex = Math.max(
    0,
    state.sprint.topics.findIndex((t) => t.id === currentTopicId)
  );
  const currentTopic = state.sprint.topics[currentTopicIndex] ?? state.sprint.topics[0];

  return (
    <main className="page-wrap">
      {/* Top Bar */}
      <header className="page-header-bar">
        <div className="page-back-title">
          <Link
            to="/dashboard"
            className="back-icon-link"
            title="Back to Dashboard (progress is saved)"
            aria-label="Back to Dashboard"
          >
            <ArrowLeft size={16} />
          </Link>
          <span>{stageTitle}</span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.82rem',
              fontWeight: 500,
              color: isPausedOutage ? 'var(--warn-text)' : 'var(--text-muted)',
              marginLeft: 4,
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: 999,
                background: isPausedOutage ? '#d97706' : 'var(--cobalt)',
                display: 'inline-block',
              }}
            />
            {isPausedOutage ? 'Paused (Outage)' : 'In Progress'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {currentTopic && (
            <span className="muted" style={{ fontSize: '0.84rem', fontWeight: 500 }}>
              Topic {currentTopic.order} of {state.sprint.topics.length}:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{currentTopic.title}</strong>
            </span>
          )}

          <div className="menu-anchor">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Session options"
            >
              <MoreVertical size={17} />
            </button>

            {menuOpen && (
              <div className="menu-popover">
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    tts.stopSpeaking();
                    setInterviewMode('gemini_live');
                    setMenuOpen(false);
                  }}
                >
                  <span>Gemini Live Voice</span>
                  {interviewMode === 'gemini_live' && <Check size={14} />}
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setInterviewMode('turn_based');
                    setMenuOpen(false);
                  }}
                >
                  <span>Turn-Based Mode</span>
                  {interviewMode === 'turn_based' && <Check size={14} />}
                </button>

                {(assessment.stage === 'theory' || assessment.stage === 'practical') && (
                  <button
                    type="button"
                    className="menu-item danger"
                    onClick={() => {
                      setConfirmingEarlyEnd(true);
                      setMenuOpen(false);
                    }}
                    disabled={submitting || finalizing || endingEarly}
                  >
                    <span>End Review &amp; Evaluate</span>
                    <Flag size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Early End Confirmation */}
      {confirmingEarlyEnd && (
        <section
          className="card"
          style={{ borderColor: 'var(--danger-border)', background: 'var(--danger-bg)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ maxWidth: 680 }}>
              <strong style={{ color: 'var(--danger-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={17} /> End Review Early &amp; Evaluate Now?
              </strong>
              <p style={{ margin: '6px 0 0', fontSize: '0.85rem', color: 'var(--danger-text)' }}>
                MockMate will stop immediately and evaluate only the{' '}
                <strong>{answers.length}</strong> saved answer(s) and code submitted so far.
                Unassessed topics will be marked <strong>Insufficient Evidence</strong>.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmingEarlyEnd(false)}
                disabled={endingEarly}
              >
                Continue Review
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleConfirmEarlyEnd}
                disabled={endingEarly}
              >
                <Flag size={14} />
                {endingEarly ? 'Generating Report...' : 'Yes, End & Evaluate'}
              </button>
            </div>
          </div>
        </section>
      )}

      {error && (
        <div className="alert alert-err" role="alert">
          <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Gemini Outage Checkpoint Recovery */}
      {isPausedOutage && (
        <section className="card" style={{ borderColor: 'var(--warn-border)', background: 'var(--warn-bg)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <strong style={{ color: 'var(--warn-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={17} /> Assessment Paused — AI Service Temporarily Unavailable
              </strong>
              <p style={{ margin: '6px 0 0', fontSize: '0.86rem', color: 'var(--warn-text)' }}>
                All saved answers are protected on the server. No extra attempt was consumed.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleResumeFromOutage}
              disabled={resuming}
            >
              <RefreshCw size={16} />
              {resuming ? 'Resuming...' : 'Resume Assessment'}
            </button>
          </div>
        </section>
      )}

      {/* Stage 1: Theory Interview */}
      {assessment.stage === 'theory' && !isPausedOutage && (
        <div className="interview-split">
          {/* Left: AI Orb Interview Stage */}
          <section className="card orb-stage-card">
            {interviewMode === 'gemini_live' ? (
              <Suspense fallback={<div className="muted">Loading Gemini Live voice module...</div>}>
                <GeminiLivePanel state={state} onStateSynced={(next) => setState(next)} />
              </Suspense>
            ) : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flex: 1,
                  width: '100%',
                  gap: 16,
                }}
              >
                <div className="ai-orb-wrap">
                  <div
                    className={`ai-orb${
                      tts.isSpeaking ? ' speaking' : stt.isListening ? ' active' : ''
                    }`}
                  />
                </div>

                <div style={{ maxWidth: 500, width: '100%' }}>
                  <p
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-serif)',
                      fontSize: '1.52rem',
                      fontWeight: 500,
                      lineHeight: 1.3,
                      letterSpacing: '-0.015em',
                      color: 'var(--ivory)',
                    }}
                  >
                    {activeQuestion?.questionText ?? 'Preparing question...'}
                  </p>

                  {stt.sttError && (
                    <div
                      className={`alert ${stt.typingUnlocked ? 'alert-info' : 'alert-warn'}`}
                      style={{ marginTop: 14, textAlign: 'left' }}
                    >
                      <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{stt.sttError}</span>
                    </div>
                  )}

                  {stt.typingUnlocked && (
                    <div style={{ marginTop: 14, textAlign: 'left' }}>
                      <label
                        htmlFor="fallbackAnswer"
                        className="form-label"
                        style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, color: 'var(--ivory)' }}
                      >
                        <Keyboard size={14} /> Typed Answer (No Penalty Fallback)
                      </label>
                      <textarea
                        id="fallbackAnswer"
                        className="input"
                        rows={4}
                        placeholder="Type your explanation in English..."
                        value={stt.transcript}
                        onChange={(e) => stt.setTranscript(e.target.value)}
                        disabled={submitting}
                      />
                    </div>
                  )}
                </div>

                {/* Dock */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                  <div className="orb-controls-dock">
                    <button
                      type="button"
                      className="orb-btn-secondary"
                      onClick={() => {
                        stt.stopListening();
                        tts.stopSpeaking();
                      }}
                      title="Stop mic & audio"
                      aria-label="Stop mic and audio"
                    >
                      <X size={18} />
                    </button>

                    {!stt.typingUnlocked ? (
                      !stt.isListening ? (
                        <button
                          type="button"
                          className="orb-btn-mic"
                          onClick={stt.startListening}
                          disabled={submitting}
                          title="Start Voice Answer"
                          aria-label="Start Voice Answer"
                        >
                          <Mic size={24} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="orb-btn-mic muted"
                          onClick={stt.stopListening}
                          title="Stop Microphone"
                          aria-label="Stop Microphone"
                        >
                          <MicOff size={24} />
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        className="orb-btn-mic"
                        onClick={handleSubmitAnswer}
                        disabled={submitting || !stt.transcript.trim()}
                        title="Submit Typed Answer"
                        aria-label="Submit Typed Answer"
                      >
                        <Send size={22} />
                      </button>
                    )}

                    <button
                      type="button"
                      className="orb-btn-secondary"
                      onClick={() => {
                        if (activeQuestion) tts.speak(activeQuestion.questionText);
                      }}
                      disabled={!tts.supported || tts.isMuted || !activeQuestion}
                      title="Replay Question Audio"
                      aria-label="Replay Question Audio"
                    >
                      <AudioLines size={18} />
                    </button>
                  </div>

                  {!stt.typingUnlocked && stt.transcript.trim() && !stt.isListening && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleSubmitAnswer}
                      disabled={submitting}
                    >
                      <Send size={14} />
                      {submitting ? 'Saving & Evaluating...' : 'Submit Answer'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Right: Progress + Live Transcript */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <AssessmentProgressBar data={state} />
            <LiveTranscriptPanel
              answers={answers}
              activeQuestionText={activeQuestion?.questionText ?? null}
              liveDraftTranscript={stt.transcript}
              liveInterimText={stt.interimText}
              isListening={stt.isListening}
            />
          </div>
        </div>
      )}

      {/* Stage 2: Practical Assessment */}
      {assessment.stage === 'practical' && !isPausedOutage && (
        <PracticalAssessmentPanel
          state={state}
          onStateChange={(next) => setState(next)}
          onOutagePaused={(msg) => {
            setError(msg);
            void loadActive();
          }}
          practicalMode={interviewMode}
        />
      )}

      {/* Stage 3: Evaluating */}
      {assessment.stage === 'evaluating' && !isPausedOutage && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="alert alert-ok">
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Theory &amp; Practical Stages Complete!</strong>
              <div style={{ fontSize: '0.84rem', marginTop: 2 }}>
                All {answers.length} response(s) and static code evidence are autosaved.
              </div>
            </div>
          </div>

          <p className="muted" style={{ margin: 0 }}>
            {finalizing
              ? 'Evaluating performance, generating your preliminary report & PDF, and cleaning up temporary ZIP uploads...'
              : 'Click below to generate (or retry) your final preliminary assessment report and PDF.'}
          </p>

          <div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleFinalizeAssessment}
              disabled={finalizing}
            >
              <RefreshCw size={16} />
              {finalizing ? 'Generating Final Report...' : 'Generate Final Evaluation & Report'}
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
