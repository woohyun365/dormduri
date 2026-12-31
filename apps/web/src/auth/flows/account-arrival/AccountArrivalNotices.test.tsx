import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { forgetPageMemory } from '@/notices/shown/shownNotices';
import { bundle, notice, stubNotices } from '@/notices/test-support/noticeBff';
import { arrivalCopy } from '@/screens/account';
import AccountArrivalPageClient from './AccountArrivalPageClient';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('next/image', () => ({
  getImageProps: ({ alt }: { alt: string }) => ({ props: { src: '/picture.webp', alt } }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

type Session = ReturnType<typeof useAuthSession>;
const sessionIs = (status: Session['status']) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status,
    reconsentRequired: false,
    resume: vi.fn(),
    cancel: vi.fn(),
  } as unknown as Session);

const critical = (id: string) => notice(id, { severity: 'CRITICAL' });
const LIST = 'GET /api/notices?limit=20';
const listed = (items: ReturnType<typeof notice>[]) => ({
  body: { items, pageInfo: { hasNextPage: false, nextCursor: null } },
});
const latest = () => within(screen.getByRole('main'));
const noticeWindow = () => screen.queryByRole('dialog');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  localStorage.clear();
  forgetPageMemory();
  sessionIs('authenticated');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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

  // The list's own first page, so a notice that stands in no band (a plain one) is here too.
  it('lists the newest notices under the words, each opening its page', async () => {
    // A day of another year stands with its year, so the clock stays in the notices' own.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T00:00:00.000Z') });
    const plain = ['a', 'b', 'c', 'd'].map((id) => notice(id, { severity: 'INFO' }));
    stubNotices({ others: { [LIST]: [listed(plain)] } });
    render(<AccountArrivalPageClient />);

    expect(await latest().findByRole('link', { name: /공지 a/ })).toHaveAttribute(
      'href',
      '/notices/a',
    );
    expect(latest().getAllByRole('listitem')).toHaveLength(3);
    expect(latest().getByText('12월 20일', { selector: 'a[href="/notices/a"] *' })).toBeVisible();
  });

  it('leaves only the way to every notice when the list could not be read', async () => {
    const bff = stubNotices({ others: { [LIST]: [{ status: 500, body: { code: 'INTERNAL' } }] } });
    const { container } = render(<AccountArrivalPageClient />);
    await vi.waitFor(() => expect(bff.calls.some(({ call }) => call === LIST)).toBe(true));

    await vi.waitFor(() => expect(container.querySelector('[data-skeleton]')).toBeNull());
    expect(latest().getAllByRole('link')).toHaveLength(1);
    expect(latest().getByRole('link', { name: '공지 모두 보기' })).toHaveAttribute(
      'href',
      '/notices',
    );
    expect(screen.queryByRole('alert')).toBeNull();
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
});
