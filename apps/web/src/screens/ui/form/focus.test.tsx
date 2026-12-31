import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useArrivalTitle } from './focus';

function Step({ arrived }: { arrived: boolean }) {
  const titleRef = useArrivalTitle(arrived);
  return (
    <h1 ref={titleRef} tabIndex={-1}>
      다음 단계
    </h1>
  );
}

describe('useArrivalTitle', () => {
  afterEach(() => vi.restoreAllMocks());

  it('starts an arrived step at the top at once, without the smooth scrolling of the page', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Step arrived />);
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' });
    expect(screen.getByRole('heading')).toHaveFocus();
  });

  it('leaves the first step of a fresh page where it is', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<Step arrived={false} />);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.getByRole('heading')).not.toHaveFocus();
  });
});
