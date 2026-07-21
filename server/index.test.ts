// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { analyzeIssueToPr } from '../src/lib/analyzer';
import { parseGitHubIssuePullPair } from '../src/lib/github-url';
import {
  buildAnalysisInput,
  buildContentSecurityPolicy,
  extractCriteria,
  LiveAnalysisCoordinator,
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

  it('keeps production scripts strict while allowing the Vite refresh bootstrap in development', () => {
    const productionPolicy = buildContentSecurityPolicy(true);
    const developmentPolicy = buildContentSecurityPolicy(false);

    expect(productionPolicy).toContain("script-src 'self'");
    expect(productionPolicy).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(productionPolicy).not.toContain(' ws: wss:');

    expect(developmentPolicy).toContain("script-src 'self' 'unsafe-inline'");
    expect(developmentPolicy).toContain("style-src 'self' 'unsafe-inline'");
    expect(developmentPolicy).toContain("connect-src 'self' ws: wss:");
  });
});

describe('live evidence collection', () => {
  it('coalesces duplicate work and bounds concurrent uncached analyses', async () => {
    const coordinator = new LiveAnalysisCoordinator<string>(2);
    let firstCalls = 0;
    let secondCalls = 0;
    let resolveFirst!: (value: string) => void;
    let resolveSecond!: (value: string) => void;
    const firstWork = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const secondWork = new Promise<string>((resolve) => {
      resolveSecond = resolve;
    });

    const first = coordinator.run('owner/repo#1:2', () => {
      firstCalls += 1;
      return firstWork;
    });
    const duplicate = coordinator.run('owner/repo#1:2', () => {
      firstCalls += 1;
      return Promise.resolve('duplicate');
    });
    const second = coordinator.run('owner/repo#3:4', () => {
      secondCalls += 1;
      return secondWork;
    });
    const busy = coordinator.run('owner/repo#5:6', () => Promise.resolve('third'));

    expect(duplicate).toBe(first);
    await expect(busy).rejects.toMatchObject({
      status: 503,
      code: 'LIVE_ANALYSIS_BUSY',
      details: { retryAfterSeconds: 5 },
    });

    resolveFirst('first');
    resolveSecond('second');
    await expect(Promise.all([first, duplicate, second])).resolves.toEqual([
      'first',
      'first',
      'second',
    ]);
    expect(firstCalls).toBe(1);
    expect(secondCalls).toBe(1);

    await expect(
      coordinator.run('owner/repo#5:6', () => Promise.resolve('third')),
    ).resolves.toBe('third');
  });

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

  it('keeps matching live positive artifacts contextual instead of manufacturing support', () => {
    const pair = parseGitHubIssuePullPair(
      'https://github.com/example/security/issues/42',
      'https://github.com/example/security/pull/43',
    );
    const input = buildAnalysisInput(
      pair,
      {
        number: 42,
        title: 'Redact bearer tokens',
        body: [
          'Acceptance criteria:',
          '- Redact bearer tokens and cover bearer token redaction with a regression test.',
        ].join('\n'),
      },
      {
        number: 43,
        title: 'fix: redact bearer tokens',
        body: 'Bearer token redaction is complete.',
        changed_files: 2,
        commits: 1,
        base: { ref: 'main' },
        head: { ref: 'fix/bearer-redaction', sha: 'a'.repeat(40) },
      },
      [
        {
          filename: 'src/auth/redact-bearer-tokens.ts',
          status: 'modified',
          additions: 8,
          deletions: 1,
          patch: '+ redact bearer tokens before export',
        },
        {
          filename: 'tests/bearer-token-redaction.test.ts',
          status: 'added',
          additions: 18,
          deletions: 0,
          patch: '+ verify bearer token redaction in a regression test',
        },
      ],
      [],
      [],
      [],
      {
        statuses: [
          {
            context: 'bearer token regression',
            state: 'success',
            description: 'Bearer token regression passed.',
          },
        ],
      },
      {
        check_runs: [
          {
            name: 'bearer token regression',
            status: 'completed',
            conclusion: 'success',
            output: { summary: 'Bearer token regression passed.' },
          },
        ],
      },
    );

    const livePositiveContext = input.evidence.filter(
      (item) => item.polarity === 'supports',
    );
    expect(livePositiveContext.length).toBeGreaterThan(0);
    expect(
      livePositiveContext.every(
        (item) => item.strength !== 'direct' && (item.coverage ?? []).length === 0,
      ),
    ).toBe(true);
    expect(
      input.evidence
        .filter((item) => item.id.startsWith('file-'))
        .every(
          (item) =>
            item.polarity === 'neutral' &&
            item.strength === 'indirect' &&
            (item.coverage ?? []).length === 0,
        ),
    ).toBe(true);

    const result = analyzeIssueToPr(input);
    expect(result.assessments).toHaveLength(1);
    expect(result.assessments[0].state).toBe('Unverified');
    expect(result.brief.counts).toMatchObject({
      Supported: 0,
      Partial: 0,
      Unverified: 1,
      Contradicted: 0,
    });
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
