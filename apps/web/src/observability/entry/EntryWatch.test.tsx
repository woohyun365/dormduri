import { render } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendEntrySignal } from './entry-signal.client';
import { EntryWatch } from './EntryWatch';

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }));
vi.mock('./entry-signal.client', () => ({ sendEntrySignal: vi.fn() }));

const at = (pathname: string) => vi.mocked(usePathname).mockReturnValue(pathname);
const pageShow = (persisted: boolean) => {
  const event = new Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: persisted });
  window.dispatchEvent(event);
};

describe('EntryWatch', () => {
  afterEach(() => vi.clearAllMocks());

  it('tells of a visit on a page that opens without a login, and draws nothing', () => {
    at('/');
    const { container } = render(<EntryWatch />);

    expect(vi.mocked(sendEntrySignal).mock.calls).toEqual([['visited']]);
    expect(container).toBeEmptyDOMElement();
  });

  it("says nothing on a member's page", () => {
    at('/account');
    render(<EntryWatch />);
    pageShow(true);

    expect(sendEntrySignal).not.toHaveBeenCalled();
  });

  it('tells again when the browser brings the page back, so a new day is counted', () => {
    at('/notices');
    const { unmount } = render(<EntryWatch />);
    pageShow(false);
    expect(sendEntrySignal).toHaveBeenCalledTimes(1);
    pageShow(true);
    expect(sendEntrySignal).toHaveBeenCalledTimes(2);
    unmount();
    pageShow(true);
    expect(sendEntrySignal).toHaveBeenCalledTimes(2);
  });
});
