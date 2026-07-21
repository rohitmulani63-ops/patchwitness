import { describe, expect, it } from 'vitest';

import {
  GitHubUrlError,
  parseGitHubIssuePullPair,
  parseGitHubIssueUrl,
  parseGitHubPullUrl,
  parseGitHubResourceUrl,
} from './github-url';

describe('parseGitHubResourceUrl', () => {
  it('parses canonical public issue and pull-request URLs', () => {
    expect(parseGitHubIssueUrl('https://github.com/openai/codex/issues/123')).toEqual({
      kind: 'issue',
      owner: 'openai',
      repo: 'codex',
      number: 123,
      repository: 'openai/codex',
      canonicalUrl: 'https://github.com/openai/codex/issues/123',
    });

    expect(parseGitHubPullUrl('https://github.com/OpenAI/codex/pull/456/')).toMatchObject({
      kind: 'pull',
      owner: 'OpenAI',
      repo: 'codex',
      number: 456,
      canonicalUrl: 'https://github.com/OpenAI/codex/pull/456',
    });
  });

  it.each([
    'http://github.com/openai/codex/issues/1',
    'https://github.com.evil.example/openai/codex/issues/1',
    'https://evil.example/github.com/openai/codex/issues/1',
    'https://user@github.com/openai/codex/issues/1',
    'https://github.com:444/openai/codex/issues/1',
    'https://api.github.com/repos/openai/codex/issues/1',
    'https://github.com/openai/codex/issues/1?tab=activity',
    'https://github.com/openai/codex/issues/1#comment',
    'https://github.com/openai/codex/issues/1/comments',
    'https://github.com/openai/codex/pull/1/files',
    'https://github.com/openai%2Fevil/codex/issues/1',
    'https://github.com/openai/codex/issues/../pull/1',
    'https://github.com/openai/codex/issues/%2e%2e/pull/1',
    'https://github.com/openai/codex/issues/0',
    'https://github.com/openai/codex/issues/01',
    ' https://github.com/openai/codex/issues/1',
  ])('rejects non-allowlisted URL %s', (url) => {
    expect(() => parseGitHubResourceUrl(url)).toThrow(GitHubUrlError);
  });

  it('rejects a valid GitHub URL of the wrong resource kind', () => {
    expect(() => parseGitHubIssueUrl('https://github.com/openai/codex/pull/1')).toThrow(
      expect.objectContaining({ code: 'WRONG_RESOURCE_KIND' }),
    );
    expect(() => parseGitHubPullUrl('https://github.com/openai/codex/issues/1')).toThrow(
      expect.objectContaining({ code: 'WRONG_RESOURCE_KIND' }),
    );
  });
});

describe('parseGitHubIssuePullPair', () => {
  it('accepts an issue and pull request in the same repository case-insensitively', () => {
    const pair = parseGitHubIssuePullPair(
      'https://github.com/OpenAI/Codex/issues/10',
      'https://github.com/openai/codex/pull/11',
    );

    expect(pair.issue.number).toBe(10);
    expect(pair.pullRequest.number).toBe(11);
    expect(pair.repository).toBe('OpenAI/Codex');
  });

  it('rejects two otherwise valid URLs from different repositories', () => {
    expect(() =>
      parseGitHubIssuePullPair(
        'https://github.com/openai/codex/issues/10',
        'https://github.com/openai/openai-node/pull/11',
      ),
    ).toThrow(expect.objectContaining({ code: 'REPOSITORY_MISMATCH' }));
  });
});
