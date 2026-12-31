import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { stepBarCopy } from '../model/frameCopy';
import { StepBar } from './StepBar';

const labels = ['첫 단계', '둘째 단계', '셋째 단계'] as const;

describe('StepBar', () => {
  it('draws one bar to a step and says the place and the current step to a screen reader', () => {
    render(<StepBar index={2} labels={labels} name="단계" />);

    expect(screen.getByText(stepBarCopy.place(2, 3))).toHaveClass('sr-only');
    const steps = within(screen.getByRole('list', { name: '단계' })).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(steps[1]).toHaveTextContent(`${labels[1]} (${stepBarCopy.current})`);
    expect(steps[0]).not.toHaveAttribute('aria-current');
    expect(steps[2]).not.toHaveAttribute('aria-current');
  });
});
