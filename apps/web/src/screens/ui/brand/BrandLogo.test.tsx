import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLogo, brandName } from './index';

const markOf = (container: HTMLElement) => container.querySelector('svg')?.previousElementSibling;

describe('BrandLogo', () => {
  it('reads as one name, the brand name, with the mark left out of the accessibility tree', () => {
    const { container } = render(<BrandLogo />);

    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img', { name: brandName }).tagName.toLowerCase()).toBe('svg');
    expect(markOf(container)).toHaveAttribute('aria-hidden', 'true');
    // The style sheet draws the mark, so the logo asks for no picture that could come after the words.
    expect(container.querySelector('img')).toBeNull();
    expect(container).not.toHaveTextContent(/\S/);
  });

  it('picks the mark cut by tone: the color cut by default, the white cut for dark surfaces', () => {
    const { container, rerender } = render(<BrandLogo />);
    expect(markOf(container)).toHaveClass('brand-mark');

    rerender(<BrandLogo tone="white" />);
    expect(markOf(container)).toHaveClass('brand-mark-on-dark');
    expect(markOf(container)).not.toHaveClass('brand-mark');
  });

  it('takes the surrounding text color whole over a picture, and only there', () => {
    const { container, rerender } = render(<BrandLogo tone="picture" />);
    expect(markOf(container)).toHaveClass('brand-mark-on-dark');
    expect(container.querySelector('svg')).toHaveClass('brand-as-text');

    for (const tone of ['color', 'white'] as const) {
      rerender(<BrandLogo tone={tone} />);
      expect(container.querySelector('svg')).not.toHaveClass('brand-as-text');
    }
  });

  it('draws the header size by default and the footer size with size lg', () => {
    const { container, rerender } = render(<BrandLogo />);
    expect(markOf(container)).toHaveClass('size-7');
    expect(container.querySelector('svg')).toHaveClass('h-8');

    rerender(<BrandLogo size="lg" />);
    expect(markOf(container)).toHaveClass('size-10');
    expect(container.querySelector('svg')).toHaveClass('h-12');
  });

  it('colors 돔 and the Latin line with the brand token and 두리 with the surrounding text color', () => {
    const { container } = render(<BrandLogo />);

    const groups = container.querySelectorAll('svg > g > g');
    expect([...groups].map((group) => group.getAttribute('class'))).toEqual([
      'stroke-fg-brand',
      'stroke-current',
      'stroke-fg-brand',
    ]);
  });
});
