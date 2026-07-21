import { ShieldAlert, TriangleAlert } from 'lucide-react';

const DATA_WARNING = /(?:unavailable:|was capped|head SHA was missing)/i;

export function AnalysisGuardrails({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null;

  const warnings = items.filter((item) => DATA_WARNING.test(item));
  const boundaries = items.filter((item) => !DATA_WARNING.test(item));

  return (
    <section className="analysis-guardrails" aria-label="Analysis guardrails and data warnings">
      {warnings.length > 0 && (
        <div className="data-warning-panel" role="status">
          <div className="guardrail-heading">
            <TriangleAlert size={20} aria-hidden="true" />
            <div>
              <span>Incomplete upstream data</span>
              <h2>Analysis data warnings</h2>
            </div>
            <strong className="warning-count">
              {warnings.length} warning{warnings.length === 1 ? '' : 's'}
            </strong>
          </div>
          <ul>
            {warnings.map((item, index) => (
              <li className="data-warning" key={`${index}-${item}`}>
                <strong>Data warning</strong>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {boundaries.length > 0 && (
        <details className="guardrail-details">
          <summary>
            <ShieldAlert size={17} aria-hidden="true" />
            <strong>{warnings.length > 0 ? 'Additional analysis guardrails' : 'Analysis guardrails'}</strong>
            <span>{boundaries.length} boundaries</span>
          </summary>
          <ul>
            {boundaries.map((item, index) => (
              <li key={`${index}-${item}`}>
                <strong>Boundary</strong>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
