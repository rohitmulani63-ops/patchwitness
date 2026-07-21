import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { sanitizeUntrustedText } from '../lib/analyzer';
import type { CriterionAssessment } from '../types';
import { EvidenceInspector } from './EvidenceInspector';

afterEach(cleanup);

describe('EvidenceInspector', () => {
  it('renders PR claims and review notes as inspectable context, never verification', () => {
    const hostileClaim = sanitizeUntrustedText(
      '<img src=x onerror="globalThis.pwned=true"> The author says all tests pass.',
    );
    const assessment: CriterionAssessment = {
      criterion: {
        id: 'AC-1',
        title: 'Verify export behavior',
        requirement: 'Verify export behavior with a passing test.',
        requiredEvidence: ['passing-test'],
        source: 'Issue acceptance criterion',
      },
      state: 'Unverified',
      rationale: 'No direct evidence verifies this criterion.',
      supportingEvidence: [],
      contradictingEvidence: [],
      nonVerifyingEvidence: [
        {
          id: 'CLAIM-1',
          criterionIds: ['AC-1'],
          kind: 'pr_description',
          polarity: 'supports',
          strength: 'claim',
          summary: hostileClaim,
        },
        {
          id: 'REVIEW-1',
          criterionIds: ['AC-1'],
          kind: 'review_note',
          polarity: 'supports',
          strength: 'direct',
          summary: 'A reviewer says this is ready.',
        },
      ],
      coveredRequirements: [],
      missingRequirements: ['passing-test'],
      confidence: 'low',
    };

    render(<EvidenceInspector assessment={assessment} index={0} />);

    expect(screen.getByText('PR claims and review notes')).toBeInTheDocument();
    expect(screen.getByText('PR description')).toBeInTheDocument();
    expect(screen.getByText('Review note')).toBeInTheDocument();
    expect(screen.getAllByText('Context only — does not verify acceptance')).toHaveLength(3);
    expect(screen.getByText(hostileClaim)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.innerHTML).not.toContain('globalThis.pwned=true"></img>');
  });
});
