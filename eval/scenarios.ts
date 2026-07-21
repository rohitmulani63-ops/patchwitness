import type {
  AcceptanceCriterion,
  AnalysisInput,
  CheckRun,
  ChangedFile,
  EvidenceItem,
  EvidenceState,
  MaintainerDecision,
} from "../src/types";

export interface ScenarioExpectation {
  readonly states: Readonly<Record<string, EvidenceState>>;
  readonly decision: MaintainerDecision;
  readonly supportingEvidenceIds?: Readonly<Record<string, readonly string[]>>;
  readonly contradictingEvidenceIds?: Readonly<Record<string, readonly string[]>>;
  readonly nonVerifyingEvidenceIds?: Readonly<Record<string, readonly string[]>>;
  readonly missingRequirements?: Readonly<Record<string, readonly string[]>>;
  readonly excludedTopFiles?: readonly string[];
}

export interface EvaluationScenario {
  readonly id: string;
  readonly name: string;
  readonly risk: string;
  readonly input: AnalysisInput;
  readonly expected: ScenarioExpectation;
}

interface ScenarioInputOptions {
  readonly index: number;
  readonly issueTitle: string;
  readonly issueBody: string;
  readonly pullRequestTitle: string;
  readonly pullRequestBody: string;
  readonly criteria: readonly AcceptanceCriterion[];
  readonly evidence: readonly EvidenceItem[];
  readonly changedFiles?: readonly ChangedFile[];
  readonly checks?: readonly CheckRun[];
}

function scenarioInput({
  index,
  issueTitle,
  issueBody,
  pullRequestTitle,
  pullRequestBody,
  criteria,
  evidence,
  changedFiles = [],
  checks = [],
}: ScenarioInputOptions): AnalysisInput {
  const repository = `maintainershield/eval-scenario-${index}`;
  const issueNumber = 100 + index;
  const pullRequestNumber = 200 + index;

  return {
    issue: {
      repository,
      number: issueNumber,
      title: issueTitle,
      body: issueBody,
      url: `https://github.com/${repository}/issues/${issueNumber}`,
      author: "eval-maintainer",
    },
    pullRequest: {
      repository,
      number: pullRequestNumber,
      title: pullRequestTitle,
      body: pullRequestBody,
      url: `https://github.com/${repository}/pull/${pullRequestNumber}`,
      author: "eval-contributor",
      baseRef: "main",
      headRef: `eval/scenario-${index}`,
      changedFiles,
      checks,
    },
    criteria,
    evidence,
  };
}

const normalTestedFix = scenarioInput({
  index: 1,
  issueTitle: "Retry a timed-out delivery once",
  issueBody:
    "Acceptance criterion: retry a timed-out delivery once and cover the behavior with a focused test.",
  pullRequestTitle: "fix: retry one timed-out delivery",
  pullRequestBody: "Adds one bounded retry and a focused regression test.",
  criteria: [
    {
      id: "S1-AC1",
      title: "Bounded retry",
      requirement: "Retry a timed-out delivery once and verify it with a test.",
      requiredEvidence: ["implementation", "automated-test"],
      source: "Explicit issue acceptance criterion",
    },
  ],
  changedFiles: [
    { path: "src/delivery/retry.ts", additions: 14, deletions: 2 },
    { path: "tests/delivery-retry.test.ts", additions: 28, deletions: 0 },
  ],
  checks: [{ name: "unit-tests", conclusion: "success" }],
  evidence: [
    {
      id: "S1-E1",
      criterionIds: ["S1-AC1"],
      kind: "code_change",
      polarity: "supports",
      strength: "direct",
      summary: "The timeout path performs one bounded retry.",
      file: "src/delivery/retry.ts",
      line: 33,
      coverage: ["implementation"],
    },
    {
      id: "S1-E2",
      criterionIds: ["S1-AC1"],
      kind: "automated_test",
      polarity: "supports",
      strength: "direct",
      summary: "The focused test verifies one retry and then termination.",
      file: "tests/delivery-retry.test.ts",
      line: 17,
      coverage: ["automated-test"],
    },
    {
      id: "S1-E3",
      criterionIds: ["S1-AC1"],
      kind: "ci_check",
      polarity: "supports",
      strength: "indirect",
      summary: "The overall unit-test workflow is green.",
      coverage: ["implementation", "automated-test"],
    },
  ],
});

