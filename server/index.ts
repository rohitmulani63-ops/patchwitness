import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { analyzeIssueToPr } from '../src/lib/analyzer.js';
import {
  GitHubUrlError,
  parseGitHubIssuePullPair,
  type GitHubIssuePullPair,
} from '../src/lib/github-url.js';
import type { AnalysisInput, AnalysisResult } from '../src/types.js';

export const MAX_REQUEST_BYTES = 16 * 1024;
export const UPSTREAM_TIMEOUT_MS = 15_000;
export const MAX_CONCURRENT_LIVE_ANALYSES = 2;
export const LIVE_ANALYSIS_RETRY_AFTER_SECONDS = 5;

const MAX_GITHUB_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_CRITERIA = 12;
const MAX_EVIDENCE_DETAIL = 3_000;
const CACHE_TTL_MS = 2 * 60 * 1000;
const USER_AGENT = 'PatchWitness/0.1 (public GitHub evidence analyzer)';
const API_VERSION = '2022-11-28';
const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST_ROOT = resolve(PROJECT_ROOT, 'dist');

type JsonRecord = Record<string, unknown>;

interface GitHubUser {
  login?: string;
}

interface GitHubIssue {
  number: number;
  title: string;
  body: string | null;
  html_url?: string;
  user?: GitHubUser;
  pull_request?: unknown;
}

interface GitHubPullRequest {
  number: number;
  title: string;
  body: string | null;
  html_url?: string;
  user?: GitHubUser;
  changed_files?: number;
  commits?: number;
  base?: { ref?: string };
  head?: { ref?: string; sha?: string };
}

interface GitHubFile {
  filename: string;
  status?: string;
  additions?: number;
  deletions?: number;
  changes?: number;
  patch?: string;
}

interface GitHubComment {
  body?: string;
  html_url?: string;
  user?: GitHubUser;
}

interface GitHubCommit {
  sha?: string;
  html_url?: string;
  commit?: { message?: string };
}

interface GitHubCombinedStatus {
  state?: string;
  statuses?: Array<{
    context?: string;
    state?: string;
    description?: string | null;
    target_url?: string | null;
  }>;
}

interface GitHubCheckRuns {
  check_runs?: Array<{
    name?: string;
    status?: string;
    conclusion?: string | null;
    details_url?: string | null;
    output?: { title?: string | null; summary?: string | null; text?: string | null };
  }>;
}

interface OptionalFetch<T> {
  data: T;
  warning?: string;
}

interface CacheEntry {
  expiresAt: number;
  result: AnalysisResult;
}

const resultCache = new Map<string, CacheEntry>();

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: JsonRecord;

  constructor(status: number, code: string, message: string, details?: JsonRecord) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class LiveAnalysisCoordinator<T> {
  private active = 0;
  private readonly inFlight = new Map<string, Promise<T>>();

  constructor(private readonly maxConcurrent: number) {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
      throw new Error('maxConcurrent must be a positive integer.');
    }
  }

  run(key: string, operation: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    if (this.active >= this.maxConcurrent) {
      return Promise.reject(
        new HttpError(
          503,
          'LIVE_ANALYSIS_BUSY',
          'Two live analyses are already collecting GitHub evidence. Retry shortly or use the bundled sample.',
          { retryAfterSeconds: LIVE_ANALYSIS_RETRY_AFTER_SECONDS },
        ),
      );
    }

    this.active += 1;
    let tracked: Promise<T>;
    tracked = Promise.resolve()
      .then(operation)
      .finally(() => {
        this.active -= 1;
        if (this.inFlight.get(key) === tracked) this.inFlight.delete(key);
      });
    this.inFlight.set(key, tracked);
    return tracked;
  }
}

const liveAnalysisCoordinator = new LiveAnalysisCoordinator<AnalysisResult>(
  MAX_CONCURRENT_LIVE_ANALYSES,
);

export function buildContentSecurityPolicy(production: boolean): string {
  return [
    "default-src 'self'",
    "base-uri 'none'",
    `connect-src 'self'${production ? '' : ' ws: wss:'}`,
    "font-src 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "img-src 'self' data:",
    "object-src 'none'",
    `script-src 'self'${production ? '' : " 'unsafe-inline'"}`,
    `style-src 'self'${production ? '' : " 'unsafe-inline'"}`,
  ].join('; ');
}

