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

  // Owner 2026-12-12: the move-in picture framed on top of the card, decoration painted dark in both palettes, with
  // the words on the card's own surface following the given palette.
  it('frames the move-in picture over the words, dark in either palette', () => {
    const { container } = render(<ArrivalScreen palette="light" />);

    const card = container.querySelector('main > section');
    const frame = card?.querySelector('[data-palette="dark"]');
    expect(frame?.querySelector('img')).toHaveAttribute('alt', '');
    // Drawn with the words, not a frame after them (fe.ds.picture-with-words).
    expect(frame?.querySelector('img')).toHaveAttribute('decoding', 'sync');
    expect(frame).not.toHaveTextContent(arrivalCopy.title);
    expect(card).not.toHaveAttribute('data-palette');
    expect(card).toHaveTextContent(arrivalCopy.title);
  });

  // Owner 2026-12-16: the card holds the notices, and the bar opens the rest; the settings hub holds the account pages.
  it('opens the notices from the card and the other service pages from the bar', () => {
    const { container } = render(<ArrivalScreen unreadCount={3} />);

    const main = screen.getByRole('main');
    expect(
      within(main)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/notices']);
    expect(
      [...container.querySelectorAll('header a')].map((link) => link.getAttribute('href')),
    ).toEqual([AUTH_ARRIVAL_PATH, '/notifications', '/support', '/me', '/settings']);
    expect(screen.getByRole('link', { name: '알림, 안 읽은 알림 3개' })).toBeInTheDocument();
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
