import { render, screen, within } from '@testing-library/react';
import type { Route } from 'next';
import { describe, expect, it } from 'vitest';
import { activityCopy } from '../model/activityCopy';
import { frameCopy } from '../model/frameCopy';
import { servicePaths } from '../model/servicePaths';
import { shellCopy } from '../model/shellCopy';
import { MemberShell } from './MemberShell';

const paths = {
  home: '/a' as Route,
  find: '/b' as Route,
  talks: '/c' as Route,
  matches: '/d' as Route,
  profile: '/e' as Route,
};

function openPage(props: Partial<Parameters<typeof MemberShell>[0]> = {}) {
  return render(
    <MemberShell homeHref="/account" current="talks" paths={paths} bear="panda" {...props}>
      글
    </MemberShell>,
  );
}
// jsdom applies no width, so the tabs of a wide window (in the bar) and those of a phone (the dock) are both on the page.
const bar = () => within(screen.getByRole('banner'));
const dock = () => within(screen.getAllByRole('navigation', { name: shellCopy.tabsName }).at(-1)!);

describe('MemberShell', () => {
  it('has the tabs in their order in the bar and in the dock, and marks the one of the page', () => {
    openPage();
    for (const place of [
      within(bar().getByRole('navigation', { name: shellCopy.tabsName })),
      dock(),
    ]) {
      const links = place.getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual([
        '홈',
        '찾기',
        '대화',
        '매칭',
        '프로필',
      ]);
      expect(links.map((link) => link.getAttribute('href'))).toEqual(Object.values(paths));
      expect(place.getByRole('link', { current: 'page' })).toHaveAccessibleName('대화');
    }
  });

  it('opens home, the help center and the notifications from the bar, and nothing else', () => {
    openPage({ unreadCount: 12 });
    const tabs = bar().getByRole('navigation');
    const links = bar()
      .getAllByRole('link')
      .filter((link) => !tabs.contains(link));
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/account',
      servicePaths.support,
      servicePaths.notifications,
    ]);
    expect(links[0]).toHaveAccessibleName(frameCopy.home);
    expect(links[1]).toHaveAccessibleName(activityCopy.support);
    expect(links[2]).toHaveAccessibleName(
      `${activityCopy.notifications}, ${activityCopy.unread(12)}`,
    );
    expect(links[2]!.querySelector('[aria-hidden="true"]:not(svg)')).toHaveTextContent(/^9\+$/u);
  });

  it('says how many talks and requests wait, and shows up to nine', () => {
    openPage({ waitingTalks: 12, waitingMatches: 2 });
    const talks = dock().getByRole('link', { name: '대화, 안 읽은 대화 12개' });
    expect(within(talks).getByText('9+')).toHaveAttribute('aria-hidden', 'true');
    const matches = dock().getByRole('link', { name: '매칭, 답할 요청 2건' });
    expect(within(matches).getByText('2')).toHaveAttribute('aria-hidden', 'true');
  });

  it('leaves the dock out of a page opened from a tab, whose tabs stay in the bar', () => {
    openPage({ inside: true });
    const tabs = screen.getAllByRole('navigation', { name: shellCopy.tabsName });
    expect(tabs).toHaveLength(1);
    expect(screen.getByRole('banner')).toContainElement(tabs[0]!);
  });
});
