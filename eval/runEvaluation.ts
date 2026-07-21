import assert from "node:assert/strict";

import {
  SAMPLE_ANALYSIS_INPUT,
  SAMPLE_EXPECTED_COUNTS,
  SAMPLE_EXPECTED_STATES,
} from "../src/data/sample";
import { analyzeIssueToPr } from "../src/lib/analyzer";
import type {
  AnalysisResult,
  CriterionAssessment,
  EvidenceState,
} from "../src/types";
import {
  EVALUATION_SCENARIOS,
  type EvaluationScenario,
} from "./scenarios";

let assertionCount = 0;

function equal<T>(actual: T, expected: T, message: string): void {
  assertionCount += 1;
  assert.equal(actual, expected, message);
}

function deepEqual<T>(actual: T, expected: T, message: string): void {
  assertionCount += 1;
  assert.deepEqual(actual, expected, message);
}

function ok(value: unknown, message: string): asserts value {
  assertionCount += 1;
  assert.ok(value, message);
}

function assessmentById(
  result: AnalysisResult,
  criterionId: string,
): CriterionAssessment {
  const assessment = result.assessments.find(
    (item) => item.criterion.id === criterionId,
  );
  ok(assessment, `Missing assessment for ${criterionId}.`);
  return assessment;
}

function evidenceIds(
  items: CriterionAssessment["supportingEvidence"],
): readonly string[] {
  return items.map((item) => item.id);
}

function assertNoOverclaim(result: AnalysisResult): void {
  for (const assessment of result.assessments) {
    if (assessment.state === "Supported") {
      ok(
        assessment.supportingEvidence.length > 0,
        `${assessment.criterion.id} is Supported without direct evidence.`,
      );
      equal(
        assessment.missingRequirements.length,
        0,
        `${assessment.criterion.id} is Supported with missing dimensions.`,
      );
      ok(
        assessment.supportingEvidence.every(
          (item) =>
            item.strength === "direct" &&
            item.kind !== "ci_check" &&
            item.kind !== "pr_description" &&
            item.kind !== "review_note",
        ),
        `${assessment.criterion.id} is Supported by a claim or generic CI.`,
      );
    }

    if (assessment.state === "Partial") {
      ok(
        assessment.supportingEvidence.length > 0,
        `${assessment.criterion.id} is Partial without any direct support.`,
      );
      ok(
        assessment.missingRequirements.length > 0,
        `${assessment.criterion.id} is Partial without a named gap.`,
      );
    }

    if (assessment.state === "Unverified") {
      equal(
        assessment.supportingEvidence.length,
        0,
        `${assessment.criterion.id} is Unverified but contains verifying support.`,
      );
    }

    if (assessment.state === "Contradicted") {
      ok(
        assessment.contradictingEvidence.some(
          (item) => item.strength === "direct",
        ),
        `${assessment.criterion.id} is Contradicted without direct conflict.`,
      );
    }
  }
}

function runBaseline(): void {
  const first = analyzeIssueToPr(SAMPLE_ANALYSIS_INPUT);
  const second = analyzeIssueToPr(SAMPLE_ANALYSIS_INPUT);
  const states = Object.fromEntries(
    first.assessments.map((assessment) => [
      assessment.criterion.id,
      assessment.state,
    ]),
  );

  deepEqual(states, SAMPLE_EXPECTED_STATES, "Baseline states changed.");
  deepEqual(first.counts, SAMPLE_EXPECTED_COUNTS, "Baseline counts changed.");
  equal(first.assessments.length, 5, "Baseline must contain five criteria.");
  deepEqual(
    new Set(first.assessments.map((item) => item.state)),
    new Set<EvidenceState>([
      "Supported",
      "Partial",
      "Unverified",
      "Contradicted",
    ]),
    "Baseline must exercise all four states.",
  );
  equal(first.topFiles.length, 3, "Baseline must rank exactly three files.");
  ok(first.brief.summary.length > 0, "Baseline brief is empty.");
  ok(first.guardrails.length > 0, "Baseline guardrails are empty.");
  deepEqual(second, first, "Baseline analysis is not deterministic.");
  assertNoOverclaim(first);
}

function runScenario(scenario: EvaluationScenario): void {
  const first = analyzeIssueToPr(scenario.input);
  const second = analyzeIssueToPr(scenario.input);
  const states = Object.fromEntries(
    first.assessments.map((assessment) => [
      assessment.criterion.id,
      assessment.state,
    ]),
  );

  deepEqual(states, scenario.expected.states, `${scenario.name}: state mismatch.`);
  equal(
    first.brief.decision,
    scenario.expected.decision,
    `${scenario.name}: maintainer decision mismatch.`,
  );
  deepEqual(second, first, `${scenario.name}: result is not deterministic.`);
  assertNoOverclaim(first);

  for (const [criterionId, ids] of Object.entries(
    scenario.expected.supportingEvidenceIds ?? {},
  )) {
    deepEqual(
      evidenceIds(assessmentById(first, criterionId).supportingEvidence),
      ids,
      `${scenario.name}: supporting evidence mismatch for ${criterionId}.`,
    );
  }

  for (const [criterionId, ids] of Object.entries(
    scenario.expected.contradictingEvidenceIds ?? {},
  )) {
    deepEqual(
      evidenceIds(assessmentById(first, criterionId).contradictingEvidence),
      ids,
      `${scenario.name}: contradicting evidence mismatch for ${criterionId}.`,
    );
  }

  for (const [criterionId, ids] of Object.entries(
    scenario.expected.nonVerifyingEvidenceIds ?? {},
  )) {
    deepEqual(
      evidenceIds(assessmentById(first, criterionId).nonVerifyingEvidence),
      ids,
      `${scenario.name}: contextual evidence mismatch for ${criterionId}.`,
    );
  }

  for (const [criterionId, dimensions] of Object.entries(
    scenario.expected.missingRequirements ?? {},
  )) {
    deepEqual(
      assessmentById(first, criterionId).missingRequirements,
      dimensions,
      `${scenario.name}: missing dimensions mismatch for ${criterionId}.`,
    );
  }

  const topFiles = new Set(first.topFiles.map((file) => file.path));
  for (const excluded of scenario.expected.excludedTopFiles ?? []) {
    ok(
      !topFiles.has(excluded),
      `${scenario.name}: unrelated file ${excluded} was ranked as evidence.`,
    );
  }
}

export function runEvaluation(): void {
  const failures: string[] = [];

  try {
    runBaseline();
    console.log("[PASS] Bundled five-criterion baseline");
  } catch (error) {
    failures.push("Bundled five-criterion baseline");
    console.error(
      `[FAIL] Bundled five-criterion baseline: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  for (const [index, scenario] of EVALUATION_SCENARIOS.entries()) {
    try {
      runScenario(scenario);
      console.log(
        `[PASS] ${index + 1}/8 ${scenario.name} — ${scenario.risk}`,
      );
    } catch (error) {
      failures.push(scenario.name);
      console.error(
        `[FAIL] ${index + 1}/8 ${scenario.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (failures.length > 0) {
    console.error(
      `\nEvaluation failed: ${failures.length} case(s), ${assertionCount} assertions executed.`,
    );
    process.exitCode = 1;
    return;
  }

  console.log(
    `\nEvaluation passed: 8/8 scenarios plus baseline, ${assertionCount} assertions, zero overclaims detected.`,
  );
}

runEvaluation();
