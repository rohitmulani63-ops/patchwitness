import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { AnalysisGuardrails } from './AnalysisGuardrails';

afterEach(cleanup);

describe('AnalysisGuardrails', () => {
  it('keeps boundaries compact while exposing upstream data warnings immediately', async () => {
    const user = userEvent.setup();
    render(
      <AnalysisGuardrails
        items={[
          'Ready for review is not approval; the maintainer remains the decision-maker.',
          'Check runs unavailable: GitHub did not respond before the timeout.',
        ]}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Analysis data warnings');
    expect(screen.getByRole('status')).toHaveTextContent('Check runs unavailable');
    const summary = screen.getByText('Additional analysis guardrails').closest('summary');
    expect(summary).not.toBeNull();
    expect(summary?.closest('details')).not.toHaveAttribute('open');

    await user.click(summary!);
    expect(summary?.closest('details')).toHaveAttribute('open');
    expect(screen.getByText(/maintainer remains the decision-maker/i)).toBeInTheDocument();
  });
});
