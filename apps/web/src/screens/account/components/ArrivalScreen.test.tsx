import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { arrivalCopy } from '../model/arrivalCopy';
import { ArrivalScreen } from './ArrivalScreen';

// The arrival screen (/account, plan D-AS4): the fact that matching is being prepared and the one way out.
describe('ArrivalScreen', () => {
  it('says matching is being prepared and offers logging out as its one action', () => {
    const onLogout = vi.fn();
    render(<ArrivalScreen logout="idle" onLogout={onLogout} />);

    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeInTheDocument();
    expect(screen.getByText(arrivalCopy.description)).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      arrivalCopy.logout,
    ]);
    fireEvent.click(screen.getByRole('button', { name: arrivalCopy.logout }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('holds the button and says so while logging out', () => {
    render(<ArrivalScreen logout="pending" onLogout={vi.fn()} />);

    expect(screen.getByRole('button', { name: arrivalCopy.logout })).toBeDisabled();
    expect(screen.getByText(arrivalCopy.loggingOut)).toHaveAttribute('role', 'status');
  });

  it('shows a failed logout as an alert above the button, which stays on', () => {
    render(<ArrivalScreen logout="failed" onLogout={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent(arrivalCopy.logoutFailed);
    expect(screen.getByRole('button', { name: arrivalCopy.logout })).toBeEnabled();
  });

  it('links home, follows the given palette and names no internal wording', () => {
    const { container } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} palette="light" />,
    );

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });
});
