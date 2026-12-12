import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { brandName } from '@/screens/ui/brand';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { errorCopy } from '../model/errorCopy';
import { ErrorScreen } from './ErrorScreen';

// Static image imports are file paths in tests; the build gives an object with the served address.
vi.mock('@/screens/ui/brand/art/logo-mark.png', () => ({
  default: { src: '/media/logo-mark.png' },
}));
vi.mock('@/screens/ui/frame/art/move-in-dawn-tall.webp', () => ({
  default: { src: '/media/move-in-dawn-tall.webp' },
}));

// The exception screens for a screen or the whole service that could not load (Owner 2026-12-12).
describe('ErrorScreen', () => {
  it('moves focus to the title and offers the reload as its one action, home by the logo', async () => {
    const onReload = vi.fn();
    render(<ErrorScreen scope="route" onReload={onReload} />);

    const heading = screen.getByRole('heading', { level: 1, name: errorCopy.route.title });
    await waitFor(() => expect(heading).toHaveFocus());
    // One sentence a line: the text runs on with the line break as a space.
    expect(screen.getByRole('alert')).toHaveTextContent(errorCopy.description.replace('\n', ' '));
    const main = screen.getByRole('main');
    expect(within(main).getAllByRole('button')).toHaveLength(1);
    expect(within(main).queryByRole('link')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: brandName }),
    ).toHaveAttribute('href', '/');

    fireEvent.click(screen.getByRole('button', { name: errorCopy.reloadLabel }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('rests the reload once pressed and says so to a screen reader', () => {
    render(<ErrorScreen scope="global" onReload={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: errorCopy.reloadLabel }));

    expect(screen.getByRole('button', { name: errorCopy.reloadLabel })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(errorCopy.reloadingMessage);
  });

  it('draws the service error and follows the given palette', () => {
    const { container } = render(<ErrorScreen scope="global" onReload={vi.fn()} palette="light" />);

    expect(
      screen.getByRole('heading', { level: 1, name: errorCopy.global.title }),
    ).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    // The picture card follows the palette; only the frame of the dark picture stays dark.
    const card = container.querySelector('main > section');
    expect(card).not.toHaveAttribute('data-palette');
    expect(card?.querySelector('[data-palette="dark"] img')).toHaveAttribute('alt', '');
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });

  it('draws the logo mark and the picture from their files, not from the image server', () => {
    const { container } = render(<ErrorScreen scope="global" onReload={vi.fn()} />);

    const pictures = [...container.querySelectorAll('img')];
    expect(pictures.map((picture) => picture.getAttribute('src'))).toEqual([
      '/media/logo-mark.png',
      '/media/move-in-dawn-tall.webp',
    ]);
    expect(pictures.filter((picture) => picture.hasAttribute('srcset'))).toEqual([]);
  });
});
