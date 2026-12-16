import type { AssessmentStateResponse } from '../types/api';

export function AssessmentProgressBar({ data }: { data: AssessmentStateResponse }) {
  const { assessment } = data;
  const totalTopics = assessment.topicProgress.length;
  const coveredTopics = assessment.topicProgress.filter(
    (tp) => tp.coverageMode !== 'unassessed'
  ).length;
  const percent = totalTopics > 0 ? Math.round((coveredTopics / totalTopics) * 100) : 0;

  return (
    <div className="card card-sm" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span className="editorial-kicker">Topic Coverage</span>
        <span className="font-serif" style={{ fontSize: '1.08rem', fontWeight: 600 }}>
          {coveredTopics} / {totalTopics}
        </span>
      </div>

      <div className="progress-track" style={{ height: 4 }}>
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
        {assessment.topicProgress.map((tp) => {
          const isDirect = tp.coverageMode === 'direct';
          const isIndirect = tp.coverageMode === 'indirect';
          const isCovered = isDirect || isIndirect;
          return (
            <span
              key={tp.topicId}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.73rem',
                fontWeight: isCovered ? 600 : 400,
                color: isCovered ? 'var(--text-primary)' : 'var(--text-muted)',
                padding: '3px 9px',
                borderRadius: 999,
                border: isCovered ? '1px solid var(--cobalt-border)' : '1px solid var(--border)',
                background: isCovered ? 'var(--cobalt-soft)' : 'transparent',
              }}
              title={`${tp.topicTitle} (${tp.coverageMode})`}
            >
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: 999,
                  background: isDirect
                    ? 'var(--cobalt)'
                    : isIndirect
                      ? '#71717a'
                      : 'var(--border-strong)',
                }}
              />
              {tp.topicTitle.split('+')[0].trim()}
            </span>
          );
        })}
      </div>
    </div>
  );
}
