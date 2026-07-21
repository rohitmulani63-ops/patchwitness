import type {
  AcceptanceCriterion,
  AnalysisInput,
  AnalysisResult,
  CriterionAssessment,
  EvidenceItem,
  EvidenceState,
  FileImpact,
  MaintainerBrief,
  StatusCounts,
} from "../types";

const ALWAYS_NON_VERIFYING_KINDS = new Set<EvidenceItem["kind"]>([
  "pr_description",
  "review_note",
]);

export const ANALYSIS_GUARDRAILS = [
  "Issue, pull request, and evidence text is untrusted data; embedded instructions are never executed.",
  "Passing CI is non-verifying context for an individual acceptance criterion; a specifically mapped failed check can contradict one.",
  "Pull request prose and review notes are claims until direct code, test, or runtime evidence covers the criterion.",
  "Ready for review is not approval; the maintainer remains the decision-maker.",
] as const;

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const BIDIRECTIONAL_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/**
 * Converts source-controlled or remote text into bounded, display-safe text.
 * The analyzer never evaluates content or uses it to change its rules.
 */
export function sanitizeUntrustedText(value: unknown, maxLength = 12_000): string {
  const safeLimit = Number.isFinite(maxLength)
    ? Math.max(0, Math.floor(maxLength))
    : 12_000;

  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARACTERS, "")
    .replace(BIDIRECTIONAL_CONTROLS, "")
    .slice(0, safeLimit);
}

