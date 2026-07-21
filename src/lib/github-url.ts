export type GitHubResourceKind = 'issue' | 'pull';

export type GitHubUrlErrorCode =
  | 'INVALID_GITHUB_URL'
  | 'WRONG_RESOURCE_KIND'
  | 'REPOSITORY_MISMATCH';

export class GitHubUrlError extends Error {
  readonly code: GitHubUrlErrorCode;

  constructor(code: GitHubUrlErrorCode, message: string) {
    super(message);
    this.name = 'GitHubUrlError';
    this.code = code;
  }
}

export interface GitHubResourceRef {
  readonly kind: GitHubResourceKind;
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly repository: string;
  readonly canonicalUrl: string;
}

export interface GitHubIssuePullPair {
  readonly issue: GitHubResourceRef & { readonly kind: 'issue' };
  readonly pullRequest: GitHubResourceRef & { readonly kind: 'pull' };
  readonly repository: string;
}

const MAX_URL_LENGTH = 512;
const OWNER_PATTERN = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?';
const REPO_PATTERN = '[A-Za-z0-9._-]{1,100}';
const RESOURCE_PATH = new RegExp(
  `^/(${OWNER_PATTERN})/(${REPO_PATTERN})/(issues|pull)/([1-9]\\d*)/?$`,
);

function invalid(message: string): never {
  throw new GitHubUrlError('INVALID_GITHUB_URL', message);
}

/**
 * Parse only canonical public github.com issue and pull-request URLs.
 *
 * This intentionally rejects API URLs, enterprise hosts, credentials, query
 * strings, fragments and sub-pages such as `/files`. Callers can therefore
 * construct a small, fixed set of GitHub API routes without following a URL
 * supplied by the user.
 */
export function parseGitHubResourceUrl(
  input: string,
  expectedKind?: GitHubResourceKind,
): GitHubResourceRef {
  if (typeof input !== 'string' || input.length === 0) {
    return invalid('A GitHub URL is required.');
  }
  if (input.length > MAX_URL_LENGTH) {
    return invalid('The GitHub URL is too long.');
  }
  if (input !== input.trim()) {
    return invalid('The GitHub URL cannot contain surrounding whitespace.');
  }

  // Checking the raw authority as well as URL.hostname blocks credentials,
  // explicit ports and lookalike hosts before URL normalization can hide them.
  if (!/^https:\/\/github\.com\//i.test(input)) {
    return invalid('Only HTTPS URLs on github.com are accepted.');
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return invalid('The GitHub URL is malformed.');
  }

  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== 'github.com' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== ''
  ) {
    return invalid('Only HTTPS URLs on github.com are accepted.');
  }
  if (url.search !== '' || url.hash !== '') {
    return invalid('GitHub URLs cannot include a query string or fragment.');
  }

  // Match the original path rather than URL.pathname: the URL constructor
  // normalizes dot segments, which could otherwise turn a non-allowlisted
  // input such as `/issues/../pull/1` into an apparently valid pull URL.
  const pathStart = input.indexOf('/', 'https://'.length);
  const rawPath = input.slice(pathStart);
  const match = RESOURCE_PATH.exec(rawPath);
  if (!match) {
    return invalid('Use a direct GitHub issue or pull-request URL.');
  }

  const [, owner, repo, pathKind, numberText] = match;
  if (!/[A-Za-z0-9_]/.test(repo) || repo === '.' || repo === '..') {
    return invalid('The GitHub repository name is invalid.');
  }

  const number = Number(numberText);
  if (!Number.isSafeInteger(number) || number < 1) {
    return invalid('The issue or pull-request number is invalid.');
  }

  const kind: GitHubResourceKind = pathKind === 'issues' ? 'issue' : 'pull';
  if (expectedKind && kind !== expectedKind) {
    throw new GitHubUrlError(
      'WRONG_RESOURCE_KIND',
      expectedKind === 'issue'
        ? 'The issue URL must point to /issues/{number}.'
        : 'The pull-request URL must point to /pull/{number}.',
    );
  }

  return {
    kind,
    owner,
    repo,
    number,
    repository: `${owner}/${repo}`,
    canonicalUrl: `https://github.com/${owner}/${repo}/${pathKind}/${number}`,
  };
}

export function parseGitHubIssueUrl(
  input: string,
): GitHubResourceRef & { readonly kind: 'issue' } {
  return parseGitHubResourceUrl(input, 'issue') as GitHubResourceRef & {
    readonly kind: 'issue';
  };
}

export function parseGitHubPullUrl(
  input: string,
): GitHubResourceRef & { readonly kind: 'pull' } {
  return parseGitHubResourceUrl(input, 'pull') as GitHubResourceRef & {
    readonly kind: 'pull';
  };
}

export function parseGitHubIssuePullPair(
  issueUrl: string,
  pullRequestUrl: string,
): GitHubIssuePullPair {
  const issue = parseGitHubIssueUrl(issueUrl);
  const pullRequest = parseGitHubPullUrl(pullRequestUrl);

  if (
    issue.owner.toLowerCase() !== pullRequest.owner.toLowerCase() ||
    issue.repo.toLowerCase() !== pullRequest.repo.toLowerCase()
  ) {
    throw new GitHubUrlError(
      'REPOSITORY_MISMATCH',
      'The issue and pull request must belong to the same repository.',
    );
  }

  return { issue, pullRequest, repository: issue.repository };
}
