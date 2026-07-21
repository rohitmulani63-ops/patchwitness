import { AlertCircle, Check, CircleHelp, Minus } from 'lucide-react';
import type { EvidenceState } from '../types';

const iconByState = {
  Supported: Check,
  Partial: Minus,
  Contradicted: AlertCircle,
  Unverified: CircleHelp,
} satisfies Record<EvidenceState, typeof Check>;

export function StatusMark({ state, compact = false }: { state: EvidenceState; compact?: boolean }) {
  const Icon = iconByState[state];

  return (
    <span className={`status-mark status-${state.toLowerCase()}`}>
      <span className="status-icon" aria-hidden="true">
        <Icon size={compact ? 13 : 16} strokeWidth={2.4} />
      </span>
      <span>{state}</span>
    </span>
  );
}
