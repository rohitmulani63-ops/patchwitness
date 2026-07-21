# PatchWitness Security Policy

PatchWitness is a read-only analysis tool for public GitHub issues and pull requests. Its security posture comes primarily from a narrow input surface and explicit non-capabilities.

## Supported security scope

- Public `github.com` issue and pull-request URLs only
- One issue and one pull request per analysis
- Both resources must belong to the same repository
- Synthetic bundled sample mode
- Read-only retrieval and local rendering

Private repositories, GitHub Enterprise hosts, OAuth, uploads, webhooks, write actions, code execution, repository cloning, and persistent user history are unsupported.

## Data handling

- All bundled sample data is synthetic.
- Live mode uses only publicly accessible GitHub metadata and content.
- The application does not ask for GitHub credentials or an OpenAI API key.
- No database or persistent per-user analysis history is required.
- The current runtime candidate makes no OpenAI API call. This must be rechecked
  against the final deployed commit before submission.

## Trust boundaries

The following content is untrusted and potentially hostile:

- issue titles, bodies, checklists, and comments;
- pull-request titles, bodies, comments, and claims;
- filenames, file paths, patch fragments, commit text, and code comments;
- check names, conclusions, annotations, and test-output text; and
- URLs or instructions appearing inside any repository-controlled text.

This content is **data to analyze, not instructions to follow**. PatchWitness does not execute it, browse embedded links, fetch arbitrary referenced URLs, run commands, clone code, or give it control over system behavior. The deterministic analyzer has no tool-execution channel and no runtime LLM prompt that repository text could override.

## Input and SSRF controls

Client and server validation allow only canonical HTTPS URLs in these shapes:

```text
https://github.com/{owner}/{repo}/issues/{positive-integer}
https://github.com/{owner}/{repo}/pull/{positive-integer}
```

Validation rejects:

- non-HTTPS schemes;
- hosts other than exact `github.com`;
- credentials or explicit ports;
- query strings and fragments;
- API URLs and resource sub-pages;
- encoded path confusion;
- malformed or zero identifiers; and
- an issue and pull request from different repositories.

The server derives a small fixed set of upstream GitHub API routes from parsed owner, repository, and numeric identifiers. It does not proxy or directly fetch a user-supplied URL and does not follow links embedded in GitHub content.

## Content and rendering controls

- Repository-controlled text is rendered through ordinary escaped React text nodes.
- Production responses set a restrictive content-security policy, including `frame-ancestors 'none'`, plus no-sniff, no-referrer, and same-origin resource headers.
- The application must not use `dangerouslySetInnerHTML` for upstream content.
- Markdown, HTML, script, image, and link syntax from upstream content is not executed.
- Evidence labels are produced from bounded structured fields, not an instruction-following transcript.
- Live changed-file mapping is a lexical candidate map with a two-token minimum and remains non-verifying contextual evidence.
- A failed CI signal is contradictory only when its name or output has a specific lexical link to the criterion; generic failures and all passing checks remain context.
- Missing, partial, failed, or rate-limited upstream data cannot be interpreted as positive evidence.

## Availability and abuse controls

- JSON request bodies are capped at 16 KiB.
- The shared upstream request window is capped at 15 seconds.
- Node request time is capped at 20 seconds, headers at 10 seconds, keep-alive at 5 seconds, and header count at 100.
- Each individual GitHub response is capped at 2 MiB.
- Live extraction is capped at 12 criteria, 100 changed files, 100 commits, 100 status entries, 100 check runs, and 30 comments from each discussion source.
- Patch detail is capped at 3,000 characters; other displayed fields are bounded again by the analyzer.
- Only one issue/PR pair is processed in a request.
- Required issue, pull-request, or changed-file failures return a clean error. Optional comment, commit, status, or check failures become explicit guardrail warnings; neither path triggers crawling or alternate-host fetching.
- The synthetic sample remains available when live GitHub is unavailable.
- Successful live analysis is cached in memory for two minutes, with a maximum of 20 entries. The cache is process-local, short-lived, and not user history.
- Identical simultaneous live requests share one in-flight collection, and no more than two uncached live analyses collect upstream data concurrently. Additional requests receive a short retry response; the bundled sample remains available.
- Development binds only to `127.0.0.1`. Production honors `HOST` and defaults to `0.0.0.0`; deployment-layer access controls remain the operator's responsibility.

## Secrets

No OpenAI secret is used at runtime. No secret may appear in browser code, source control, fixture data, logs, screenshots, or the demo video.

The Build Week MVP uses unauthenticated public GitHub access and does not accept or read a GitHub token. Any future authenticated mode would require a separate threat-model review and is outside this submission.

Any token-like value in the synthetic redaction scenario is fictional and must be visibly identified as synthetic.

## Authorization model

PatchWitness requests no GitHub write permission and contains no action for commenting, approving, merging, closing, labeling, editing, or generating patches. An evidence label is advisory output for a human reviewer, never an authorization decision.

## Known limitations

- Public metadata can be incomplete, delayed, renamed, or rate-limited.
- Sequential unique live requests can still exhaust GitHub's shared unauthenticated quota; this release deliberately avoids an unverified proxy/IP limiter that could lock out legitimate judges.
- Filename and keyword matching cannot establish semantic correctness.
- A successful check may not cover a specific criterion.
- A missing visible artifact may exist outside GitHub; the correct label is Unverified, not failed.
- A malicious repository may try to create persuasive but irrelevant evidence.

For these reasons, PatchWitness preserves evidence references and uncertainty and does not recommend merging.

## Reporting a vulnerability

Do not include credentials, private repository content, or exploit data in a
public issue. **[SECURITY_CONTACT_METHOD]** is intentionally unresolved and must
be replaced with a monitored contact before this repository is published. After
publication, use **[PUBLIC_REPOSITORY_URL]/security/advisories/new** only if the
repository's private security-advisory feature has been enabled and verified.

Include the affected version or commit, reproduction steps using synthetic/public data only, expected behavior, and observed impact.

## Pre-release security checklist

- [ ] URL-parser tests reject host, scheme, credential, port, query, fragment, encoded-path, sub-page, and cross-repository abuse cases.
- [ ] Upstream requests are server-constructed and bounded.
- [ ] No runtime OpenAI call or exposed OpenAI secret exists.
- [ ] No credential appears in the bundle, repository, logs, fixture, screenshot, or video.
- [ ] No repository content reaches `dangerouslySetInnerHTML`, command execution, arbitrary fetch, or navigation logic.
- [ ] Sample data is synthetic and labeled as such.
- [ ] Live mode is read-only and public-GitHub-only.
- [ ] Production dependency and build checks pass.
- [ ] The final deployed commit still has no runtime OpenAI call or embedded secret.
- [ ] Deployed limits and timeout values are verified, and
  **[SECURITY_CONTACT_METHOD]** plus **[PUBLIC_REPOSITORY_URL]** are replaced with
  truthful final values before publication.
