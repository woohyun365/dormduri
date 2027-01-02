import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { bearLabels, bearNames } from '@/screens/ui/model/bears';
import { bearCopy } from '../model/bearCopy';
import { BearWindow } from './BearWindow';

// jsdom has no modal dialog.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

function openWindow(props: Partial<Parameters<typeof BearWindow>[0]> = {}) {
  const onKeep = vi.fn();
  const onChange = vi.fn();
  render(<BearWindow bear="headphones" onKeep={onKeep} onChange={onChange} {...props} />);
  return { onKeep, onChange };
}
const radio = (name: string) => screen.getByRole('radio', { name });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('BearWindow', () => {
  it('offers the nine bears by their names and opens on the one the member has', () => {
    openWindow();
    expect(screen.getByRole('dialog', { name: bearCopy.title })).toBeVisible();
    expect(screen.getAllByRole('radio')).toHaveLength(9);
    for (const name of bearNames) expect(radio(bearLabels[name])).toBeEnabled();
    expect(radio('헤드폰')).toBeChecked();
    expect(radio('헤드폰')).toHaveFocus();
  });

  it('changes to the chosen bear only when the member says so', () => {
    const { onChange, onKeep } = openWindow();
    fireEvent.click(radio('판다'));
    expect(radio('판다')).toBeChecked();
    expect(onChange).not.toHaveBeenCalled();
    press(bearCopy.change);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('panda');
    expect(onKeep).not.toHaveBeenCalled();
  });

  it('keeps the bear on cancel, on Esc and when the same bear is confirmed', () => {
    const { onChange, onKeep } = openWindow();
    press(bearCopy.change);
    expect(onKeep).toHaveBeenCalledTimes(1);
    fireEvent.click(radio('안경'));
    press(bearCopy.keep);
    expect(onKeep).toHaveBeenCalledTimes(2);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onKeep).toHaveBeenCalledTimes(3);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes no press while the change is sent and says that it is', () => {
    const { onChange, onKeep } = openWindow({ change: 'running' });
    expect(screen.getByRole('status')).toHaveTextContent(bearCopy.changing);
    press(bearCopy.change);
    press(bearCopy.keep);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onChange).not.toHaveBeenCalled();
    expect(onKeep).not.toHaveBeenCalled();
    fireEvent.click(radio('판다'));
    expect(radio('헤드폰')).toBeChecked();
    expect(radio('헤드폰')).toHaveFocus();
  });

  it('says a failure over the answers and lets the member press again', () => {
    const { onChange } = openWindow({ change: 'failed' });
    expect(screen.getByRole('alert')).toHaveTextContent(bearCopy.failed.title);
    fireEvent.click(radio('후드티'));
    press(bearCopy.change);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('hoodie');
  });
});