function setCommonHeaders(response: ServerResponse, production: boolean): void {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Content-Security-Policy', buildContentSecurityPolicy(production));
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  if (response.writableEnded) return;
  const body = JSON.stringify(value);
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Length', Buffer.byteLength(body));
  response.end(body);
}

function sendError(response: ServerResponse, error: unknown): void {
  if (response.writableEnded) return;

  if (error instanceof GitHubUrlError) {
    sendJson(response, 400, {
      error: { code: error.code, message: error.message },
    });
    return;
  }

  if (error instanceof HttpError) {
    const retryAfterSeconds = error.details?.retryAfterSeconds;
    if (
      (error.status === 429 || error.status === 503) &&
      typeof retryAfterSeconds === 'number' &&
      Number.isFinite(retryAfterSeconds)
    ) {
      response.setHeader('Retry-After', String(Math.max(1, Math.ceil(retryAfterSeconds))));
    }
    sendJson(response, error.status, {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  console.error('[PatchWitness] Unexpected request failure:', error);
  sendJson(response, 500, {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'The analysis could not be completed.',
    },
  });
}

async function readJsonBody(request: IncomingMessage): Promise<JsonRecord> {
  const contentType = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use Content-Type: application/json.');
  }

  const declaredLength = Number(request.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    request.resume();
    throw new HttpError(413, 'REQUEST_TOO_LARGE', 'The request body exceeds 16 KiB.');
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_REQUEST_BYTES) {
      request.resume();
      throw new HttpError(413, 'REQUEST_TOO_LARGE', 'The request body exceeds 16 KiB.');
    }
    chunks.push(buffer);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'The request body must contain valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'INVALID_INPUT', 'The request body must be a JSON object.');
  }
  return parsed as JsonRecord;
}

function parseAnalyzeRequest(body: JsonRecord): GitHubIssuePullPair {
  const allowedKeys = new Set(['issueUrl', 'pullRequestUrl']);
  const unexpected = Object.keys(body).filter((key) => !allowedKeys.has(key));
  if (unexpected.length > 0) {
    throw new HttpError(400, 'INVALID_INPUT', `Unexpected field: ${unexpected[0]}.`);
  }
  if (typeof body.issueUrl !== 'string' || typeof body.pullRequestUrl !== 'string') {
    throw new HttpError(
      400,
      'INVALID_INPUT',
      'Both issueUrl and pullRequestUrl must be strings.',
    );
  }
  return parseGitHubIssuePullPair(body.issueUrl, body.pullRequestUrl);
}

function githubApiUrl(pair: GitHubIssuePullPair, suffix: string): URL {
  const owner = encodeURIComponent(pair.issue.owner);
  const repo = encodeURIComponent(pair.issue.repo);
  const url = new URL(`https://api.github.com/repos/${owner}/${repo}${suffix}`);
  if (url.origin !== 'https://api.github.com' || !url.pathname.startsWith('/repos/')) {
    throw new Error('Refused to construct a non-GitHub API URL.');
  }
  return url;
}

async function readBoundedResponse(response: Response): Promise<unknown> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_GITHUB_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new HttpError(
      502,
      'GITHUB_RESPONSE_TOO_LARGE',
      'GitHub returned more data than can be analyzed safely.',
    );
  }

  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_GITHUB_RESPONSE_BYTES) {
      await reader.cancel();
      throw new HttpError(
        502,
        'GITHUB_RESPONSE_TOO_LARGE',
        'GitHub returned more data than can be analyzed safely.',
      );
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(502, 'INVALID_GITHUB_RESPONSE', 'GitHub returned invalid JSON.');
  }
}

