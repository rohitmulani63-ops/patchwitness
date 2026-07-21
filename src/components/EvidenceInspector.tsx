import { AlertCircle, ChevronUp, FileCode2, FlaskConical, MessageSquareQuote, Quote } from 'lucide-react';
import type { CriterionAssessment, EvidenceItem } from '../types';
import { StatusMark } from './StatusMark';

const KIND_LABELS: Partial<Record<EvidenceItem['kind'], string>> = {
  pr_description: 'PR description',
  review_note: 'Review note',
};

function EvidenceSection({
  title,
  icon: Icon,
  items,
  nonVerifyingIds,
  allContextual = false,
  emptyLabel = 'No direct evidence found.',
  showKind = false,
}: {
  title: string;
  icon: typeof Quote;
  items: readonly EvidenceItem[];
  nonVerifyingIds?: ReadonlySet<string>;
  allContextual?: boolean;
  emptyLabel?: string;
  showKind?: boolean;
}) {
  return (
    <details className="evidence-section" open>
      <summary>
        <span><Icon size={17} /> {title}</span>
        <ChevronUp size={16} className="details-chevron" />
      </summary>
      <div className="evidence-section-body">
        {items.length ? items.map((item) => {
          const contextual = allContextual || nonVerifyingIds?.has(item.id);
          return (
            <article className={`evidence-entry${contextual ? ' contextual-evidence' : ''}`} key={item.id}>
              {(showKind || contextual) && (
                <div className="evidence-meta">
                  {showKind && <span>{KIND_LABELS[item.kind] ?? 'Evidence note'}</span>}
                  {contextual && <strong>Context only — does not verify acceptance</strong>}
                </div>
              )}
              <p>{item.summary}</p>
              {item.file && <code>{item.file}{item.line ? `:${item.line}` : ''}</code>}
              {item.detail && <pre>{item.detail}</pre>}
            </article>
          );
        }) : <p className="empty-evidence">{emptyLabel}</p>}
      </div>
    </details>
  );
}

export function EvidenceInspector({ assessment, index }: { assessment: CriterionAssessment; index: number }) {
  const testEvidence = [...assessment.contradictingEvidence, ...assessment.supportingEvidence, ...assessment.nonVerifyingEvidence]
    .filter((item) => item.kind === 'automated_test' || item.kind === 'runtime_result' || item.kind === 'ci_check');
  const diffEvidence = [...assessment.contradictingEvidence, ...assessment.supportingEvidence, ...assessment.nonVerifyingEvidence]
    .filter((item) => item.kind === 'code_change' || item.kind === 'documentation');
  const claimEvidence = assessment.nonVerifyingEvidence
    .filter((item) => item.kind === 'pr_description' || item.kind === 'review_note');
  const nonVerifyingIds = new Set(assessment.nonVerifyingEvidence.map((item) => item.id));

  const recommendation = assessment.state === 'Supported'
    ? 'The available evidence supports this requirement. Verify the cited file and test before deciding.'
    : assessment.state === 'Partial'
      ? `Request follow-up evidence for: ${assessment.missingRequirements.join(', ') || 'the uncovered edge case'}.`
      : assessment.state === 'Contradicted'
        ? 'Inspect and resolve the conflicting test or code evidence before deciding.'
        : 'Ask the author to add verifiable code, test, or documentation evidence for this requirement.';

  return (
    <aside className="evidence-inspector" aria-live="polite">
      <div className="inspector-heading">
        <div>
          <span>Selected requirement</span>
          <h2>Evidence for criterion {index + 1}</h2>
        </div>
        <StatusMark state={assessment.state} compact />
      </div>

      <EvidenceSection
        title="Issue promise"
        icon={Quote}
        allContextual
        items={[{
          id: `${assessment.criterion.id}-source`,
          criterionIds: [assessment.criterion.id],
          kind: 'review_note',
          polarity: 'neutral',
          strength: 'claim',
          summary: assessment.criterion.requirement,
          detail: assessment.criterion.source,
        }]}
      />
      <EvidenceSection title="Diff and files" icon={FileCode2} items={diffEvidence} nonVerifyingIds={nonVerifyingIds} />
      <EvidenceSection title="Tests and checks" icon={FlaskConical} items={testEvidence} nonVerifyingIds={nonVerifyingIds} />
      {claimEvidence.length > 0 && (
        <EvidenceSection
          title="PR claims and review notes"
          icon={MessageSquareQuote}
          items={claimEvidence}
          allContextual
          showKind
        />
      )}

      <div className={`recommendation recommendation-${assessment.state.toLowerCase()}`}>
        <AlertCircle size={19} aria-hidden="true" />
        <div>
          <strong>{assessment.state === 'Supported' ? 'Evidence ready for maintainer review' : assessment.state === 'Contradicted' ? 'Visible contradiction requires maintainer review' : 'Needs maintainer attention'}</strong>
          <p>{recommendation}</p>
        </div>
      </div>

      <div className="rationale">
        <span>Why this status</span>
        <p>{assessment.rationale}</p>
      </div>
    </aside>
  );
}
