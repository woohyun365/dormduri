import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { arrivalCopy } from '../model/arrivalCopy';
import { ArrivalScreen } from './ArrivalScreen';

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screen draws its picture from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

// The arrival screen (/account, plan D-AS4): the fact that the service is being prepared and the one way out.
describe('ArrivalScreen', () => {
  it('says the service is being prepared and offers logging out as its one action', () => {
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

  it('takes no second press while logging out, says so and keeps the focus on the button', () => {
    const onLogout = vi.fn();
    const { rerender } = render(<ArrivalScreen logout="idle" onLogout={onLogout} />);
    const button = screen.getByRole('button', { name: arrivalCopy.logout });
    button.focus();

    rerender(<ArrivalScreen logout="pending" onLogout={onLogout} />);

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onLogout).not.toHaveBeenCalled();
    expect(screen.getByText(arrivalCopy.loggingOut)).toHaveAttribute('role', 'status');
  });

  it('shows a failed logout as an alert above the button, which stays on', () => {
    render(<ArrivalScreen logout="failed" onLogout={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent(arrivalCopy.logoutFailed);
    expect(screen.getByRole('button', { name: arrivalCopy.logout })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('links home, follows the given palette and names no internal wording', () => {
    const { container } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} palette="light" />,
    );

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });

  // Owner C5-HF2: the move-in picture framed on top of the card, decoration painted dark in both palettes, with
  // the words on the card's own surface following the given palette.
  it('frames the move-in picture over the words, dark in either palette', () => {
    const { container } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} palette="light" />,
    );

    const card = container.querySelector('main > section');
    const frame = card?.querySelector('[data-palette="dark"]');
    expect(frame?.querySelector('img')).toHaveAttribute('alt', '');
    expect(frame).not.toHaveTextContent(arrivalCopy.title);
    expect(card).not.toHaveAttribute('data-palette');
    expect(card).toHaveTextContent(arrivalCopy.title);
  });
});