async function fetchGitHubJson<T>(url: URL, signal: AbortSignal): Promise<T> {
  if (url.origin !== 'https://api.github.com' || !url.pathname.startsWith('/repos/')) {
    throw new Error('Refused to fetch a non-allowlisted URL.');
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': USER_AGENT,
        'X-GitHub-Api-Version': API_VERSION,
      },
    });
  } catch (error) {
    if (signal.aborted) {
      throw new HttpError(504, 'GITHUB_TIMEOUT', 'GitHub did not respond before the timeout.');
    }
    throw new HttpError(502, 'GITHUB_UNAVAILABLE', 'GitHub could not be reached.');
  }

  if (!response.ok) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    await response.body?.cancel();
    if ((response.status === 403 || response.status === 429) && remaining === '0') {
      const resetSeconds = Number(response.headers.get('x-ratelimit-reset'));
      const details = Number.isFinite(resetSeconds)
        ? { resetAt: new Date(resetSeconds * 1000).toISOString() }
        : undefined;
      throw new HttpError(
        429,
        'GITHUB_RATE_LIMITED',
        'GitHub rate-limited this unauthenticated request. Try again after the reset time.',
        details,
      );
    }
    if (response.status === 404) {
      throw new HttpError(
        404,
        'GITHUB_NOT_FOUND',
        'A repository, issue, or pull request was not found or is not public.',
      );
    }
    throw new HttpError(
      502,
      'GITHUB_API_ERROR',
      `GitHub returned HTTP ${response.status}.`,
    );
  }

  return (await readBoundedResponse(response)) as T;
}

async function optionalFetch<T>(
  label: string,
  fallback: T,
  operation: Promise<T>,
): Promise<OptionalFetch<T>> {
  try {
    return { data: await operation };
  } catch (error) {
    const reason = error instanceof HttpError ? error.message : 'The request failed.';
    return { data: fallback, warning: `${label} unavailable: ${reason}` };
  }
}

function cleanInlineMarkdown(value: string): string {
  return value
    .replace(/<!--.*?-->/g, ' ')
    .replace(/[`*_~]/g, '')
    .replace(/\[([^\]]+)]\([^\s)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}

function requiredEvidenceFor(requirement: string): string[] {
  const required = ['implementation change'];
  if (/\b(test|spec|coverage|regression|verify|validation)\b/i.test(requirement)) {
    required.push('automated test');
  }
  if (/\b(doc|readme|guide|instruction|example)\b/i.test(requirement)) {
    required.push('documentation update');
  }
  if (/\b(ci|check|build|lint|typecheck|workflow)\b/i.test(requirement)) {
    required.push('successful check');
  }
  return required;
}

function isAcceptanceHeading(line: string): boolean {
  const markdownHeading = /^#{1,6}\s+(.+)$/.exec(line);
  if (markdownHeading) {
    return /acceptance|requirement|expected|definition of done|success criteria/i.test(
      markdownHeading[1],
    );
  }

  return /^(?:acceptance(?: criteria)?|requirements?|expected(?: behavior| results?)?|definition of done|success criteria)\s*:?\s*$/i.test(
    line,
  );
}

export function extractCriteria(issue: GitHubIssue): AnalysisInput['criteria'] {
  const body = issue.body ?? '';
  const lines = body.split(/\r?\n/);
  const hasAcceptanceHeading = lines.some((rawLine) =>
    isAcceptanceHeading(rawLine.trim()),
  );
  const candidates: string[] = [];
  let inAcceptanceSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading) {
      inAcceptanceSection = isAcceptanceHeading(line);
      continue;
    }
    if (isAcceptanceHeading(line)) {
      inAcceptanceSection = true;
      continue;
    }
    if (inAcceptanceSection && /^[A-Za-z][^:\n]{0,80}:\s*$/.test(line)) {
      inAcceptanceSection = false;
      continue;
    }

    const task = /^[-*+]\s+\[[ xX]\]\s+(.+)$/.exec(line);
    const listItem = inAcceptanceSection
      ? /^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/.exec(line)
      : null;
    const candidate = (!hasAcceptanceHeading || inAcceptanceSection ? task?.[1] : undefined) ?? listItem?.[1];
    if (candidate) {
      const cleaned = cleanInlineMarkdown(candidate);
      if (cleaned.length >= 3) candidates.push(cleaned);
    }
  }

  if (candidates.length === 0) {
    candidates.push(cleanInlineMarkdown(issue.title));
  }

  const unique = [...new Map(candidates.map((value) => [value.toLowerCase(), value])).values()].slice(
    0,
    MAX_CRITERIA,
  );

  return unique.map((requirement, index) => ({
    id: `criterion-${index + 1}`,
    title: truncate(requirement, 100),
    requirement: truncate(requirement, 500),
    requiredEvidence: requiredEvidenceFor(requirement),
    source: `GitHub issue #${issue.number}`,
  }));
}

