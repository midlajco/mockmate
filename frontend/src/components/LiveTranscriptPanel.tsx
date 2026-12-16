import { Keyboard, Mic } from 'lucide-react';
import type { AssessmentStateResponse } from '../types/api';

export function LiveTranscriptPanel({
  answers,
  activeQuestionText,
  liveDraftTranscript,
  liveInterimText,
  isListening,
}: {
  answers: AssessmentStateResponse['answers'];
  activeQuestionText: string | null;
  liveDraftTranscript: string;
  liveInterimText: string;
  isListening: boolean;
}) {
  return (
    <aside
      className="card card-sm"
      style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="editorial-kicker">Live Transcript</span>
        {isListening ? (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.78rem',
              fontWeight: 600,
              color: 'var(--cobalt)',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: 999,
                background: 'var(--cobalt)',
                display: 'inline-block',
              }}
            />
            Listening...
          </span>
        ) : (
          <span className="muted" style={{ fontSize: '0.76rem' }}>
            {answers.length} saved
          </span>
        )}
      </div>

      <div
        style={{
          maxHeight: 330,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          paddingRight: 4,
        }}
      >
        {answers.length === 0 && !activeQuestionText && !liveDraftTranscript && !liveInterimText && (
          <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
            Transcript entries will appear here as you speak or submit responses.
          </p>
        )}

        {answers.map((turn) => (
          <div
            key={turn.id}
            style={{
              borderBottom: '1px solid var(--border-light)',
              paddingBottom: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                #{turn.sequenceNumber} · {turn.stage.toUpperCase()}
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: '0.7rem',
                  color: 'var(--text-muted)',
                }}
              >
                {turn.inputMode === 'voice' ? <Mic size={11} /> : <Keyboard size={11} />}
                {turn.inputMode === 'voice' ? 'Voice' : 'Typed'}
              </span>
            </div>
            <div style={{ fontSize: '0.83rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              <strong>AI:</strong> {turn.questionText}
            </div>
            <div style={{ fontSize: '0.86rem', color: 'var(--text-primary)', lineHeight: 1.45 }}>
              <strong>You:</strong> {turn.transcriptText}
            </div>
          </div>
        ))}

        {(liveDraftTranscript || liveInterimText || isListening) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <strong style={{ fontSize: '0.82rem', color: 'var(--text-primary)' }}>You:</strong>
            <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {liveDraftTranscript}{' '}
              <span style={{ color: 'var(--text-muted)' }}>
                {liveInterimText || (isListening ? '...' : '')}
              </span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
