import type { CriterionAssessment } from '../types';
import { StatusMark } from './StatusMark';

function evidenceLabel(assessment: CriterionAssessment) {
  if (assessment.state === 'Unverified') return 'no direct evidence';

  const evidence = [
    ...assessment.contradictingEvidence,
    ...assessment.supportingEvidence,
    ...assessment.nonVerifyingEvidence,
  ];

  if (!evidence.length) return 'no evidence';
  if (assessment.state === 'Contradicted') return evidence[0]?.kind === 'automated_test' || evidence[0]?.kind === 'runtime_result' ? 'test fails' : evidence[0]?.kind.replaceAll('_', ' ') ?? 'conflict';
  if (assessment.state === 'Partial') {
    if (assessment.coveredRequirements.includes('csv-redaction')) return 'CSV only';
    return 'partial match';
  }
  if (evidence.some((item) => item.kind === 'automated_test') && evidence.some((item) => item.kind === 'code_change')) return 'diff + test';
  return evidence[0]?.kind === 'automated_test' || evidence[0]?.kind === 'runtime_result' ? 'test output' : evidence[0]?.kind.replaceAll('_', ' ') ?? 'evidence';
}

function confidenceLabel(assessment: CriterionAssessment) {
  return assessment.confidence[0].toUpperCase() + assessment.confidence.slice(1);
}

export function CriteriaTable({
  assessments,
  selectedId,
  onSelect,
}: {
  assessments: readonly CriterionAssessment[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="criteria-section" aria-labelledby="criteria-heading">
      <h2 id="criteria-heading">Acceptance criteria</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th aria-label="Criterion number" />
              <th>Requirement</th>
              <th>Evidence</th>
              <th>Status</th>
              <th>Confidence</th>
            </tr>
          </thead>
          <tbody>
            {assessments.map((assessment, index) => {
              const selected = assessment.criterion.id === selectedId;
              return (
                <tr
                  key={assessment.criterion.id}
                  className={selected ? 'selected' : ''}
                  onClick={() => onSelect(assessment.criterion.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelect(assessment.criterion.id);
                    }
                  }}
                  tabIndex={0}
                  aria-selected={selected}
                >
                  <td>{index + 1}</td>
                  <td><strong>{assessment.criterion.title}</strong></td>
                  <td className="evidence-label">{evidenceLabel(assessment)}</td>
                  <td><StatusMark state={assessment.state} /></td>
                  <td>{confidenceLabel(assessment)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