function significantTokens(value: string): Set<string> {
  const stopWords = new Set([
    'about',
    'after',
    'before',
    'could',
    'from',
    'have',
    'into',
    'must',
    'should',
    'that',
    'their',
    'there',
    'these',
    'this',
    'through',
    'using',
    'when',
    'where',
    'which',
    'with',
  ]);
  const tokenizable = value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return new Set(
    (tokenizable.match(/[a-z0-9][a-z0-9_-]{2,}/g) ?? []).filter(
      (token) => !stopWords.has(token),
    ),
  );
}

function relatedCriterionIds(
  text: string,
  criteria: AnalysisInput['criteria'],
  minimumMatches = 2,
): string[] {
  const evidenceTokens = significantTokens(text);
  const scored = criteria
    .map((criterion) => {
      let score = 0;
      for (const token of significantTokens(`${criterion.title} ${criterion.requirement}`)) {
        if (evidenceTokens.has(token)) score += 1;
      }
      return { id: criterion.id, score };
    })
    .filter(({ score }) => score >= minimumMatches)
    .sort((left, right) => right.score - left.score)
    .slice(0, 4)
    .map(({ id }) => id);

  // Never attach unrelated evidence merely because the issue has one
  // criterion. No lexical relationship means no evidentiary relationship.
  return scored;
}

function isTestPath(path: string): boolean {
  return /(^|\/|\\)(__tests__|tests?|specs?)(\/|\\|$)|\.(test|spec)\.[^.]+$/i.test(path);
}

function isDocumentationPath(path: string): boolean {
  return /(^|\/|\\)(docs?|readme)(\/|\\|\.|$)|\.(md|mdx|rst)$/i.test(path);
}

export function normalizeCheckConclusion(
  value: string | null | undefined,
): AnalysisInput['pullRequest']['checks'][number]['conclusion'] {
  switch (value?.toLowerCase()) {
    case 'success':
      return 'success';
    case 'failure':
    case 'error':
      return 'failure';
    case 'cancelled':
    case 'timed_out':
    case 'action_required':
    case 'stale':
      return 'unknown';
    case 'neutral':
      return 'neutral';
    case 'skipped':
      return 'skipped';
    default:
      return 'unknown';
  }
}

