import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { brandName } from '@/screens/ui/brand';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { notFoundCopy } from './model/notFoundCopy';
import { NotFoundScreen } from './NotFoundScreen';

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screens draw their pictures from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

// The screen for an address this site does not have (Owner 2026-12-12: no buttons on the card, home by the logo).
describe('NotFoundScreen', () => {
  it('says what happened and leaves the way home to the logo, with no link or button on the card', () => {
    render(<NotFoundScreen />);

    expect(screen.getByRole('heading', { level: 1, name: notFoundCopy.title })).toBeInTheDocument();
    const main = screen.getByRole('main');
    // One sentence a line: the text runs on with the line break as a space.
    expect(main).toHaveTextContent(notFoundCopy.description.replace('\n', ' '));
    expect(within(main).queryByRole('link')).not.toBeInTheDocument();
    expect(within(main).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: brandName }),
    ).toHaveAttribute('href', '/');
    expect(main).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });

  it('frames the dawn picture dark in either palette while the page follows the given one', () => {
    const { container } = render(<NotFoundScreen palette="light" />);

    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    const card = container.querySelector('main > section');
    expect(card).not.toHaveAttribute('data-palette');
    expect(card?.querySelector('[data-palette="dark"] img')).toHaveAttribute('alt', '');
  });
});