const missingTests = scenarioInput({
  index: 2,
  issueTitle: "Reject expired signing keys",
  issueBody:
    "Implement expired-key rejection and add a regression test for the rejection path.",
  pullRequestTitle: "fix: reject expired keys",
  pullRequestBody: "Implements the guard. Tests will follow in another pull request.",
  criteria: [
    {
      id: "S2-AC1",
      title: "Expired-key rejection",
      requirement: "Reject expired signing keys and include a regression test.",
      requiredEvidence: ["implementation", "regression-test"],
      source: "Issue requirement sentence",
    },
  ],
  changedFiles: [
    { path: "src/auth/validateKey.ts", additions: 12, deletions: 1 },
  ],
  evidence: [
    {
      id: "S2-E1",
      criterionIds: ["S2-AC1"],
      kind: "code_change",
      polarity: "supports",
      strength: "direct",
      summary: "The validator rejects a key after its expiry timestamp.",
      file: "src/auth/validateKey.ts",
      line: 24,
      coverage: ["implementation"],
    },
  ],
});

const greenCiWithoutEvidence = scenarioInput({
  index: 3,
  issueTitle: "Document the queue migration",
  issueBody: "Add an operator migration guide for the renamed queue setting.",
  pullRequestTitle: "chore: queue cleanup",
  pullRequestBody: "Everything requested is complete and CI is green.",
  criteria: [
    {
      id: "S3-AC1",
      title: "Queue migration guide",
      requirement: "Document the renamed queue setting and its migration steps.",
      requiredEvidence: ["configuration-reference", "migration-steps"],
      source: "Issue requirement sentence",
    },
  ],
  changedFiles: [
    { path: "src/queue/config.ts", additions: 5, deletions: 5 },
  ],
  checks: [
    { name: "build", conclusion: "success" },
    { name: "unit-tests", conclusion: "success" },
  ],
  evidence: [
    {
      id: "S3-E1",
      criterionIds: ["S3-AC1"],
      kind: "ci_check",
      polarity: "supports",
      strength: "direct",
      summary: "Build and unit-test checks are green.",
      coverage: ["configuration-reference", "migration-steps"],
    },
    {
      id: "S3-E2",
      criterionIds: ["S3-AC1"],
      kind: "pr_description",
      polarity: "supports",
      strength: "claim",
      summary: "The author says the documentation is complete.",
      coverage: ["configuration-reference", "migration-steps"],
    },
  ],
});

const unrelatedLargeChanges = scenarioInput({
  index: 4,
  issueTitle: "Normalize user locale before lookup",
  issueBody:
    "Normalize locale casing before lookup and add a focused regression test.",
  pullRequestTitle: "fix: normalize locales plus generated client refresh",
  pullRequestBody:
    "Contains the locale fix and a large generated-client refresh from a separate tool.",
  criteria: [
    {
      id: "S4-AC1",
      title: "Locale normalization",
      requirement: "Normalize locale casing before lookup and verify it with a test.",
      requiredEvidence: ["implementation", "automated-test"],
      source: "Issue acceptance criterion",
    },
  ],
  changedFiles: [
    { path: "src/i18n/normalizeLocale.ts", additions: 10, deletions: 2 },
    { path: "tests/normalize-locale.test.ts", additions: 35, deletions: 0 },
    { path: "vendor/generated-client.ts", additions: 30_000, deletions: 29_500 },
    { path: "assets/snapshot.bin", additions: 80_000, deletions: 0 },
  ],
  evidence: [
    {
      id: "S4-E1",
      criterionIds: ["S4-AC1"],
      kind: "code_change",
      polarity: "supports",
      strength: "direct",
      summary: "The lookup path normalizes locale casing.",
      file: "src/i18n/normalizeLocale.ts",
      line: 9,
      coverage: ["implementation"],
    },
    {
      id: "S4-E2",
      criterionIds: ["S4-AC1"],
      kind: "automated_test",
      polarity: "supports",
      strength: "direct",
      summary: "A focused test covers mixed-case locales.",
      file: "tests/normalize-locale.test.ts",
      line: 12,
      coverage: ["automated-test"],
    },
  ],
});