export function buildAnalysisInput(
  pair: GitHubIssuePullPair,
  issue: GitHubIssue,
  pullRequest: GitHubPullRequest,
  files: GitHubFile[],
  issueComments: GitHubComment[],
  pullComments: GitHubComment[],
  commits: GitHubCommit[],
  combinedStatus: GitHubCombinedStatus,
  checkRuns: GitHubCheckRuns,
): AnalysisInput {
  const criteria = extractCriteria(issue);
  const evidence: Array<AnalysisInput['evidence'][number]> = [];
  let evidenceNumber = 0;
  const nextId = (prefix: string) => `${prefix}-${++evidenceNumber}`;

  const changedFiles = files.slice(0, 100).map((file) => ({
    path: file.filename,
    additions: file.additions ?? 0,
    deletions: file.deletions ?? 0,
    summary: `${file.status ?? 'changed'} · +${file.additions ?? 0} −${file.deletions ?? 0}`,
    ...(file.patch ? { patch: truncate(file.patch, MAX_EVIDENCE_DETAIL) } : {}),
  }));

  for (const file of files.slice(0, 100)) {
    const text = `${file.filename}\n${file.patch ?? ''}`;
    const test = isTestPath(file.filename);
    const documentation = isDocumentationPath(file.filename);
    evidence.push({
      id: nextId('file'),
      criterionIds: relatedCriterionIds(text, criteria),
      kind: test ? 'automated_test' : documentation ? 'documentation' : 'code_change',
      polarity: 'neutral',
      strength: 'indirect',
      summary: `Heuristic candidate match only: ${file.status ?? 'changed'} ${file.filename} (+${file.additions ?? 0}/−${
        file.deletions ?? 0
      })`,
      ...(file.patch ? { detail: truncate(file.patch, MAX_EVIDENCE_DETAIL) } : {}),
      file: file.filename,
      coverage: [],
    });
  }

  for (const commit of commits.slice(0, 100)) {
    const message = commit.commit?.message?.trim();
    if (!message) continue;
    evidence.push({
      id: nextId('commit'),
      criterionIds: relatedCriterionIds(message, criteria, 1),
      kind: 'review_note',
      polarity: 'neutral',
      strength: 'claim',
      summary: `Commit: ${truncate(message.split(/\r?\n/, 1)[0], 180)}`,
      detail: truncate(message, 800),
    });
  }

  const statuses = combinedStatus.statuses ?? [];
  for (const status of statuses.slice(0, 100)) {
    const name = status.context?.trim() || 'Commit status';
    const conclusion = normalizeCheckConclusion(status.state);
    const linkedCriteria = conclusion === 'failure'
      ? relatedCriterionIds(`${name}\n${status.description ?? ''}`, criteria)
      : [];
    const linkedFailure = conclusion === 'failure' && linkedCriteria.length > 0;
    evidence.push({
      id: nextId('status'),
      criterionIds: linkedFailure ? linkedCriteria : criteria.map(({ id }) => id),
      kind: 'ci_check',
      polarity: linkedFailure ? 'contradicts' : conclusion === 'success' ? 'supports' : 'neutral',
      strength: linkedFailure ? 'direct' : conclusion === 'unknown' ? 'claim' : 'indirect',
      summary: `${name}: ${conclusion}${conclusion === 'failure' && !linkedFailure ? ' (not linked to a specific criterion)' : ''}`,
      ...(status.description ? { detail: truncate(status.description, 500) } : {}),
      coverage: [],
    });
  }

  for (const check of (checkRuns.check_runs ?? []).slice(0, 100)) {
    const conclusion = normalizeCheckConclusion(check.conclusion ?? check.status);
    const detail = [check.output?.title, check.output?.summary, check.output?.text]
      .filter((value): value is string => Boolean(value))
      .join('\n');
    const name = check.name?.trim() || 'Check run';
    const linkedCriteria = conclusion === 'failure'
      ? relatedCriterionIds(`${name}\n${detail}`, criteria)
      : [];
    const linkedFailure = conclusion === 'failure' && linkedCriteria.length > 0;
    evidence.push({
      id: nextId('check'),
      criterionIds: linkedFailure ? linkedCriteria : criteria.map(({ id }) => id),
      kind: 'ci_check',
      polarity: linkedFailure ? 'contradicts' : conclusion === 'success' ? 'supports' : 'neutral',
      strength: linkedFailure ? 'direct' : conclusion === 'unknown' ? 'claim' : 'indirect',
      summary: `${name}: ${conclusion}${conclusion === 'failure' && !linkedFailure ? ' (not linked to a specific criterion)' : ''}`,
      ...(detail ? { detail: truncate(detail, 1_000) } : {}),
      coverage: [],
    });
  }

  const discussions: Array<GitHubComment & { evidenceKind: 'pr_description' | 'review_note' }> = [
    ...(pullRequest.body
      ? [
          {
            body: pullRequest.body,
            user: pullRequest.user,
            html_url: pullRequest.html_url,
            evidenceKind: 'pr_description' as const,
          },
        ]
      : []),
    ...issueComments.slice(0, 30).map((comment) => ({ ...comment, evidenceKind: 'review_note' as const })),
    ...pullComments.slice(0, 30).map((comment) => ({ ...comment, evidenceKind: 'review_note' as const })),
  ];
  for (const comment of discussions) {
    const body = comment.body?.trim();
    if (!body) continue;
    evidence.push({
      id: nextId('discussion'),
      criterionIds: relatedCriterionIds(body, criteria, 1),
      kind: comment.evidenceKind,
      polarity: 'neutral',
      strength: 'claim',
      summary: `Discussion by ${comment.user?.login ?? 'unknown author'}`,
      detail: truncate(body, 1_200),
    });
  }

  const normalizedChecks: AnalysisInput['pullRequest']['checks'] = [
    ...statuses.slice(0, 100).map((status) => ({
      name: status.context?.trim() || 'Commit status',
      conclusion: normalizeCheckConclusion(status.state),
      ...(status.description ? { details: truncate(status.description, 500) } : {}),
    })),
    ...(checkRuns.check_runs ?? []).slice(0, 100).map((check) => ({
      name: check.name?.trim() || 'Check run',
      conclusion: normalizeCheckConclusion(check.conclusion ?? check.status),
      ...(check.output?.summary ? { details: truncate(check.output.summary, 500) } : {}),
    })),
  ];

  return {
    issue: {
      repository: pair.repository,
      number: issue.number,
      title: issue.title,
      body: issue.body ?? '',
      url: issue.html_url ?? pair.issue.canonicalUrl,
      author: issue.user?.login,
    },
    pullRequest: {
      repository: pair.repository,
      number: pullRequest.number,
      title: pullRequest.title,
      body: pullRequest.body ?? '',
      url: pullRequest.html_url ?? pair.pullRequest.canonicalUrl,
      author: pullRequest.user?.login,
      baseRef: pullRequest.base?.ref ?? 'unknown',
      headRef: pullRequest.head?.ref ?? 'unknown',
      changedFiles,
      checks: normalizedChecks,
    },
    criteria,
    // The analyzer deliberately rejects orphaned evidence. Keeping unmatched
    // artifacts out is also safer than pretending they verify a requirement.
    evidence: evidence.filter((item) => item.criterionIds.length > 0),
  };
}

