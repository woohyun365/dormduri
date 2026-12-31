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

// The screen for an address this site does not have: one way on, home (Owner 2026-12-28).
describe('NotFoundScreen', () => {
  it('says what happened and has one way on, home, as the logo does', () => {
    render(<NotFoundScreen />);

    expect(screen.getByRole('heading', { level: 1, name: notFoundCopy.title })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent(notFoundCopy.description);
    expect(within(main).getAllByRole('link')).toHaveLength(1);
    expect(within(main).getByRole('link', { name: notFoundCopy.home })).toHaveAttribute(
      'href',
      '/',
    );
    expect(within(main).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: brandName }),
    ).toHaveAttribute('href', '/');
    expect(main).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });

  it('frames the dawn picture dark in either palette while the page follows the given one', () => {
    const { container } = render(<NotFoundScreen palette="light" />);

    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    const main = screen.getByRole('main');
    expect(main.querySelector('h1')?.closest('[data-palette]')).toBe(container.firstElementChild);
    expect(main.querySelector('[data-palette="dark"] img')).toHaveAttribute('alt', '');
  });
});
