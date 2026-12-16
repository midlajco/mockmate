import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  AudioLines,
  Keyboard,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { saveLiveTurn } from '../api/client';
import { useGeminiLiveSession } from '../hooks/useGeminiLiveSession';
import type { AssessmentStateResponse } from '../types/api';

export function GeminiLivePanel({
  state,
  onStateSynced,
  compact = false,
}: {
  state: AssessmentStateResponse;
  onStateSynced: (next: AssessmentStateResponse) => void;
  compact?: boolean;
}) {
  const { assessment } = state;
  const stage = assessment.stage === 'practical' ? 'practical' : 'theory';

  const [typedMessage, setTypedMessage] = useState('');
  const [showTypedBox, setShowTypedBox] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [advanceErr, setAdvanceErr] = useState<string | null>(null);

  const live = useGeminiLiveSession({
    assessmentId: assessment.id,
    initialQuestionFallback: assessment.currentPendingQuestion?.questionText ?? null,
    onStateSynced,
  });

  function handleSendTyped(e: FormEvent) {
    e.preventDefault();
    if (!typedMessage.trim()) return;
    live.sendTypedLiveMessage(typedMessage);
    setTypedMessage('');
  }

  async function handleManualAdvanceStage() {
    setAdvancing(true);
    setAdvanceErr(null);
    try {
      live.disconnect();
      const updated = await saveLiveTurn(assessment.id, {
        completeStage: stage,
      });
      onStateSynced(updated);
    } catch (err) {
      setAdvanceErr(
        err instanceof Error ? err.message : 'Unable to advance to next stage.'
      );
    } finally {
      setAdvancing(false);
    }
  }

  const displayPromptText =
    live.liveAiCaption ||
    assessment.currentPendingQuestion?.questionText ||
    (stage === 'theory'
      ? "I'm your AI interviewer. Click the microphone below to begin your live voice interview."
      : 'Click the microphone below to discuss your practical implementation live.');

  const isLiveConnected = live.status === 'connected';
  const isConnecting = live.status === 'connecting';

  return (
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
      {(live.liveError || advanceErr) && (
        <div className="alert alert-err" style={{ width: '100%', textAlign: 'left' }} role="alert">
          <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{live.liveError ?? advanceErr}</span>
        </div>
      )}

      {/* Glowing AI Orb */}
      {!compact && (
        <div className="ai-orb-wrap">
          <div
            className={`ai-orb${
              live.aiSpeaking ? ' speaking' : isLiveConnected ? ' active' : ''
            }`}
          />
        </div>
      )}

      {/* Spoken Question / Live Caption */}
      <div style={{ maxWidth: 500, width: '100%' }}>
        <p
          style={{
            margin: 0,
            fontFamily: compact ? 'inherit' : 'var(--font-serif)',
            fontSize: compact ? '0.96rem' : '1.52rem',
            fontWeight: 500,
            lineHeight: compact ? 1.55 : 1.3,
            letterSpacing: compact ? undefined : '-0.015em',
            color: compact ? 'var(--text-primary)' : 'var(--ivory)',
          }}
        >
          {displayPromptText}
        </p>

        {live.liveUserCaption && (
          <p
            style={{
              margin: '10px 0 0',
              fontSize: '0.84rem',
              fontStyle: 'italic',
              color: compact ? 'var(--text-muted)' : 'rgba(244, 242, 236, 0.74)',
            }}
          >
            You: {live.liveUserCaption}
          </p>
        )}

        <div style={{ marginTop: 12 }}>
          <span
            className={
              compact
                ? `pill ${isLiveConnected ? 'ok' : isConnecting ? 'warn' : 'info'}`
                : 'orb-stage-pill'
            }
            style={compact ? { fontSize: '0.74rem' } : undefined}
          >
            {isLiveConnected
              ? live.aiSpeaking
                ? `AI Speaking (${live.activeVoiceName})`
                : live.micMuted
                  ? 'Mic Muted'
                  : 'Listening Live...'
              : isConnecting
                ? 'Connecting Gemini Live...'
                : 'Gemini Live Ready'}
          </span>
        </div>
      </div>

      {/* Optional Typed Input Inside Live Session */}
      {isLiveConnected && showTypedBox && (
        <form
          onSubmit={handleSendTyped}
          style={{ display: 'flex', gap: 8, width: '100%', maxWidth: 480 }}
        >
          <input
            type="text"
            className="input"
            placeholder="Type a response or clarification..."
            value={typedMessage}
            onChange={(e) => setTypedMessage(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!typedMessage.trim()}>
            <Send size={14} /> Send
          </button>
        </form>
      )}

      {/* Centered 3-Button Orb Control Dock */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          width: '100%',
        }}
      >
        <div className="orb-controls-dock">
          <button
            type="button"
            className="orb-btn-secondary"
            onClick={live.disconnect}
            disabled={!isLiveConnected && !isConnecting}
            title="Disconnect / Pause Live Voice"
            aria-label="Pause voice session"
          >
            <X size={18} />
          </button>

          {!isLiveConnected ? (
            <button
              type="button"
              className="orb-btn-mic"
              onClick={live.connect}
              disabled={isConnecting}
              title="Start Live Voice Interview"
              aria-label="Start Live Voice Interview"
            >
              <Mic size={24} />
            </button>
          ) : (
            <button
              type="button"
              className={`orb-btn-mic${live.micMuted ? ' muted' : ''}`}
              onClick={live.toggleMicMute}
              disabled={live.micFallbackOnly}
              title={live.micMuted ? 'Unmute Microphone' : 'Mute Microphone'}
              aria-label={live.micMuted ? 'Unmute Microphone' : 'Mute Microphone'}
            >
              {live.micMuted ? <MicOff size={24} /> : <Mic size={24} />}
            </button>
          )}

          <button
            type="button"
            className="orb-btn-secondary"
            onClick={() => {
              if (live.aiSpeaking) {
                live.stopAllPlayback();
              } else {
                setShowTypedBox((prev) => !prev);
              }
            }}
            title={live.aiSpeaking ? 'Stop AI Audio' : 'Toggle Typed Chat Input'}
            aria-label={live.aiSpeaking ? 'Stop AI Audio' : 'Toggle Typed Chat Input'}
          >
            {live.aiSpeaking ? <AudioLines size={18} /> : showTypedBox ? <Keyboard size={18} /> : <AudioLines size={18} />}
          </button>
        </div>

        <button
          type="button"
          className={compact ? 'btn btn-secondary btn-sm' : 'btn btn-sm btn-stage-advance'}
          onClick={handleManualAdvanceStage}
          disabled={advancing}
          style={{ marginTop: 4 }}
        >
          {advancing
            ? 'Transitioning...'
            : stage === 'theory'
              ? 'Finish Theory & Move to Practical'
              : 'Finish Practical & Generate Report'}
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