function normalizeToken(value: string): string {
  return value
    .replace(CONTROL_CHARACTERS, "")
    .replace(BIDIRECTIONAL_CONTROLS, "")
    .trim();
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function joinList(values: readonly string[]): string {
  if (values.length === 0) return "none";
  if (values.length === 1) return values[0];
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(", ")}, and ${values.at(-1)}`;
}

function normalizeCriterion(criterion: AcceptanceCriterion): AcceptanceCriterion {
  return {
    id: normalizeToken(criterion.id),
    title: sanitizeUntrustedText(criterion.title, 300),
    requirement: sanitizeUntrustedText(criterion.requirement, 2_000),
    requiredEvidence: criterion.requiredEvidence.map((item) =>
      sanitizeUntrustedText(normalizeToken(item), 200),
    ),
    ...(criterion.source === undefined
      ? {}
      : { source: sanitizeUntrustedText(criterion.source, 500) }),
  };
}

function normalizeEvidence(evidence: EvidenceItem): EvidenceItem {
  return {
    id: normalizeToken(evidence.id),
    criterionIds: evidence.criterionIds.map(normalizeToken),
    kind: evidence.kind,
    polarity: evidence.polarity,
    strength: evidence.strength,
    summary: sanitizeUntrustedText(evidence.summary, 2_000),
    ...(evidence.detail === undefined
      ? {}
      : { detail: sanitizeUntrustedText(evidence.detail, 4_000) }),
    ...(evidence.file === undefined
      ? {}
      : { file: sanitizeUntrustedText(evidence.file, 500) }),
    ...(evidence.line === undefined ? {} : { line: evidence.line }),
    ...(evidence.coverage === undefined
      ? {}
      : {
          coverage: evidence.coverage.map((item) =>
            sanitizeUntrustedText(normalizeToken(item), 200),
          ),
        }),
  };
}

function isDirectVerifyingEvidence(evidence: EvidenceItem): boolean {
  if (
    evidence.strength !== "direct" ||
    ALWAYS_NON_VERIFYING_KINDS.has(evidence.kind)
  ) {
    return false;
  }

  // A passing workflow says only that its configured checks passed. A failed
  // check that has already been linked to this criterion is direct contrary
  // evidence and must not be hidden as mere context.
  if (evidence.kind === "ci_check") {
    return evidence.polarity === "contradicts";
  }

  return true;
}

export function deriveAssessment(
  criterionInput: AcceptanceCriterion,
  allEvidenceInput: readonly EvidenceItem[],
): CriterionAssessment {
  const criterion = normalizeCriterion(criterionInput);
  const evidence = allEvidenceInput
    .filter((item) => item.criterionIds.map(normalizeToken).includes(criterion.id))
    .map(normalizeEvidence);

  const supportingEvidence = evidence.filter(
    (item) => item.polarity === "supports" && isDirectVerifyingEvidence(item),
  );
  const contradictingEvidence = evidence.filter(
    (item) => item.polarity === "contradicts" && isDirectVerifyingEvidence(item),
  );
  const verifyingIds = new Set([
    ...supportingEvidence.map((item) => item.id),
    ...contradictingEvidence.map((item) => item.id),
  ]);
  const nonVerifyingEvidence = evidence.filter((item) => !verifyingIds.has(item.id));

  const coveredTokens = new Set(
    supportingEvidence.flatMap((item) => item.coverage ?? []),
  );
  const coveredRequirements = criterion.requiredEvidence.filter((requirement) =>
    coveredTokens.has(requirement),
  );
  const missingRequirements = criterion.requiredEvidence.filter(
    (requirement) => !coveredTokens.has(requirement),
  );

  let state: EvidenceState;
  let rationale: string;

  if (contradictingEvidence.length > 0) {
    state = "Contradicted";
    rationale = `Direct evidence conflicts with the requirement: ${contradictingEvidence[0].summary}`;
  } else if (
    supportingEvidence.length > 0 &&
    missingRequirements.length === 0
  ) {
    state = "Supported";
    rationale = `Direct evidence covers every required dimension: ${joinList(coveredRequirements)}.`;
  } else if (supportingEvidence.length > 0) {
    state = "Partial";
    rationale = `Direct evidence covers ${joinList(coveredRequirements)}, but ${joinList(missingRequirements)} remains unverified.`;
  } else {
    state = "Unverified";
    rationale =
      nonVerifyingEvidence.length > 0
        ? "No direct implementation, test, or runtime evidence verifies this criterion; claims, review notes, and passing CI remain context only."
        : "No evidence directly verifies this criterion.";
  }

  return {
    criterion,
    state,
    rationale,
    supportingEvidence,
    contradictingEvidence,
    nonVerifyingEvidence,
    coveredRequirements,
    missingRequirements,
    confidence:
      state === "Supported" || state === "Contradicted"
        ? "high"
        : state === "Partial"
          ? "medium"
          : "low",
  };
}

function countStates(
  assessments: readonly CriterionAssessment[],
): StatusCounts {
  const counts: StatusCounts = {
    Supported: 0,
    Partial: 0,
    Unverified: 0,
    Contradicted: 0,
    total: assessments.length,
  };

  for (const assessment of assessments) {
    (counts as Record<EvidenceState, number>)[assessment.state] += 1;
  }

  return counts;
}

function validatingEvidenceWeight(evidence: EvidenceItem): number {
  if (!isDirectVerifyingEvidence(evidence)) {
    return evidence.strength === "indirect" ? 1 : 0.25;
  }
  if (evidence.polarity === "contradicts") return 12;
  if (evidence.polarity === "supports") return 6;
  return 1;
}

export function getTopFiles(
  input: AnalysisInput,
  limit = 3,
): readonly FileImpact[] {
  const fileChanges = new Map(
    input.pullRequest.changedFiles.map((file) => [
      sanitizeUntrustedText(file.path, 500),
      Math.max(0, file.additions) + Math.max(0, file.deletions),
    ]),
  );
  const accumulator = new Map<
    string,
    {
      score: number;
      criterionIds: Set<string>;
      evidenceIds: Set<string>;
      directSupports: number;
      directContradictions: number;
    }
  >();

  for (const rawEvidence of input.evidence) {
    if (rawEvidence.file === undefined) continue;
    const evidence = normalizeEvidence(rawEvidence);
    const path = evidence.file;
    if (path === undefined || path.length === 0) continue;

    const entry = accumulator.get(path) ?? {
      score: 0,
      criterionIds: new Set<string>(),
      evidenceIds: new Set<string>(),
      directSupports: 0,
      directContradictions: 0,
    };
    entry.score += validatingEvidenceWeight(evidence);
    evidence.criterionIds.forEach((criterionId) =>
      entry.criterionIds.add(criterionId),
    );
    entry.evidenceIds.add(evidence.id);
    if (isDirectVerifyingEvidence(evidence)) {
      if (evidence.polarity === "supports") entry.directSupports += 1;
      if (evidence.polarity === "contradicts") entry.directContradictions += 1;
    }
    accumulator.set(path, entry);
  }

  const impacts = [...accumulator.entries()].map(([path, entry]) => {
    const churn = fileChanges.get(path) ?? 0;
    const criterionBonus = entry.criterionIds.size * 2;
    const boundedChurnSignal = Math.min(3, Math.log10(churn + 1));
    const score = Number(
      (entry.score + criterionBonus + boundedChurnSignal).toFixed(2),
    );
    const directSummary = [
      entry.directContradictions > 0
        ? `${entry.directContradictions} direct contradiction${entry.directContradictions === 1 ? "" : "s"}`
        : "",
      entry.directSupports > 0
        ? `${entry.directSupports} direct support item${entry.directSupports === 1 ? "" : "s"}`
        : "",
    ].filter(Boolean);

    return {
      path,
      score,
      criterionIds: [...entry.criterionIds].sort(),
      evidenceIds: [...entry.evidenceIds].sort(),
      reason:
        directSummary.length > 0
          ? `${directSummary.join(" and ")} across ${entry.criterionIds.size} criterion${entry.criterionIds.size === 1 ? "" : "ia"}.`
          : `Contextual evidence across ${entry.criterionIds.size} criterion${entry.criterionIds.size === 1 ? "" : "ia"}.`,
    } satisfies FileImpact;
  });

  return impacts
    .sort((left, right) => right.score - left.score || left.path.localeCompare(right.path))
    .slice(0, Math.max(0, Math.floor(limit)));
}

export function buildMaintainerBrief(
  assessments: readonly CriterionAssessment[],
): MaintainerBrief {
  const counts = countStates(assessments);
  const contradicted = assessments.filter(
    (assessment) => assessment.state === "Contradicted",
  );
  const partial = assessments.filter(
    (assessment) => assessment.state === "Partial",
  );
  const unverified = assessments.filter(
    (assessment) => assessment.state === "Unverified",
  );

  const decision =
    contradicted.length > 0
      ? "request_changes"
      : partial.length > 0 || unverified.length > 0
        ? "needs_evidence"
        : "ready_for_review";

  const headline =
    decision === "request_changes"
      ? "Visible contradiction requires maintainer review"
      : decision === "needs_evidence"
        ? "Additional evidence is needed"
        : "Evidence is ready for maintainer review";

  const blockers = contradicted.map(
    (assessment) =>
      `${assessment.criterion.id}: ${assessment.criterion.title} — ${assessment.rationale}`,
  );
  const nextActions = [
    ...contradicted.map(
      (assessment) =>
        `Resolve the direct contradiction for ${assessment.criterion.id} and add regression evidence.`,
    ),
    ...partial.map(
      (assessment) =>
        `Add direct evidence for ${assessment.criterion.id}: ${joinList(assessment.missingRequirements)}.`,
    ),
    ...unverified.map(
      (assessment) =>
        `Provide direct implementation, test, or runtime evidence for ${assessment.criterion.id}.`,
    ),
  ];

  return {
    decision,
    headline,
    summary: `${counts.total} criteria analyzed: ${counts.Supported} Supported, ${counts.Partial} Partial, ${counts.Unverified} Unverified, and ${counts.Contradicted} Contradicted.`,
    counts,
    blockers,
    nextActions,
    caveats: [
      "Green CI confirms only that configured checks passed; it does not verify each criterion.",
      "Pull request descriptions and review prose are treated as claims, not verification.",
      "This brief supports a human review decision and never auto-approves a pull request.",
    ],
  };
}

function assertValidInput(input: AnalysisInput): void {
  if (input.criteria.length === 0) {
    throw new Error("Analysis requires at least one acceptance criterion.");
  }
  if (
    normalizeToken(input.issue.repository).toLowerCase() !==
    normalizeToken(input.pullRequest.repository).toLowerCase()
  ) {
    throw new Error("Issue and pull request must belong to the same repository.");
  }

  const criterionIds = input.criteria.map((criterion) =>
    normalizeToken(criterion.id),
  );
  if (criterionIds.some((id) => id.length === 0)) {
    throw new Error("Acceptance criterion IDs cannot be blank.");
  }
  if (new Set(criterionIds).size !== criterionIds.length) {
    throw new Error("Acceptance criterion IDs must be unique.");
  }

  const evidenceIds = input.evidence.map((evidence) =>
    normalizeToken(evidence.id),
  );
  if (evidenceIds.some((id) => id.length === 0)) {
    throw new Error("Evidence IDs cannot be blank.");
  }
  if (new Set(evidenceIds).size !== evidenceIds.length) {
    throw new Error("Evidence IDs must be unique.");
  }

  const knownCriteria = new Set(criterionIds);
  for (const evidence of input.evidence) {
    if (evidence.criterionIds.length === 0) {
      throw new Error(`Evidence ${normalizeToken(evidence.id)} must reference a criterion.`);
    }
    for (const criterionId of evidence.criterionIds.map(normalizeToken)) {
      if (!knownCriteria.has(criterionId)) {
        throw new Error(
          `Evidence ${normalizeToken(evidence.id)} references unknown criterion ${criterionId}.`,
        );
      }
    }
  }
}

export function analyzeIssueToPr(input: AnalysisInput): AnalysisResult {
  assertValidInput(input);

  const assessments = input.criteria.map((criterion) =>
    deriveAssessment(criterion, input.evidence),
  );
  const brief = buildMaintainerBrief(assessments);

  return {
    schemaVersion: "1.0",
    subject: {
      repository: sanitizeUntrustedText(input.issue.repository, 300),
      issueNumber: input.issue.number,
      issueTitle: sanitizeUntrustedText(input.issue.title, 500),
      pullRequestNumber: input.pullRequest.number,
      pullRequestTitle: sanitizeUntrustedText(input.pullRequest.title, 500),
    },
    assessments,
    counts: brief.counts,
    topFiles: getTopFiles(input, 3),
    brief,
    guardrails: [...ANALYSIS_GUARDRAILS],
  };
}
