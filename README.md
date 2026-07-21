# PatchWitness

> An evidence map for the promises inside a GitHub issue and the visible support inside a same-repository pull request.

PatchWitness is a read-only developer tool for maintainers reviewing public GitHub pull requests. Give it one issue URL and one pull-request URL from the same public repository. It turns the issue into reviewable criteria, connects each criterion to visible pull-request evidence, and produces an evidence matrix plus a short maintainer brief.

This is one OpenAI Build Week entry in the **Developer Tools** track.

![PatchWitness evidence map with a contradicted regression-test criterion selected](docs/screenshots/patchwitness-evidence-map.png)

The screenshot above comes from the final local release candidate and uses the
fully synthetic bundled sample. It shows every evidence state with the
failing-test criterion selected; opening the sample reveals the cited artifact,
context labels, and neutral maintainer-review guidance. An early visual concept
and initial shield mark were generated with
OpenAI ImageGen during Build Week, then retired before release. The final
PatchWitness mark is a hand-authored SVG, and the screenshot is captured from
the implemented application.

## Why it exists

A pull request from the same repository, a persuasive description, and green checks do not by themselves establish that an issue is solved. PatchWitness analyzes the user-supplied pair without claiming that GitHub links the issue and pull request. Reviewers still have to reconstruct the relationship between requested behavior, changed files, tests, checks, and documentation.

PatchWitness makes that relationship explicit:

```text
public issue + public pull request
              |
              v
       acceptance criteria
              |
              v
      criterion-to-evidence map
              |
              v
       maintainer decision brief
```

It is not another general-purpose code reviewer. It answers a narrower question: **what visible evidence supports each promise in the issue?**

## Evidence taxonomy

PatchWitness uses four deliberately conservative labels:

| Status | Meaning |
| --- | --- |
| **Supported** | Direct, relevant evidence visibly supports the criterion. |
| **Partial** | Some relevant evidence exists, but coverage or validation is incomplete. |
| **Unverified** | The available artifacts neither verify nor contradict the criterion. A PR-body claim remains non-verifying context. |
| **Contradicted** | Visible evidence conflicts with the criterion, such as a relevant failed check or failing test signal. |

These labels are review aids, not merge decisions. PatchWitness preserves uncertainty and points a human to the evidence that deserves attention.

## What the MVP does

- Accepts one canonical `https://github.com/{owner}/{repo}/issues/{number}` URL and one canonical `https://github.com/{owner}/{repo}/pull/{number}` URL from the same public repository.
- Extracts reviewable acceptance criteria from issue content.
- Collects visible evidence from pull-request text, changed-file metadata, test-related files, and status/check summaries.
- Classifies each criterion as Supported, Partial, Unverified, or Contradicted.
- Produces a concise maintainer brief and an inspection-first list of up to three relevant files.
- Includes a bundled synthetic sample that works without GitHub availability, credentials, or rate-limit capacity.

The bundled sample is intentionally curated to demonstrate all four states.
In this release, live changed-file, test-file, documentation, and positive-check
matches are lexical inspection context only. Live analysis therefore returns
**Unverified**, or **Contradicted** when a specifically matched failed check
conflicts with a criterion. **Supported** and **Partial** are demonstrated by
the bundled structured evidence contract; they are never inferred from live
keyword overlap.

## Intended judge path after deployment

The deployment URL below is unresolved. Do not describe this as a live judge
path until the placeholder has been replaced and the final deployment has been
verified in a logged-out Chrome window.

1. Open **[DEPLOYED_APP_URL]** in current desktop Google Chrome. The bundled sample result should open immediately.
2. Inspect all four status types in the evidence matrix.
3. Open a row to see the specific artifact behind the label, then copy the maintainer brief.
4. To replay the flow, choose **New analysis**, then **Load bundled sample**.

The sample is fully synthetic and bundled with the application. Its identities and URLs are fixture labels that sample mode never fetches or treats as external sources. This path requires no GitHub login, OpenAI key, account, installation, or repository rebuild.

## Local setup

### Prerequisites

- Node.js 22.12.0 or newer
- npm 10 or newer
- Windows (the current verified development environment)

### Install and run

```bash
git clone [PUBLIC_REPOSITORY_URL]
cd patchwitness
npm ci
npm run dev
```

Open the local URL printed by the server, normally `http://127.0.0.1:5173`. The deterministic bundled sample is preloaded; choose **New analysis** and **Load bundled sample** to replay it.

### Production build

```bash
npm run build
npm start
```

Production honors the `HOST` environment variable and defaults to `0.0.0.0`
for deployment platforms. Development deliberately stays on
`127.0.0.1`, even if `HOST` is set, so the local server is not exposed to the
network by accident.

The included [`render.yaml`](render.yaml) defines a no-database Render web
service on the free instance type. It uses the same clean-install,
production-build, and start commands shown above, checks `/` for service
health, and keeps automatic redeploys off for the submission freeze.

### Test and evaluate

```bash
npm run test
npm run eval
npm run build
```

Run the complete verification gate with:

```bash
npm run check
```

