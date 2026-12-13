import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { accountPaths } from '@/screens/ui/model/accountPaths';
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

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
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

  // C9: the arrival screen opens the account pages, leaving the service in danger words as in the account menu.
  it('opens the three account pages above the logout, leaving in danger words', () => {
    render(<ArrivalScreen logout="idle" onLogout={vi.fn()} />);

    const menu = screen.getByRole('navigation', { name: accountMenuCopy.name });
    const links = within(menu).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [accountMenuCopy.password, accountPaths.password],
      [accountMenuCopy.devices, accountPaths.devices],
      [accountMenuCopy.delete, accountPaths.delete],
    ]);
    expect(links[2]!.className).toContain('text-fg-danger');
    expect(
      menu.compareDocumentPosition(screen.getByRole('button', { name: arrivalCopy.logout })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  // C8: the revision line of the landing above the account bar when a public document has a version announced (D-LU17),
  // none without one.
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
    const { container, rerender } = render(
      <ArrivalScreen logout="idle" onLogout={vi.fn()} revisionNotices={[notice]} />,
    );

    const band = screen.getByRole('complementary', { name: revisionNoticeCopy.regionLabel });
    expect(band).toHaveTextContent(
      revisionNoticeCopy.line('2027년 1월 15일', revisionNoticeCopy.names.PRIVACY_POLICY),
    );
    expect(
      band.compareDocumentPosition(container.querySelector('header')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(<ArrivalScreen logout="idle" onLogout={vi.fn()} revisionNotices={[]} />);
    expect(
      screen.queryByRole('complementary', { name: revisionNoticeCopy.regionLabel }),
    ).toBeNull();
  });
});
