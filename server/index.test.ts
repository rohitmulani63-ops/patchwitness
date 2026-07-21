// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { analyzeIssueToPr } from '../src/lib/analyzer';
import { parseGitHubIssuePullPair } from '../src/lib/github-url';
import {
  buildAnalysisInput,
  extractCriteria,
  normalizeCheckConclusion,
  resolveListenHost,
} from './index';

describe('server runtime configuration', () => {
  it('keeps development on loopback and gives production a deployable host', () => {
    expect(resolveListenHost(false, undefined)).toBe('127.0.0.1');
    expect(resolveListenHost(false, '192.0.2.10')).toBe('127.0.0.1');
    expect(resolveListenHost(true, undefined)).toBe('0.0.0.0');
    expect(resolveListenHost(true, ' 192.0.2.10 ')).toBe('192.0.2.10');
  });
});

describe('live evidence collection', () => {
  it('keeps inconclusive CI outcomes contextual instead of contradictory', () => {
    expect(normalizeCheckConclusion('failure')).toBe('failure');
    expect(normalizeCheckConclusion('error')).toBe('failure');
    for (const outcome of ['cancelled', 'timed_out', 'action_required', 'stale']) {
      expect(normalizeCheckConclusion(outcome)).toBe('unknown');
    }
  });

  it('extracts bullets below a plain Acceptance criteria label', () => {
    const criteria = extractCriteria({
      number: 42,
      title: 'Harden bearer validation',
      body: [
        'The endpoint accepts malformed credentials.',
        '',
        'Acceptance criteria:',
        '- Reject malformed bearer credentials.',
        '- Add a regression test for bearer validation.',
        '',
        'Notes:',
        '- This note is not an acceptance criterion.',
      ].join('\n'),
    });

    expect(criteria.map((criterion) => criterion.title)).toEqual([
      'Reject malformed bearer credentials.',
      'Add a regression test for bearer validation.',
    ]);
  });

  it('keeps patch matches and generic checks contextual but links a relevant failed check as contradiction', () => {
    const pair = parseGitHubIssuePullPair(
      'https://github.com/example/security/issues/42',
      'https://github.com/example/security/pull/43',
    );
    const input = buildAnalysisInput(
      pair,
      {
        number: 42,
        title: 'Harden bearer validation',
        body: [
          'Acceptance criteria:',
          '- Reject malformed bearer credentials and require the bearer validation check to pass.',
        ].join('\n'),
      },
      {
        number: 43,
        title: 'fix: validate bearer credentials',
        body: 'Bearer validation is complete.',
        changed_files: 1,
        commits: 1,
        base: { ref: 'main' },
        head: { ref: 'fix/bearer', sha: 'a'.repeat(40) },
      },
      [{
        filename: 'src/auth/bearer-validator.ts',
        status: 'modified',
        additions: 8,
        deletions: 1,
        patch: '+ reject malformed bearer credentials',
      }],
      [],
      [],
      [],
      { statuses: [{ context: 'lint', state: 'success', description: 'Lint passed.' }] },
      {
        check_runs: [
          {
            name: 'bearer validation',
            status: 'completed',
            conclusion: 'failure',
            output: { summary: 'Malformed bearer credentials: expected 401, received 200.' },
          },
          {
            name: 'build',
            status: 'completed',
            conclusion: 'failure',
            output: { summary: 'Compiler exited with status 1.' },
          },
        ],
      },
    );

    const fileEvidence = input.evidence.find((item) => item.id.startsWith('file-'));
    const relevantFailure = input.evidence.find((item) => item.summary === 'bearer validation: failure');
    const genericFailure = input.evidence.find((item) => item.summary.startsWith('build: failure'));

    expect(fileEvidence).toMatchObject({
      polarity: 'neutral',
      strength: 'indirect',
      coverage: [],
    });
    expect(fileEvidence?.summary).toContain('Heuristic candidate match only');
    expect(relevantFailure).toMatchObject({ polarity: 'contradicts', strength: 'direct' });
    expect(genericFailure).toMatchObject({ polarity: 'neutral', strength: 'indirect' });

    const assessment = analyzeIssueToPr(input).assessments[0];
    expect(assessment.state).toBe('Contradicted');
    expect(assessment.contradictingEvidence.map((item) => item.id)).toEqual([
      relevantFailure?.id,
    ]);
    expect(assessment.nonVerifyingEvidence.map((item) => item.id)).toEqual(
      expect.arrayContaining([fileEvidence?.id, genericFailure?.id]),
    );
  });
});