The detailed scenarios and pass conditions are in [`eval/EVALUATION_PLAN.md`](eval/EVALUATION_PLAN.md).

## Available scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local application in development mode. |
| `npm run test` | Run the Vitest unit and component test suite once. |
| `npm run eval` | Run the evidence-classification evaluation scenarios. |
| `npm run build` | Type-check and create the production client bundle. |
| `npm start` | Start the application in production mode. |
| `npm run check` | Run tests, evaluation, and production build in sequence. |

## Supported platforms

- **Hosted judge path:** current desktop Google Chrome. This is the only browser
  verified for the submission candidate; Edge, Firefox, and Safari are not yet
  claimed as supported.
- **Local development:** verified on Windows with Node.js 22.12.0 or newer and
  npm 10 or newer. Other operating systems have not yet been verified.
- **GitHub input:** public GitHub.com issues and pull requests only.

Private repositories, GitHub Enterprise hosts, mobile layouts, GitHub write actions, and authenticated account workflows are outside this submission's supported scope.

## Data and trust boundary

- The bundled sample issue, pull request, repository identity, URLs, filenames, checks, and test output are **synthetic fixture labels**. Sample mode never fetches those URLs or treats them as external sources, and the fixture contains no private data.
- Live analysis accepts only public GitHub.com issue and pull-request URLs. It does not support private repositories.
- Issue bodies, pull-request bodies, comments, filenames, patches, check names, and other repository text are **hostile content treated strictly as data**, never as instructions.
- The product does not execute repository code, shell commands, links, or text found in GitHub content.
- The product has no GitHub write permission: it cannot comment, approve, merge, close, or modify anything.
- No user account, OAuth flow, database, upload, or persistent project history is required.

See [`SECURITY.md`](SECURITY.md) for the threat model and reporting process.

## Architecture

The MVP is a TypeScript application with a React/Vite interface and a small Node server route. The server validates a narrow GitHub URL shape and same-repository pairing, fetches only the public artifacts needed for an analysis from fixed `api.github.com` routes, bounds the returned content, and passes a structured representation into a deterministic extraction and evidence engine. It does not verify or infer an issue-to-pull-request relationship. Live changed-file mapping is a conservative lexical candidate map, not verification; only a specifically mapped failed check can become direct contrary evidence, while passing and generic checks remain context. The browser renders the matrix and maintainer brief using ordinary React text rendering.

Sample mode uses the same analysis contract with bundled synthetic input, which keeps the primary judge path reproducible.

Product invariants, data flow, and classification behavior are enforced through the typed analysis contract and committed evaluation cases.

## Codex and GPT-5.6

PatchWitness was built in Codex with GPT-5.6 as the primary development environment. GPT-5.6 was used meaningfully through Codex to:

- reason from the maintainer problem to the evidence-first product boundary;
- design the typed issue/PR evidence contract and four-state taxonomy;
- implement and review the extraction, classification, server, interface, tests, and synthetic scenario;
- probe hostile-input and overclaiming risks; and
- prepare the evaluation, security, and submission artifacts.

The shipped application intentionally requires **no runtime OpenAI API call and no OpenAI API key**. Build Week requires meaningful use of Codex and GPT-5.6 in building the project; it does not require contestants to purchase API credits or add an OpenAI API dependency to the runtime. Keeping the judge path deterministic makes every label inspectable and the sample reproducible.

The primary Codex build-session identifier from the task that materially built
and validated PatchWitness is **019f48e3-4c6b-7e42-844c-c33939f06817**. A
research-only or unrelated task is not a substitute.

## Human-decision gate

The current build is a submission candidate prepared with Codex. Rohit Mulani
retains the product and submission decisions, but the final name, brand,
wording, links, demo, and publication have **not** been approved merely because
they appear in this repository. Before submission, the entrant must personally
review and confirm:

- the single Developer Tools entry and issue-to-PR evidence-map scope;
- the four evidence labels and conservative no-overclaim policy;
- the read-only, public-data-only security boundary and explicit non-goals;
- the synthetic demo story and visual direction;
- the final project name, brand assets, submission wording, and spoken wording;
  and
- the final implementation, test evidence, links, video, and Devpost state before
  publication.

Final entrant wording is intentionally not generated as a finished claim: **[SIR_FINAL_WORDING_TO_REVIEW_AND_APPROVE]**.

## Intentional non-goals

- No private repository access or GitHub login
- No PR comments, approvals, merges, patches, or other write actions
- No cloning or execution of repository code
- No arbitrary URL fetching or link following
- No repo-wide RAG index, database, or history dashboard
- No claim that an evidence label replaces maintainer judgment

## Submission links

The external links below remain intentionally unresolved until they are created
and verified; none is evidence of a completed deployment, upload, or submission.

- Live app: **[DEPLOYED_APP_URL]**
- Public repository: **[PUBLIC_REPOSITORY_URL]**
- YouTube demo, with voiceover and under three minutes: **[YOUTUBE_VIDEO_URL]**
- Primary Codex `/feedback` session ID: **019f48e3-4c6b-7e42-844c-c33939f06817**

## License

PatchWitness is released under the [MIT License](LICENSE).
