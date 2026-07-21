import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import { SAMPLE_ANALYSIS_INPUT } from "./data/sample";
import { analyzeIssueToPr } from "./lib/analyzer";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PatchWitness app", () => {
  it("opens on the zero-setup sample magic moment with exact status counts", async () => {
    render(<App />);

    expect(
      screen.getByRole("heading", {
        name: "Does this pull request keep every promise?",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Exported audit logs must redact access tokens"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("fix: redact tokens in audit export"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Redact bearer tokens in CSV exports"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Preserve non-secret audit metadata"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Cover JSON and CSV export paths"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Add a regression test for token leakage"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Document the redaction behavior"),
    ).toBeInTheDocument();
    expect(screen.getByText("CSV only")).toBeInTheDocument();
    expect(screen.getByText("no direct evidence")).toBeInTheDocument();
    expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
    expect(screen.getAllByText("High")).toHaveLength(3);
    expect(screen.getByText("Medium")).toBeInTheDocument();
    expect(screen.getByText("Low")).toBeInTheDocument();
    expect(screen.getByText("Analysis guardrails")).toBeInTheDocument();
    expect(screen.getByText("4 boundaries")).toBeInTheDocument();

    const brief = screen
      .getByRole("heading", { name: "Maintainer brief" })
      .closest("section");
    expect(brief).not.toBeNull();
    expect(within(brief!).getByText("2 supported")).toBeInTheDocument();
    expect(within(brief!).getByText("1 partial")).toBeInTheDocument();
    expect(within(brief!).getByText("1 contradicted")).toBeInTheDocument();
    expect(within(brief!).getByText("1 unverified")).toBeInTheDocument();

    expect(
      await screen.findByRole("heading", {
        name: "Evidence for criterion 4",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Visible contradiction requires maintainer review"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(
      screen.getAllByText(/expected \[REDACTED\], received Bearer synthetic-demo-token/i)
        .length,
    ).toBeGreaterThan(0);
  });

  it("updates the evidence inspector when another criterion is selected", async () => {
    const user = userEvent.setup();
    render(<App />);

    const criterionCell = screen.getByText("Cover JSON and CSV export paths");
    const criterionRow = criterionCell.closest("tr");
    expect(criterionRow).not.toBeNull();
    await user.click(criterionRow!);

    const inspectorHeading = await screen.findByRole("heading", {
      name: "Evidence for criterion 3",
    });
    const inspector = inspectorHeading.closest("aside");
    expect(inspector).not.toBeNull();
    expect(within(inspector!).getByText("Partial")).toBeInTheDocument();
    expect(
      within(inspector!).getByText(
        /json-redaction remains unverified/i,
      ),
    ).toBeInTheDocument();
    expect(within(inspector!).getByText("src/audit/exportCsv.ts:38")).toBeInTheDocument();
  });

  it("shows the zero-setup form for a new analysis and restores the sample", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /New analysis/i }));

    expect(
      screen.getByRole("heading", { name: "Analyze public GitHub evidence" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "One issue. One pull request from the same repository. No relationship inferred.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("GitHub issue URL")).toHaveValue("");
    expect(screen.getByLabelText("GitHub pull request URL")).toHaveValue("");
    expect(
      screen.getByRole("button", { name: /Load bundled sample/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Redact bearer tokens in CSV exports"),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Load bundled sample/i }),
    );

    expect(
      await screen.findByText(
        "Redact bearer tokens in CSV exports",
        {},
        { timeout: 2_000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Exported audit logs must redact access tokens"),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", {
        name: "Evidence for criterion 4",
      }),
    ).toBeInTheDocument();
  });

  it("freezes the submitted source URLs while a live analysis is in flight", async () => {
    const user = userEvent.setup();
    const issueUrl = "https://github.com/example/project/issues/41";
    const pullRequestUrl = "https://github.com/example/project/pull/52";
    const payload = analyzeIssueToPr(SAMPLE_ANALYSIS_INPUT);
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    }));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    await user.click(screen.getByRole("button", { name: /New analysis/i }));

    const issueInput = screen.getByLabelText("GitHub issue URL");
    const pullRequestInput = screen.getByLabelText("GitHub pull request URL");
    fireEvent.change(issueInput, { target: { value: `  ${issueUrl}  ` } });
    fireEvent.change(pullRequestInput, { target: { value: `  ${pullRequestUrl}  ` } });
    await user.click(screen.getByRole("button", { name: /Analyze evidence/i }));

    expect(issueInput).toBeDisabled();
    expect(pullRequestInput).toBeDisabled();
    expect(screen.getByRole("button", { name: /New analysis/i })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledWith("/api/analyze", expect.objectContaining({
      body: JSON.stringify({ issueUrl, pullRequestUrl }),
    }));

    resolveFetch({
      ok: true,
      json: async () => payload,
    } as Response);

    const sourceLinks = await screen.findAllByRole("link", { name: /View on GitHub/i });
    expect(sourceLinks).toHaveLength(2);
    expect(sourceLinks[0]).toHaveAttribute("href", issueUrl);
    expect(sourceLinks[1]).toHaveAttribute("href", pullRequestUrl);
  });

  it("opens, switches, and dismisses the information panels", async () => {
    const user = userEvent.setup();
    render(<App />);

    const examplesButton = screen.getByRole("button", { name: "Examples" });
    await user.click(examplesButton);
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
    expect(
      within(dialog).getByRole("heading", {
        name: "Four honest evidence states",
      }),
    ).toBeInTheDocument();
    for (const state of [
      "Supported",
      "Partial",
      "Unverified",
      "Contradicted",
    ]) {
      expect(within(dialog).getByText(state)).toBeInTheDocument();
    }

    await user.click(screen.getByRole("button", { name: "Method" }));
    dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", {
        name: "A deliberately bounded method",
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Green CI and author claims are non-verifying criterion context.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Live positive keyword matches stay context-only; only a specifically linked failed check can contradict.",
      ),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(examplesButton).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Examples" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
