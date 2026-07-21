export const EVIDENCE_STATES = [
  "Supported",
  "Partial",
  "Unverified",
  "Contradicted",
] as const;

export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export type EvidenceKind =
  | "code_change"
  | "automated_test"
  | "runtime_result"
  | "ci_check"
  | "pr_description"
  | "review_note"
  | "documentation";

export type EvidencePolarity = "supports" | "contradicts" | "neutral";
export type EvidenceStrength = "direct" | "indirect" | "claim";
export type CheckConclusion =
  | "success"
  | "failure"
  | "neutral"
  | "skipped"
  | "unknown";

export interface IssueRecord {
  readonly repository: string;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly url?: string;
  readonly author?: string;
}

export interface ChangedFile {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
  readonly summary?: string;
  readonly patch?: string;
}

export interface CheckRun {
  readonly name: string;
  readonly conclusion: CheckConclusion;
  readonly details?: string;
}

export interface PullRequestRecord {
  readonly repository: string;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly url?: string;
  readonly author?: string;
  readonly baseRef: string;
  readonly headRef: string;
  readonly changedFiles: readonly ChangedFile[];
  readonly checks: readonly CheckRun[];
}

export interface AcceptanceCriterion {
  readonly id: string;
  readonly title: string;
  readonly requirement: string;
  /**
   * Structured verification dimensions, such as `implementation` and
   * `automated-test`. Every dimension needs direct supporting evidence before
   * a criterion can be Supported.
   */
  readonly requiredEvidence: readonly string[];
  readonly source?: string;
}

export interface EvidenceItem {
  readonly id: string;
  readonly criterionIds: readonly string[];
  readonly kind: EvidenceKind;
  readonly polarity: EvidencePolarity;
  readonly strength: EvidenceStrength;
  readonly summary: string;
  readonly detail?: string;
  readonly file?: string;
  readonly line?: number;
  /** The criterion verification dimensions that this evidence covers. */
  readonly coverage?: readonly string[];
}

export interface AnalysisInput {
  readonly issue: IssueRecord;
  readonly pullRequest: PullRequestRecord;
  readonly criteria: readonly AcceptanceCriterion[];
  readonly evidence: readonly EvidenceItem[];
}

export type AssessmentConfidence = "high" | "medium" | "low";

export interface CriterionAssessment {
  readonly criterion: AcceptanceCriterion;
  readonly state: EvidenceState;
  readonly rationale: string;
  readonly supportingEvidence: readonly EvidenceItem[];
  readonly contradictingEvidence: readonly EvidenceItem[];
  readonly nonVerifyingEvidence: readonly EvidenceItem[];
  readonly coveredRequirements: readonly string[];
  readonly missingRequirements: readonly string[];
  readonly confidence: AssessmentConfidence;
}

export interface StatusCounts {
  readonly Supported: number;
  readonly Partial: number;
  readonly Unverified: number;
  readonly Contradicted: number;
  readonly total: number;
}

export interface FileImpact {
  readonly path: string;
  readonly score: number;
  readonly criterionIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly reason: string;
}

export type MaintainerDecision =
  | "ready_for_review"
  | "needs_evidence"
  | "request_changes";

export interface MaintainerBrief {
  readonly decision: MaintainerDecision;
  readonly headline: string;
  readonly summary: string;
  readonly counts: StatusCounts;
  readonly blockers: readonly string[];
  readonly nextActions: readonly string[];
  readonly caveats: readonly string[];
}

export interface AnalysisSubject {
  readonly repository: string;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly pullRequestNumber: number;
  readonly pullRequestTitle: string;
}

export interface AnalysisResult {
  readonly schemaVersion: "1.0";
  readonly subject: AnalysisSubject;
  readonly assessments: readonly CriterionAssessment[];
  readonly counts: StatusCounts;
  readonly topFiles: readonly FileImpact[];
  readonly brief: MaintainerBrief;
  readonly guardrails: readonly string[];
}
