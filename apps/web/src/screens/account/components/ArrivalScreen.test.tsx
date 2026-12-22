import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { useFocusPageTitle } from '@/screens/ui/frame';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { revisionNoticeCopy } from '@/screens/ui/model/revisionNotices';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { accountMenuCopy } from '../model/accountCopy';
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

// The arrival screen (/account): the fact that the service is being prepared and the one way out.
describe('ArrivalScreen', () => {
  it('says the service is being prepared and offers logging out as its one action', () => {
    const onLogout = vi.fn();
    render(<ArrivalScreen logout="idle" onLogout={onLogout} />);

    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeInTheDocument();
    expect(screen.getByText(arrivalCopy.description)).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      arrivalCopy.logout,
    ]);
    fireEvent.click(screen.getByRole('button', { name: arrivalCopy.logout }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('takes no second press while logging out, says so and keeps the focus on the button', () => {
    const onLogout = vi.fn();
    const { rerender } = render(<ArrivalScreen logout="idle" onLogout={onLogout} />);
    const button = screen.getByRole('button', { name: arrivalCopy.logout });
    button.focus();

    rerender(<ArrivalScreen logout="pending" onLogout={onLogout} />);

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onLogout).not.toHaveBeenCalled();
    expect(screen.getByText(arrivalCopy.loggingOut)).toHaveAttribute('role', 'status');
  });

  it('shows a failed logout as an alert above the button, which stays on', () => {
    render(<ArrivalScreen logout="failed" onLogout={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent(arrivalCopy.logoutFailed);
    expect(screen.getByRole('button', { name: arrivalCopy.logout })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('links home, follows the given palette and names no internal wording', () => {
    const { container } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} palette="light" />,
    );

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
    const { container } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} palette="light" />,
    );

    const card = container.querySelector('main > section');
    const frame = card?.querySelector('[data-palette="dark"]');
    expect(frame?.querySelector('img')).toHaveAttribute('alt', '');
    expect(frame).not.toHaveTextContent(arrivalCopy.title);
    expect(card).not.toHaveAttribute('data-palette');
    expect(card).toHaveTextContent(arrivalCopy.title);
  });

  // The arrival screen opens the account pages above the logout; their colors are the Storybook check's.
  it('opens the three account pages above the logout', () => {
    render(<ArrivalScreen logout="idle" onLogout={vi.fn()} />);

    const menu = screen.getByRole('navigation', { name: accountMenuCopy.name });
    const links = within(menu).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [accountMenuCopy.password, accountPaths.password],
      [accountMenuCopy.devices, accountPaths.devices],
      [accountMenuCopy.delete, accountPaths.delete],
    ]);
    expect(
      menu.compareDocumentPosition(screen.getByRole('button', { name: arrivalCopy.logout })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  // The revision line of the landing above the account bar when a public document has a version announced, none
  // without one.
  it('draws the revision line over the account bar only when a version is announced', () => {
    const notice: LegalRevisionNotice = {
      kind: LegalDocumentKind.PRIVACY_POLICY,
      versionKey: '2027-01-15',
      status: 'scheduled',
      appliesFrom: '2027-01-15',
      appliesUntil: null,
      changeSummary: '변경 요약',
      consentRequired: false,
    };
    const { rerender } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} revisionNotices={[notice]} />,
    );

    const band = screen.getByRole('complementary', { name: revisionNoticeCopy.regionLabel });
    expect(band).toHaveTextContent(
      revisionNoticeCopy.line('2027년 1월 15일', revisionNoticeCopy.names.PRIVACY_POLICY),
    );
    expect(
      band.compareDocumentPosition(screen.getByRole('banner')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(<ArrivalScreen logout="idle" onLogout={vi.fn()} revisionNotices={[]} />);
    expect(
      screen.queryByRole('complementary', { name: revisionNoticeCopy.regionLabel }),
    ).toBeNull();
  });

  // Owner 2026-12-21: the route gives no `activity` until /settings and /me open, so this card keeps the account rows.
  it('puts the notices in place of the account rows and before the logout once the activity pages are open', () => {
    const { container } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} activity={{ unreadCount: 3 }} />,
    );

    const main = screen.getByRole('main');
    expect(
      within(main)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/notices']);
    const notices = within(main).getByRole('link', { name: '공지' });
    const logout = within(main).getByRole('button', { name: arrivalCopy.logout });
    expect(notices.compareDocumentPosition(logout)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      [...container.querySelectorAll('header a')].map((link) => link.getAttribute('href')),
    ).toEqual([AUTH_ARRIVAL_PATH, '/notifications', '/support', '/me', '/settings']);
  });

  it.each([undefined, { unreadCount: 0 }])(
    'stands a notice band under the bar and a window over the screen with activity %o',
    (activity) => {
      const topNotice = vi.fn((width: string) => <p data-width={width}>점검 안내</p>);
      render(
        <ArrivalScreen
          logout="idle"
          onLogout={vi.fn()}
          activity={activity}
          topNotice={topNotice}
          overlay={<div role="dialog" aria-label="공지" />}
        />,
      );

      const band = screen.getByText('점검 안내');
      expect(band.dataset.width).toContain('max-w-110');
      expect(band.compareDocumentPosition(screen.getByRole('main'))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(screen.getByRole('dialog', { name: '공지' })).toBeInTheDocument();
    },
  );

  it('takes the keyboard to its title when the band under the bar goes', () => {
    render(<ArrivalScreen logout="idle" onLogout={vi.fn()} topNotice={() => <CloseBand />} />);
    fireEvent.click(screen.getByRole('button', { name: '띠 닫기' }));
    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toHaveFocus();
  });
});
