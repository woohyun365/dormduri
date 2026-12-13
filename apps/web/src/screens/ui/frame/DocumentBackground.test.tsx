import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentBackground } from './DocumentBackground';

const dark = 'rgb(11, 13, 24)';
const light = 'rgb(245, 246, 251)';
const painted = () => [
  document.documentElement.style.backgroundColor,
  document.body.style.backgroundColor,
];

function Page({ background }: { background: string }) {
  return (
    <div data-palette="auto" style={{ backgroundColor: background }}>
      <DocumentBackground />
    </div>
  );
}

describe('DocumentBackground', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.style.backgroundColor = '';
    document.body.style.backgroundColor = '';
  });

  it('gives html and body the page root background while on screen and restores them after', () => {
    document.body.style.backgroundColor = 'white';
    const { unmount } = render(<Page background={dark} />);
    expect(painted()).toEqual([dark, dark]);

    unmount();
    expect(painted()).toEqual(['', 'white']);
  });

  it('restores the saved background once the last of two page roots leaves', () => {
    const { unmount } = render(
      <>
        <Page background={dark} />
        <Page background={dark} />
      </>,
    );
    expect(painted()).toEqual([dark, dark]);

    unmount();
    expect(painted()).toEqual(['', '']);
  });

  it('takes the background of the page that follows on the same document', () => {
    const { rerender, unmount } = render(<Page key="landing" background={dark} />);
    rerender(<Page key="login" background={light} />);
    expect(painted()).toEqual([light, light]);

    unmount();
    expect(painted()).toEqual(['', '']);
  });

  it('reads the background again when the OS color setting changes', () => {
    const scheme = new EventTarget();
    vi.stubGlobal('matchMedia', () => scheme);
    const { container, unmount } = render(<Page background={light} />);
    const root = container.querySelector<HTMLElement>('[data-palette]')!;

    root.style.backgroundColor = dark;
    act(() => void scheme.dispatchEvent(new Event('change')));
    expect(painted()).toEqual([dark, dark]);

    unmount();
    act(() => void scheme.dispatchEvent(new Event('change')));
    expect(painted()).toEqual(['', '']);
  });

  it('leaves html and body alone outside a page root', () => {
    render(<DocumentBackground />);
    expect(painted()).toEqual(['', '']);
  });
});