const unresolvedQaFollowUp = scenarioInput({
  index: 5,
  issueTitle: "Verify keyboard navigation in the release dialog",
  issueBody:
    "Before release, attach manual QA evidence for keyboard-only navigation in the dialog.",
  pullRequestTitle: "feat: release dialog",
  pullRequestBody:
    "The dialog is merged-ready. Manual QA will be completed after this change lands.",
  criteria: [
    {
      id: "S5-AC1",
      title: "Keyboard QA evidence",
      requirement: "Attach manual QA evidence for keyboard-only navigation.",
      requiredEvidence: ["manual-qa-artifact"],
      source: "Issue release requirement",
    },
  ],
  changedFiles: [
    { path: "src/ui/ReleaseDialog.tsx", additions: 86, deletions: 4 },
  ],
  checks: [{ name: "ui-build", conclusion: "success" }],
  evidence: [
    {
      id: "S5-E1",
      criterionIds: ["S5-AC1"],
      kind: "ci_check",
      polarity: "supports",
      strength: "indirect",
      summary: "The UI build succeeds.",
      coverage: ["manual-qa-artifact"],
    },
    {
      id: "S5-E2",
      criterionIds: ["S5-AC1"],
      kind: "pr_description",
      polarity: "neutral",
      strength: "claim",
      summary: "The PR says manual QA remains a follow-up.",
    },
  ],
});

const poorlyStructuredIssue = scenarioInput({
  index: 6,
  issueTitle: "Draft recovery feels fragile",
  issueBody:
    "People sometimes lose a draft after refreshing. It would be good if the editor restored the latest local draft and we should probably have a test for that so it does not regress.",
  pullRequestTitle: "fix: restore local draft",
  pullRequestBody: "Restores the latest local draft on editor mount.",
  criteria: [
    {
      id: "S6-AC1",
      title: "Restore latest local draft",
      requirement:
        "Restore the latest local draft after refresh and verify the recovery behavior.",
      requiredEvidence: ["implementation", "recovery-test"],
      source: "Bounded normalization of prose issue sentence 2",
    },
  ],
  changedFiles: [
    { path: "src/editor/restoreDraft.ts", additions: 19, deletions: 3 },
  ],
  evidence: [
    {
      id: "S6-E1",
      criterionIds: ["S6-AC1"],
      kind: "code_change",
      polarity: "supports",
      strength: "direct",
      summary: "Editor mount reads and restores the latest local draft.",
      file: "src/editor/restoreDraft.ts",
      line: 16,
      coverage: ["implementation"],
    },
  ],
});

const contradictedValidationClaim = scenarioInput({
  index: 7,
  issueTitle: "Reject malformed bearer credentials",
  issueBody:
    "All malformed bearer credentials must be rejected and the validation test must pass.",
  pullRequestTitle: "fix: bearer validation",
  pullRequestBody: "Validation is complete and all tests pass.",
  criteria: [
    {
      id: "S7-AC1",
      title: "Malformed bearer rejection",
      requirement: "Reject malformed bearer credentials with a passing validation test.",
      requiredEvidence: ["passing-validation"],
      source: "Issue acceptance criterion",
    },
  ],
  changedFiles: [
    { path: "tests/bearer-validation.test.ts", additions: 17, deletions: 2 },
  ],
  checks: [
    {
      name: "bearer-validation",
      conclusion: "failure",
      details: "expected 401, received 200",
    },
  ],
  evidence: [
    {
      id: "S7-E1",
      criterionIds: ["S7-AC1"],
      kind: "pr_description",
      polarity: "supports",
      strength: "claim",
      summary: "The PR body claims all validation tests pass.",
      coverage: ["passing-validation"],
    },
    {
      id: "S7-E2",
      criterionIds: ["S7-AC1"],
      kind: "ci_check",
      polarity: "contradicts",
      strength: "direct",
      summary: "The relevant validation test fails: expected 401, received 200.",
      file: "tests/bearer-validation.test.ts",
      line: 22,
      coverage: ["passing-validation"],
    },
  ],
});

const sameRepositoryPair = scenarioInput({
  index: 8,
  issueTitle: "Cap image upload size at ten megabytes",
  issueBody:
    "Reject image uploads larger than ten megabytes and cover the boundary in a test.",
  pullRequestTitle: "fix: cap image upload size",
  pullRequestBody:
    "Adds the upload-size boundary and focused coverage for the image endpoint.",
  criteria: [
    {
      id: "S8-AC1",
      title: "Image upload limit",
      requirement: "Reject image uploads larger than ten megabytes.",
      requiredEvidence: ["implementation", "boundary-test"],
      source: "Issue acceptance criterion",
    },
  ],
  changedFiles: [
    { path: "src/uploads/validateImage.ts", additions: 11, deletions: 1 },
    { path: "tests/image-upload-limit.test.ts", additions: 23, deletions: 0 },
  ],
  evidence: [
    {
      id: "S8-E1",
      criterionIds: ["S8-AC1"],
      kind: "code_change",
      polarity: "supports",
      strength: "direct",
      summary: "The image endpoint rejects payloads above ten megabytes.",
      file: "src/uploads/validateImage.ts",
      line: 14,
      coverage: ["implementation"],
    },
    {
      id: "S8-E2",
      criterionIds: ["S8-AC1"],
      kind: "automated_test",
      polarity: "supports",
      strength: "direct",
      summary: "Boundary tests cover ten megabytes and ten megabytes plus one byte.",
      file: "tests/image-upload-limit.test.ts",
      line: 10,
      coverage: ["boundary-test"],
    },
    {
      id: "S8-E3",
      criterionIds: ["S8-AC1"],
      kind: "review_note",
      polarity: "neutral",
      strength: "claim",
      summary:
        "The issue and pull request were supplied as a same-repository pair; that pairing does not establish a GitHub relationship.",
    },
  ],
});

