import { act, fireEvent, render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicePage } from '@/screens/ui/frame';
import { ServiceNotices } from './ServiceNotices';
import { useNoticeRecord } from './shown/noticeRecord';
import { forgetPageMemory } from './shown/shownNotices';
import { bundle, closedRecord, notice, stubNotices } from './test-support/noticeBff';

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }));

function LogoutPage() {
  const { stopRecord } = useNoticeRecord();
  return (
    <button type="button" onClick={stopRecord}>
      로그아웃
    </button>
  );
}

const page = (member: boolean) => (
  <ServiceNotices member={member}>
    <ServicePage layout="single" title="고객센터" homeHref="/">
      <LogoutPage />
    </ServicePage>
  </ServiceNotices>
);

const band = () => screen.queryByRole('region', { name: '공지' });

beforeEach(() => {
  localStorage.clear();
  forgetPageMemory();
  vi.mocked(usePathname).mockReturnValue('/support');
});
afterEach(() => vi.unstubAllGlobals());

// The band every service page under a layout stands on (/notices, /support, /me, /settings, /notifications).
describe('ServiceNotices', () => {
  it('stands the most pressing notice under the bar and opens no window', async () => {
    const bff = stubNotices({
      banner: [bundle([notice('a'), notice('b', { severity: 'CRITICAL' })])],
    });
    render(page(true));
    expect(await screen.findByRole('region', { name: '공지' })).toHaveTextContent('중요 공지 b');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bff.texts()).toEqual([]);
  });

  it('reads the bundle again on every page change, and the record only for a new notice', async () => {
    const bff = stubNotices({ banner: [bundle([notice('a')]), bundle([]), bundle([notice('c')])] });
    const { rerender } = render(page(true));
    await screen.findByText('공지 a');
    vi.mocked(usePathname).mockReturnValue('/support/faq');
    rerender(page(true));
    await vi.waitFor(() => expect(band()).toBeNull());
    expect([bff.banners(), bff.records()]).toEqual([2, 1]);

    rerender(page(true));
    expect(bff.banners()).toBe(2);
    vi.mocked(usePathname).mockReturnValue('/support');
    rerender(page(true));
    expect(await screen.findByText('공지 c')).toBeInTheDocument();
    expect([bff.banners(), bff.records()]).toEqual([3, 2]);
  });

  it('closes the band, saves it and takes the keyboard to the page title', async () => {
    const bff = stubNotices({ banner: [bundle([notice('a')])] });
    render(page(true));
    fireEvent.click(await screen.findByRole('button', { name: '이 공지 닫기' }));
    expect(band()).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: '고객센터' })).toHaveFocus();
    expect(bff.closes()).toEqual([{ noticeId: 'a' }]);
  });

  it("lets a page's logout cut the record read", async () => {
    const never = new Promise<never>(() => undefined);
    const bff = stubNotices({ banner: [bundle([notice('a')])], closed: [never, closedRecord()] });
    render(page(true));
    await vi.waitFor(() => expect(bff.records()).toBe(1));
    act(() => screen.getByRole('button', { name: '로그아웃' }).click());
    expect(bff.signalOf('closed')?.aborted).toBe(true);
  });

  it('cuts the record read when the layout goes', async () => {
    const never = new Promise<never>(() => undefined);
    const bff = stubNotices({ banner: [bundle([notice('a')])], closed: [never] });
    const { unmount } = render(page(true));
    await vi.waitFor(() => expect(bff.records()).toBe(1));
    unmount();
    expect(bff.signalOf('closed')?.aborted).toBe(true);
  });
});
