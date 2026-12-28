import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { serviceBarWidth, useFocusPageTitle } from '@/screens/ui/frame';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { revisionNoticeCopy } from '@/screens/ui/model/revisionNotices';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { arrivalCopy } from '../model/arrivalCopy';
import { ArrivalScreen } from './ArrivalScreen';

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screen draws its picture from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

const four = [1, 2, 3, 4].map((day) => ({
  id: `n${day}`,
  title: `공지 ${day}`,
  publishedAt: `12월 ${day}일`,
}));

function CloseBand() {
  return (
    <button type="button" onClick={useFocusPageTitle()}>
      띠 닫기
    </button>
  );
}

// The arrival screen (/account): the fact that the service is being prepared and the notices.
describe('ArrivalScreen', () => {
  // Owner 2026-12-28: the settings are the one place to log out.
  it('says the service is being prepared and has no button of its own', () => {
    render(<ArrivalScreen />);

    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeInTheDocument();
    expect(screen.getByText(arrivalCopy.description)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('links home, follows the given palette and names no internal wording', () => {
    const { container } = render(<ArrivalScreen palette="light" />);

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute(
      'href',
      AUTH_ARRIVAL_PATH,
    );
    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });

  // Owner 2026-12-28: the move-in picture large, with no card around it or the words, decoration painted dark in both
  // palettes; the words follow the given palette.
  it('draws the move-in picture beside the words, dark in either palette', () => {
    const { container } = render(<ArrivalScreen palette="light" />);

    const picture = container.querySelector('main [data-palette="dark"]');
    expect(picture?.querySelector('img')).toHaveAttribute('alt', '');
    // Drawn with the words, not a frame after them (fe.ds.picture-with-words).
    expect(picture?.querySelector('img')).toHaveAttribute('decoding', 'sync');
    expect(picture).not.toHaveTextContent(arrivalCopy.title);
    expect(screen.getByRole('main')).toHaveTextContent(arrivalCopy.title);
  });

  // Owner 2026-12-28: the three newest notices, each to its own page, and the way to all of them; the bar opens the rest.
  it('opens the three newest notices and all of them, and the other service pages from the bar', () => {
    const { container } = render(<ArrivalScreen unreadCount={3} notices={four} />);

    const notices = screen.getByRole('region', { name: arrivalCopy.latestNotices });
    expect(
      within(notices)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/notices', '/notices/n1', '/notices/n2', '/notices/n3']);
    expect(within(notices).getByRole('link', { name: arrivalCopy.allNotices })).toHaveTextContent(
      arrivalCopy.all,
    );
    expect(within(notices).getByRole('link', { name: /공지 1/ })).toHaveTextContent('12월 1일');
    expect(within(screen.getByRole('main')).getAllByRole('link')).toHaveLength(4);
    expect(
      [...container.querySelectorAll('header a')].map((link) => link.getAttribute('href')),
    ).toEqual([AUTH_ARRIVAL_PATH, '/notifications', '/support', '/me', '/settings']);
    expect(screen.getByRole('link', { name: '알림, 안 읽은 알림 3개' })).toBeInTheDocument();
  });

  it.each([
    ['there is none', []],
    ['they are read', null],
    ['they could not be read', undefined],
  ])('keeps only the way to all the notices while %s', (_, notices) => {
    render(<ArrivalScreen notices={notices} />);

    expect(
      within(screen.getByRole('main'))
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/notices']);
    expect(within(screen.getByRole('main')).queryByRole('listitem')).toBeNull();
  });

  // The revision line of the landing above the bar when a public document has a version announced, none
  // without one.
  it('draws the revision line over the bar only when a version is announced', () => {
    const notice: LegalRevisionNotice = {
      kind: LegalDocumentKind.PRIVACY_POLICY,
      versionKey: '2027-01-15',
      status: 'scheduled',
      appliesFrom: '2027-01-15',
      appliesUntil: null,
      changeSummary: '변경 요약',
      consentRequired: false,
    };
    const { rerender } = render(<ArrivalScreen revisionNotices={[notice]} />);

    const band = screen.getByRole('complementary', { name: revisionNoticeCopy.regionLabel });
    expect(band).toHaveTextContent(
      revisionNoticeCopy.line('2027년 1월 15일', revisionNoticeCopy.names.PRIVACY_POLICY),
    );
    expect(
      band.compareDocumentPosition(screen.getByRole('banner')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(<ArrivalScreen revisionNotices={[]} />);
    expect(
      screen.queryByRole('complementary', { name: revisionNoticeCopy.regionLabel }),
    ).toBeNull();
  });

  it('stands a notice band under the bar and a window over the screen', () => {
    const topNotice = vi.fn((width: string) => <p data-width={width}>점검 안내</p>);
    render(
      <ArrivalScreen topNotice={topNotice} overlay={<div role="dialog" aria-label="공지" />} />,
    );

    const band = screen.getByText('점검 안내');
    expect(band.dataset.width).toBe(serviceBarWidth);
    expect(band.compareDocumentPosition(screen.getByRole('main'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByRole('dialog', { name: '공지' })).toBeInTheDocument();
  });

  it('takes the keyboard to its title when the band under the bar goes', () => {
    render(<ArrivalScreen topNotice={() => <CloseBand />} />);
    fireEvent.click(screen.getByRole('button', { name: '띠 닫기' }));
    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toHaveFocus();
  });
});
