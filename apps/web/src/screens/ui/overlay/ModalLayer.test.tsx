import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModalLayer } from './ModalLayer';

const onDismiss = vi.fn();
const page = document.documentElement;

function open() {
  return render(
    <ModalLayer labelledBy="title" onDismiss={onDismiss}>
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
  });

  it('opens as a modal dialog', () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    open();
    expect(showModal).toHaveBeenCalledOnce();
    expect(layer()).toHaveAttribute('open');
    showModal.mockRestore();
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
});
