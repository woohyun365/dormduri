import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { brandName } from '@/screens/ui/brand';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { errorCopy } from '../model/errorCopy';
import { ErrorScreen } from './ErrorScreen';

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screens draw their pictures from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

// The exception screens for a screen or the whole service that could not load (Owner C5-HF2).
describe('ErrorScreen', () => {
  it('moves focus to the title, calls back on retry and offers home', async () => {
    const onRecover = vi.fn();
    render(<ErrorScreen scope="route" onRecover={onRecover} />);

    const heading = screen.getByRole('heading', { level: 1, name: errorCopy.route.title });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByRole('alert')).toHaveTextContent(errorCopy.route.description);
    fireEvent.click(screen.getByRole('button', { name: errorCopy.route.actionLabel }));
    expect(onRecover).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: errorCopy.homeLabel })).toHaveAttribute('href', '/');
    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: brandName }),
    ).toHaveAttribute('href', '/');
  });

  it('rests the retry while it is on its way and says so to a screen reader', () => {
    render(<ErrorScreen scope="route" onRecover={vi.fn()} recovering />);

    expect(screen.getByRole('button', { name: errorCopy.route.recoveringLabel })).toBeDisabled();
    expect(screen.getByText(errorCopy.route.liveMessage)).toHaveAttribute('aria-live', 'polite');
  });

  it('draws the service error with its reload and follows the given palette', () => {
    const { container } = render(
      <ErrorScreen scope="global" onRecover={vi.fn()} palette="light" />,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: errorCopy.global.title }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: errorCopy.global.actionLabel })).toBeEnabled();
    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    // The picture card keeps the dark picture surface in either palette.
    expect(container.querySelector('section')).toHaveAttribute('data-palette', 'dark');
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });
});
