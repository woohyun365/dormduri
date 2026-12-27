import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { forgetPageMemory } from '@/notices/shown/shownNotices';
import { bundle, closedRecord, later, notice, stubNotices } from '@/notices/test-support/noticeBff';
import { arrivalCopy } from '@/screens/account';
import AccountArrivalPageClient from './AccountArrivalPageClient';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('next/image', () => ({
  getImageProps: ({ alt }: { alt: string }) => ({ props: { src: '/picture.webp', alt } }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
  leaveForLanding: vi.fn(),
}));

type Session = ReturnType<typeof useAuthSession>;
const sessionIs = (status: Session['status']) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status,
    reconsentRequired: false,
    retry: vi.fn(),
    cancel: vi.fn(),
  } as unknown as Session);

const critical = (id: string) => notice(id, { severity: 'CRITICAL' });
const noticeWindow = () => screen.queryByRole('dialog');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  localStorage.clear();
  forgetPageMemory();
  sessionIs('authenticated');
});
afterEach(() => vi.unstubAllGlobals());

// The arrival screen's band and window (Notices plan D-NC2, D-NC3): the page client gives both.
describe('the notices of the arrival page', () => {
  it('stands the band under the bar and opens the window of the critical ones', async () => {
    stubNotices({ banner: [bundle([critical('a'), notice('b')])] });
    render(<AccountArrivalPageClient />);
    expect(await screen.findByRole('dialog', { name: /공지 a$/u })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '공지', hidden: true })).toHaveTextContent(
      '중요 공지 a',
    );
  });

  it('remembers "닫기" for the day and nothing for Esc', async () => {
    const bff = stubNotices({ banner: [bundle([critical('a')])] });
    const first = render(<AccountArrivalPageClient />);
    fireEvent(await screen.findByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(noticeWindow()).toBeNull();
    first.unmount();

    const second = render(<AccountArrivalPageClient />);
    await screen.findByRole('dialog');
    press('닫기');
    expect(noticeWindow()).toBeNull();
    second.unmount();

    render(<AccountArrivalPageClient />);
    expect(await screen.findByRole('region', { name: '공지' })).toHaveTextContent('공지 a');
    expect(noticeWindow()).toBeNull();
    // The third visit read no text, so no window is on its way.
    expect(bff.texts()).toEqual(['a', 'a']);
  });

  it('saves "다시 보지 않기" for the member, which leaves the band as well', async () => {
    const bff = stubNotices({ banner: [bundle([critical('a')])] });
    render(<AccountArrivalPageClient />);
    await screen.findByRole('dialog');
    press('다시 보지 않기');
    expect(noticeWindow()).toBeNull();
    expect(screen.queryByRole('region', { name: '공지' })).toBeNull();
    expect(bff.closes()).toEqual([{ noticeId: 'a' }]);
  });

  it('takes the keyboard to the title once the last band is closed', async () => {
    stubNotices({ banner: [bundle([notice('a')])] });
    render(<AccountArrivalPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: '이 공지 닫기' }));
    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toHaveFocus();
  });

  it('reads the record only once the session check said signed in', async () => {
    sessionIs('loading');
    const bff = stubNotices({ banner: [bundle([critical('a')])] });
    const { rerender } = render(<AccountArrivalPageClient />);
    await vi.waitFor(() => expect(bff.banners()).toBe(1));
    await act(async () => undefined);
    expect(bff.records()).toBe(0);
    sessionIs('authenticated');
    rerender(<AccountArrivalPageClient />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(bff.records()).toBe(1);
  });

  it('cuts the record read before the logout, and reads it again when the logout failed', async () => {
    const logout = later<{ body: unknown }>();
    const never = new Promise<never>(() => undefined);
    const bff = stubNotices({
      banner: [bundle([notice('a')])],
      closed: [never, closedRecord()],
      others: { 'POST /api/auth/logout': [logout.promise] },
    });
    render(<AccountArrivalPageClient />);
    await vi.waitFor(() => expect(bff.records()).toBe(1));
    press(arrivalCopy.logout);
    expect(bff.signalOf('closed')?.aborted).toBe(true);
    expect(bff.calls.at(-1)?.call).toBe('POST /api/auth/logout');

    logout.answer({ body: { success: false } });
    expect(await screen.findByText('공지 a')).toBeInTheDocument();
    expect(bff.records()).toBe(2);
  });
});