function asIssue(value: unknown): GitHubIssue {
  const issue = value as Partial<GitHubIssue>;
  if (!issue || typeof issue !== 'object' || typeof issue.number !== 'number' || typeof issue.title !== 'string') {
    throw new HttpError(502, 'INVALID_GITHUB_RESPONSE', 'GitHub returned an invalid issue payload.');
  }
  return issue as GitHubIssue;
}

function asPullRequest(value: unknown): GitHubPullRequest {
  const pull = value as Partial<GitHubPullRequest>;
  if (!pull || typeof pull !== 'object' || typeof pull.number !== 'number' || typeof pull.title !== 'string') {
    throw new HttpError(
      502,
      'INVALID_GITHUB_RESPONSE',
      'GitHub returned an invalid pull-request payload.',
    );
  }
  return pull as GitHubPullRequest;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function analysisCacheKey(pair: GitHubIssuePullPair): string {
  return `${pair.issue.owner.toLowerCase()}/${pair.issue.repo.toLowerCase()}#${
    pair.issue.number
  }:${pair.pullRequest.number}`;
}

async function collectPublicGitHubPair(
  pair: GitHubIssuePullPair,
  cacheKey: string,
): Promise<AnalysisResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  const signal = controller.signal;

  try {
    const [issueValue, pullValue] = await Promise.all([
      fetchGitHubJson<unknown>(
        githubApiUrl(pair, `/issues/${pair.issue.number}`),
        signal,
      ),
      fetchGitHubJson<unknown>(
        githubApiUrl(pair, `/pulls/${pair.pullRequest.number}`),
        signal,
      ),
    ]);
    const issue = asIssue(issueValue);
    const pullRequest = asPullRequest(pullValue);

    if (issue.pull_request) {
      throw new HttpError(
        422,
        'ISSUE_URL_POINTS_TO_PULL_REQUEST',
        'The issue URL points to a pull request. Provide a standalone issue URL.',
      );
    }
    if (issue.number !== pair.issue.number || pullRequest.number !== pair.pullRequest.number) {
      throw new HttpError(502, 'INVALID_GITHUB_RESPONSE', 'GitHub returned an unexpected resource.');
    }

    const headSha = pullRequest.head?.sha;
    const validHeadSha = typeof headSha === 'string' && /^[0-9a-f]{40}$/i.test(headSha);

    const [filesValue, issueComments, pullComments, commits, combinedStatus, checkRuns] =
      await Promise.all([
        fetchGitHubJson<unknown>(
          githubApiUrl(pair, `/pulls/${pair.pullRequest.number}/files?per_page=100`),
          signal,
        ),
        optionalFetch(
          'Issue comments',
          [] as GitHubComment[],
          fetchGitHubJson<unknown>(
            githubApiUrl(pair, `/issues/${pair.issue.number}/comments?per_page=100`),
            signal,
          ).then(asArray<GitHubComment>),
        ),
        optionalFetch(
          'Pull-request comments',
          [] as GitHubComment[],
          fetchGitHubJson<unknown>(
            githubApiUrl(pair, `/issues/${pair.pullRequest.number}/comments?per_page=100`),
            signal,
          ).then(asArray<GitHubComment>),
        ),
        optionalFetch(
          'Pull-request commits',
          [] as GitHubCommit[],
          fetchGitHubJson<unknown>(
            githubApiUrl(pair, `/pulls/${pair.pullRequest.number}/commits?per_page=100`),
            signal,
          ).then(asArray<GitHubCommit>),
        ),
        validHeadSha
          ? optionalFetch(
              'Commit statuses',
              {} as GitHubCombinedStatus,
              fetchGitHubJson<GitHubCombinedStatus>(
                githubApiUrl(pair, `/commits/${encodeURIComponent(headSha)}/status`),
                signal,
              ),
            )
          : Promise.resolve({
              data: {} as GitHubCombinedStatus,
              warning: 'Commit statuses unavailable: the pull request head SHA was missing.',
            }),
        validHeadSha
          ? optionalFetch(
              'Check runs',
              {} as GitHubCheckRuns,
              fetchGitHubJson<GitHubCheckRuns>(
                githubApiUrl(pair, `/commits/${encodeURIComponent(headSha)}/check-runs?per_page=100`),
                signal,
              ),
            )
          : Promise.resolve({
              data: {} as GitHubCheckRuns,
              warning: 'Check runs unavailable: the pull request head SHA was missing.',
            }),
      ]);

    const files = asArray<GitHubFile>(filesValue);
    const input = buildAnalysisInput(
      pair,
      issue,
      pullRequest,
      files,
      issueComments.data,
      pullComments.data,
      commits.data,
      combinedStatus.data,
      checkRuns.data,
    );
    const analyzed = analyzeIssueToPr(input);
    const warnings = [
      issueComments.warning,
      pullComments.warning,
      commits.warning,
      combinedStatus.warning,
      checkRuns.warning,
      files.length >= 100 || (pullRequest.changed_files ?? 0) > files.length
        ? 'File evidence was capped at the first 100 changed files returned by GitHub.'
        : undefined,
      commits.data.length >= 100 || (pullRequest.commits ?? 0) > commits.data.length
        ? 'Commit evidence was capped at the first 100 commits returned by GitHub.'
        : undefined,
    ].filter((warning): warning is string => Boolean(warning));

    const result: AnalysisResult = {
      ...analyzed,
      guardrails: [
        ...analyzed.guardrails,
        'Source provenance: live public data fetched only from fixed api.github.com REST endpoints.',
        'No repository content was cloned or executed; patches and metadata were analyzed as untrusted text.',
        'Live positive lexical matches are inspection context only; this release returns Unverified unless a specifically linked failed check establishes Contradicted.',
        'A failed CI signal contradicts a criterion only when its name or output has a specific lexical link to that criterion.',
        'GitHub access was unauthenticated and required no API token.',
        ...warnings,
      ],
    };

    if (resultCache.size >= 20) {
      const oldestKey = resultCache.keys().next().value as string | undefined;
      if (oldestKey) resultCache.delete(oldestKey);
    }
    resultCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
    return result;
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

async function analyzePublicGitHubPair(pair: GitHubIssuePullPair): Promise<AnalysisResult> {
  const cacheKey = analysisCacheKey(pair);
  const cached = resultCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.result;
  if (cached) resultCache.delete(cacheKey);

  return liveAnalysisCoordinator.run(cacheKey, () =>
    collectPublicGitHubPair(pair, cacheKey),
  );
}

async function handleAnalyze(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Use POST for /api/analyze.');
  }
  const body = await readJsonBody(request);
  const pair = parseAnalyzeRequest(body);
  const result = await analyzePublicGitHubPair(pair);
  sendJson(response, 200, result);
}

const MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

async function serveProductionAsset(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Only GET and HEAD are supported.');
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'INVALID_PATH', 'The request path is invalid.');
  }
  if (decodedPath.includes('\0') || decodedPath.split('/').includes('..')) {
    throw new HttpError(400, 'INVALID_PATH', 'The request path is invalid.');
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  let filePath = resolve(DIST_ROOT, relativePath);
  const withinDist = filePath === DIST_ROOT || filePath.startsWith(`${DIST_ROOT}${sep}`);
  if (!withinDist) throw new HttpError(404, 'NOT_FOUND', 'Not found.');

  let fileStat;
  try {
    fileStat = await stat(filePath);
  } catch {
    fileStat = null;
  }

  if (!fileStat?.isFile()) {
    if (extname(relativePath) !== '') {
      throw new HttpError(404, 'NOT_FOUND', 'Not found.');
    }
    filePath = resolve(DIST_ROOT, 'index.html');
    try {
      fileStat = await stat(filePath);
    } catch {
      throw new HttpError(
        503,
        'BUILD_NOT_FOUND',
        'The production build is missing. Run npm run build first.',
      );
    }
  }

  response.statusCode = 200;
  response.setHeader('Content-Type', MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream');
  response.setHeader('Content-Length', fileStat.size);
  response.setHeader(
    'Cache-Control',
    filePath.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
  );
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(filePath).on('error', (error) => sendError(response, error)).pipe(response);
}

export function resolveListenHost(
  production: boolean,
  configuredHost = process.env.HOST,
): string {
  if (!production) return '127.0.0.1';
  return configuredHost?.trim() || '0.0.0.0';
}

export async function startServer(): Promise<void> {
  const production = process.env.NODE_ENV === 'production';
  const vite = production
    ? null
    : await import('vite').then(({ createServer: createViteServer }) =>
        createViteServer({ server: { middlewareMode: true }, appType: 'spa' }),
      );

  const server = createServer((request, response) => {
    setCommonHeaders(response, production);
    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
    } catch (error) {
      sendError(response, new HttpError(400, 'INVALID_URL', 'The request URL is invalid.'));
      return;
    }

    if (requestUrl.pathname === '/api/analyze') {
      if (requestUrl.search !== '') {
        sendError(response, new HttpError(400, 'INVALID_URL', 'API query parameters are not supported.'));
        return;
      }
      void handleAnalyze(request, response).catch((error) => sendError(response, error));
      return;
    }

    if (requestUrl.pathname.startsWith('/api/')) {
      sendError(response, new HttpError(404, 'API_NOT_FOUND', 'API endpoint not found.'));
      return;
    }

    if (vite) {
      vite.middlewares(request, response, (error?: unknown) => {
        if (error) sendError(response, error);
        else if (!response.writableEnded) {
          sendError(response, new HttpError(404, 'NOT_FOUND', 'Not found.'));
        }
      });
      return;
    }

    void serveProductionAsset(request, response, requestUrl.pathname).catch((error) =>
      sendError(response, error),
    );
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 20_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 100;

  const rawPort = Number(process.env.PORT ?? 5173);
  const port = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65_535 ? rawPort : 5173;
  const host = resolveListenHost(production);
  await new Promise<void>((resolveReady, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolveReady();
    });
  });
  const displayHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  console.log(`PatchWitness listening on http://${displayHost}:${port}`);
}

const entryFile = process.argv[1] ? resolve(process.argv[1]) : '';
if (entryFile === fileURLToPath(import.meta.url)) {
  startServer().catch((error) => {
    console.error('[PatchWitness] Failed to start:', error);
    process.exitCode = 1;
  });
}