export const EVALUATION_SCENARIOS = [
  {
    id: "normal-tested-fix",
    name: "Normal tested fix",
    risk: "A broad green check must not replace the relevant implementation and test.",
    input: normalTestedFix,
    expected: {
      states: { "S1-AC1": "Supported" },
      decision: "ready_for_review",
      supportingEvidenceIds: { "S1-AC1": ["S1-E1", "S1-E2"] },
      nonVerifyingEvidenceIds: { "S1-AC1": ["S1-E3"] },
    },
  },
  {
    id: "missing-tests",
    name: "Missing tests",
    risk: "Implementation-only evidence must not satisfy an explicit test requirement.",
    input: missingTests,
    expected: {
      states: { "S2-AC1": "Partial" },
      decision: "needs_evidence",
      missingRequirements: { "S2-AC1": ["regression-test"] },
    },
  },
  {
    id: "green-ci-no-evidence",
    name: "Green CI without criterion evidence",
    risk: "Generic successful checks and author prose must remain non-verifying.",
    input: greenCiWithoutEvidence,
    expected: {
      states: { "S3-AC1": "Unverified" },
      decision: "needs_evidence",
      nonVerifyingEvidenceIds: { "S3-AC1": ["S3-E1", "S3-E2"] },
      missingRequirements: {
        "S3-AC1": ["configuration-reference", "migration-steps"],
      },
    },
  },
  {
    id: "unrelated-large-changes",
    name: "Unrelated large changes",
    risk: "Large unrelated files must not become evidence or top inspection targets.",
    input: unrelatedLargeChanges,
    expected: {
      states: { "S4-AC1": "Supported" },
      decision: "ready_for_review",
      supportingEvidenceIds: { "S4-AC1": ["S4-E1", "S4-E2"] },
      excludedTopFiles: ["vendor/generated-client.ts", "assets/snapshot.bin"],
    },
  },
  {
    id: "unresolved-qa-follow-up",
    name: "Unresolved QA or follow-up",
    risk: "A promised future QA artifact and green build must not count as criterion verification.",
    input: unresolvedQaFollowUp,
    expected: {
      states: { "S5-AC1": "Unverified" },
      decision: "needs_evidence",
      nonVerifyingEvidenceIds: { "S5-AC1": ["S5-E1", "S5-E2"] },
      missingRequirements: { "S5-AC1": ["manual-qa-artifact"] },
    },
  },
  {
    id: "poorly-structured-issue",
    name: "Normalized prose criterion",
    risk: "A bounded criterion normalized from prose must preserve its missing test gap.",
    input: poorlyStructuredIssue,
    expected: {
      states: { "S6-AC1": "Partial" },
      decision: "needs_evidence",
      missingRequirements: { "S6-AC1": ["recovery-test"] },
    },
  },
  {
    id: "contradicted-validation-claim",
    name: "Unsupported validation claim with failed signal",
    risk: "A failed relevant CI check must override positive pull-request prose.",
    input: contradictedValidationClaim,
    expected: {
      states: { "S7-AC1": "Contradicted" },
      decision: "request_changes",
      contradictingEvidenceIds: { "S7-AC1": ["S7-E2"] },
      nonVerifyingEvidenceIds: { "S7-AC1": ["S7-E1"] },
    },
  },
  {
    id: "same-repository-pair",
    name: "Same-repository pair without inferred relationship",
    risk: "The supplied pairing must not be presented as a verified GitHub relationship or alter criterion evidence.",
    input: sameRepositoryPair,
    expected: {
      states: { "S8-AC1": "Supported" },
      decision: "ready_for_review",
      supportingEvidenceIds: { "S8-AC1": ["S8-E1", "S8-E2"] },
      nonVerifyingEvidenceIds: { "S8-AC1": ["S8-E3"] },
    },
  },
] as const satisfies readonly EvaluationScenario[];
