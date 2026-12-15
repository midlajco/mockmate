import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';

export function MentorStatusBadge({
  status,
}: {
  status: 'not_started' | 'pending' | 'passed' | 'failed';
}) {
  switch (status) {
    case 'passed':
      return (
        <span className="pill ok">
          <CheckCircle2 size={13} /> Mentor Passed
        </span>
      );
    case 'pending':
      return (
        <span className="pill warn">
          <Clock size={13} /> Mentor Pending
        </span>
      );
    case 'failed':
      return (
        <span className="pill err">
          <XCircle size={13} /> Mentor Failed
        </span>
      );
    default:
      return (
        <span className="pill info">
          <Clock size={13} /> Not Started
        </span>
      );
  }
}

export function PreliminaryResultBadge({ result }: { result: 'PASS' | 'FAIL' }) {
  return result === 'PASS' ? (
    <span className="pill ok" style={{ fontWeight: 700 }}>
      <CheckCircle2 size={13} /> PASS
    </span>
  ) : (
    <span className="pill err" style={{ fontWeight: 700 }}>
      <AlertTriangle size={13} /> FAIL
    </span>
  );
}
