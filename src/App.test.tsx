import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import App from "./App";

afterEach(cleanup);

describe("MaintainerShield app", () => {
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

  it("opens, switches, and dismisses the information panels", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Examples" }));
    let dialog = screen.getByRole("dialog");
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

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Examples" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
