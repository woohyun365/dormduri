import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { activityCopy } from '../model/activityCopy';
import { frameCopy } from '../model/frameCopy';
import { ActivityPage } from '../nav/ActivityPage';
import { StandingNotice } from './standingNotice';
import { ServicePage } from './ServicePage';

const before = (a: Node, b: Node) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const bands = {
  aboveBar: (width: string) => <p data-width={width}>개정 예고</p>,
  topNotice: (width: string) => <p data-width={width}>점검 예고</p>,
};

// The service pages' frame (Owner OUX-Q10) with its two band places: over the bar the legal revision notice, under it
// the service notice, in the arrival screen's order (Notices plan D-NC2).
describe('ServicePage', () => {
  it('draws the band over the bar first, then the bar, then the notice band, each at the column width', () => {
    render(
      <ServicePage layout="single" title="공지" homeHref="/" {...bands}>
        본문
      </ServicePage>,
    );
    const above = screen.getByText('개정 예고');
    const bar = screen.getByRole('banner');
    const notice = screen.getByText('점검 예고');

    expect(before(above, bar)).toBe(true);
    expect(before(bar, notice)).toBe(true);
    expect(above).toHaveAttribute('data-width', 'max-w-110');
    expect(notice).toHaveAttribute('data-width', 'max-w-110');
  });

  it('draws the band its layout stands on every page, unless the page gives its own', () => {
    const standing = (width: string) => <p data-width={width}>모든 화면의 공지</p>;
    const { rerender } = render(
      <StandingNotice value={standing}>
        <ServicePage layout="menu" title="문의" homeHref="/">
          본문
        </ServicePage>
      </StandingNotice>,
    );
    const band = screen.getByText('모든 화면의 공지');
    expect(before(screen.getByRole('banner'), band)).toBe(true);
    expect(before(band, screen.getByRole('main'))).toBe(true);
    expect(band.dataset.width).toContain('max-w-reading');

    rerender(
      <StandingNotice value={standing}>
        <ServicePage layout="menu" title="문의" homeHref="/" topNotice={bands.topNotice}>
          본문
        </ServicePage>
      </StandingNotice>,
    );
    expect(screen.queryByText('모든 화면의 공지')).toBeNull();
    expect(screen.getByText('점검 예고')).toBeInTheDocument();
  });

  it('links the logo to the home the frame names', () => {
    const { unmount } = render(
      <ServicePage layout="single" title="공지" homeHref="/">
        본문
      </ServicePage>,
    );
    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
    unmount();

    render(
      <ServicePage layout="single" title="공지" homeHref="/account">
        본문
      </ServicePage>,
    );
    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/account');
  });
});

describe('ActivityPage', () => {
  it('gives someone not logged in a login link back to the page, with both bands', () => {
    render(
      <ActivityPage
        current="notices"
        viewer={{ signedIn: false, returnTo: '/notices' }}
        title="공지"
        homeHref="/"
        {...bands}
      >
        본문
      </ActivityPage>,
    );

    expect(screen.getByRole('link', { name: activityCopy.login })).toHaveAttribute(
      'href',
      '/login?next=%2Fnotices',
    );
    expect(before(screen.getByText('개정 예고'), screen.getByRole('banner'))).toBe(true);
    expect(screen.getByText('점검 예고')).toBeInTheDocument();
  });

  it("passes the bands and the home to a member's frame", () => {
    render(
      <ActivityPage
        current="notices"
        viewer={{ signedIn: true, unreadCount: 3 }}
        title="공지"
        homeHref="/account"
        {...bands}
      >
        본문
      </ActivityPage>,
    );

    expect(before(screen.getByText('개정 예고'), screen.getByRole('banner'))).toBe(true);
    expect(screen.getByText('점검 예고')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/account');
  });
});
