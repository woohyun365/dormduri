import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { stepBarCopy } from '../model/frameCopy';
import { StepBar } from './StepBar';

const labels = ['첫 단계', '둘째 단계', '셋째 단계'] as const;

describe('StepBar', () => {
  it('shows the count and the current step and marks it in the named step list', () => {
    render(<StepBar index={2} labels={labels} name="단계" />);

    expect(screen.getByText('2/3')).toBeInTheDocument();
    const steps = within(screen.getByRole('list', { name: '단계' })).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(steps[1]).toHaveTextContent(`${labels[1]} (${stepBarCopy.current})`);
    expect(steps[0]).not.toHaveAttribute('aria-current');
    expect(steps[2]).not.toHaveAttribute('aria-current');
  });
});
