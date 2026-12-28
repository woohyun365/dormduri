import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { ActivityPage } from './ActivityPage';
import { crumbs } from './crumbs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn() }) }));

type Props = Partial<Parameters<typeof ActivityPage>[0]>;
function openPage({ current = 'inquiries', ...props }: Props = {}) {
  return render(
    <ActivityPage
      current={current}
      viewer={{ signedIn: true, unreadCount: 0 }}
      homeHref="/"
      title="화면"
      {...props}
    >
      글
    </ActivityPage>,
  );
}
const menu = () => screen.queryByRole('navigation', { name: activityCopy.menuName });
const goBack = () => screen.queryByRole('button', { name: '이전 화면으로' });
/** The icon of the bar that is marked. */
const marked = () =>
  within(screen.getByRole('banner')).queryByRole('link', { current: 'page' })?.getAttribute('href');

// The three pages of the help center's menu have the menu, and no way back beside it (Owner 2026-12-28).
it.each(['support', 'inquiries', 'records'] as const)(
  'has the menu on %s, without a way back',
  (current) => {
    openPage({ current });
    expect(within(menu()!).getByRole('link', { current: 'page' })).toHaveAttribute(
      'href',
      servicePaths[current],
    );
    expect(goBack()).toBeNull();
    expect(marked()).toBe(servicePaths.support);
  },
);

it('names the pages above a page under the menu instead of drawing the menu', () => {
  openPage({ back: [crumbs.support, { href: '/support/inquiries', label: '내 문의' }] });
  expect(menu()).toBeNull();
  const trail = within(screen.getByRole('navigation', { name: activityCopy.trail }));
  expect(trail.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    servicePaths.support,
    servicePaths.inquiries,
  ]);
  expect(marked()).toBe(servicePaths.support);
});

it.each([
  ['notifications', servicePaths.notifications],
  ['blocks', servicePaths.me],
  ['notices', undefined],
] as const)('has no menu on %s and marks the icon it is under', (current, icon) => {
  openPage({ current });
  expect(menu()).toBeNull();
  expect(goBack()).toBeVisible();
  expect(marked()).toBe(icon);
});

it('stands the notifications on the plain ground (Owner 2026-12-28)', () => {
  openPage({ current: 'notifications' });
  expect(screen.getByRole('main').closest('[data-palette]')).toHaveClass('bg-layer-plain');
});

it('gives the menu to no one who is not signed in, nor to a suspended member', () => {
  const { unmount } = openPage({
    current: 'support',
    viewer: { signedIn: false, returnTo: '/support' },
  });
  expect(menu()).toBeNull();
  unmount();
  const restricted = { logout: 'idle', onLogout: vi.fn() } as const;
  openPage({ viewer: { signedIn: true, unreadCount: 0, restricted } });
  expect(menu()).toBeNull();
  expect(marked()).toBeUndefined();
});

it('keeps what the page holds when the session check changes who opened it', () => {
  const page = (viewer: Props['viewer']) => (
    <ActivityPage
      current="support"
      viewer={viewer ?? { signedIn: false, returnTo: '/support' }}
      homeHref="/"
      title="고객센터"
    >
      <button type="button">질문</button>
    </ActivityPage>
  );
  const { rerender } = render(page({ signedIn: true, unreadCount: 0 }));
  expect(menu()).toBeInTheDocument();
  const question = screen.getByRole('button', { name: '질문' });
  question.focus();
  rerender(page(undefined));
  expect(menu()).toBeNull();
  expect(screen.getByRole('button', { name: '질문' })).toBe(question);
  expect(question).toHaveFocus();
});
