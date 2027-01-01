import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModalLayer } from './ModalLayer';

const onDismiss = vi.fn();
const page = document.documentElement;

function open(props: { fillsPhone?: boolean } = {}) {
  return render(
    <ModalLayer labelledBy="title" onDismiss={onDismiss} {...props}>
      <h2 id="title">안내</h2>
      <button type="button">확인</button>
    </ModalLayer>,
  );
}

const layer = () => screen.getByRole<HTMLDialogElement>('dialog', { name: '안내' });

// Keeping the keyboard inside and the page behind inert is the browser's part of a modal dialog.
describe('ModalLayer', () => {
  afterEach(() => {
    onDismiss.mockReset();
    page.style.overflow = '';
    page.style.scrollbarGutter = '';
    vi.unstubAllGlobals();
  });

  it('opens as a modal dialog', () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    open();
    expect(showModal).toHaveBeenCalledOnce();
    expect(layer()).toHaveAttribute('open');
    showModal.mockRestore();
  });

  it('opens at its title also where the browser scrolls to the focus a little later', () => {
    vi.useFakeTimers();
    try {
      const showModal = vi
        .spyOn(HTMLDialogElement.prototype, 'showModal')
        .mockImplementation(function (this: HTMLDialogElement) {
          this.open = true;
          setTimeout(() => {
            this.scrollTop = 300;
          });
        });
      open();
      vi.runAllTimers();
      expect(layer().scrollTop).toBe(0);
      showModal.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves closing on Esc to the screen', () => {
    open();
    const esc = createEvent('cancel', layer(), { cancelable: true });
    fireEvent(layer(), esc);

    expect(onDismiss).toHaveBeenCalledOnce();
    expect(esc.defaultPrevented).toBe(true);
  });

  it('tells the screen when the browser closed it by itself', () => {
    open();
    const dialog = layer();
    dialog.open = false;
    fireEvent(dialog, new Event('close'));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('holds the page behind still while open and gives its scroll back', () => {
    page.style.overflow = 'clip';
    const { unmount } = open();
    expect(page.style.overflow).toBe('hidden');

    unmount();
    expect(page.style.overflow).toBe('clip');
  });

  it.each([
    ['a window that is the whole phone screen', { fillsPhone: true }, false, 'auto'],
    ['the same window from md', { fillsPhone: true }, true, 'stable'],
    ['any other window', {}, false, 'stable'],
  ])('keeps the room of the page scrollbar but for %s', (_which, props, wide, gutter) => {
    vi.stubGlobal('matchMedia', () => ({ matches: wide }));
    page.style.scrollbarGutter = 'stable';
    const { unmount } = open(props);
    expect(page.style.scrollbarGutter).toBe(gutter);

    unmount();
    expect(page.style.scrollbarGutter).toBe('stable');
  });
});
