import type { AssessmentStateResponse } from '../types/api';

export function AssessmentProgressBar({ data }: { data: AssessmentStateResponse }) {
  const { assessment } = data;
  const totalTopics = assessment.topicProgress.length;
  const coveredTopics = assessment.topicProgress.filter(
    (tp) => tp.coverageMode !== 'unassessed'
  ).length;
  const percent = totalTopics > 0 ? Math.round((coveredTopics / totalTopics) * 100) : 0;

  return (
    <div className="card card-sm" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: '0.94rem' }}>Progress</strong>
        <span className="muted" style={{ fontSize: '0.82rem', fontWeight: 500 }}>
          {coveredTopics} / {totalTopics} topics
        </span>
      </div>

      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
        {assessment.topicProgress.map((tp) => {
          const cls =
            tp.coverageMode === 'direct'
              ? 'ok'
              : tp.coverageMode === 'indirect'
                ? 'info'
                : 'warn';
          return (
            <span
              key={tp.topicId}
              className={`pill ${cls}`}
              style={{ fontSize: '0.7rem', padding: '2px 8px' }}
              title={`${tp.topicTitle} (${tp.coverageMode})`}
            >
              {tp.topicTitle.split('+')[0].trim()}
            </span>
          );
        })}
      </div>
    </div>
  );
}
