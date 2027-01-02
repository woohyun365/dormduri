import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { ArtPanel } from './ArtPanel';

// Static image imports are file paths in tests; the build gives the picture's address and size.
vi.mock('./art/rug-notebook-tall.webp', () => ({
  default: { src: '/media/rug-notebook-tall.webp', width: 1122, height: 1402 },
}));

describe('ArtPanel', () => {
  it('draws its picture with the words, not a frame after them', () => {
    const { container } = render(<ArtPanel />);

    const picture = container.querySelector('img');
    expect(picture).toHaveAttribute('alt', '');
    expect(picture).toHaveAttribute('decoding', 'sync');
    expect(picture).toHaveAttribute('fetchpriority', 'high');
  });

  it('names the picture only for the widths that draw the panel where no band is drawn, so a phone does not fetch it', () => {
    const { container } = render(<ArtPanel />);

    const source = container.querySelector('source');
    expect(source).toHaveAttribute('media', '(min-width: 64rem)');
    expect(source?.getAttribute('srcset')).toContain('rug-notebook-tall.webp');
    const picture = container.querySelector('img');
    expect(picture?.getAttribute('src')).toMatch(/^data:image\/gif/);
    expect(picture).not.toHaveAttribute('srcset');
  });

  it('gives a phone the picture at its own width where the band is drawn, with the logo on it', () => {
    const { container, getByRole } = render(<ArtPanel band />);

    const source = container.querySelector('source');
    expect(source).not.toHaveAttribute('media');
    expect(source?.getAttribute('srcset')).toContain('rug-notebook-tall.webp');
    expect(source).toHaveAttribute('sizes', '(min-width: 64rem) 70vw, 100vw');
    expect(getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
  });
});
