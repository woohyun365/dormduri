import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { AccountFrame } from './AccountFrame';

const page = (
  <AccountFrame current="devices" title="로그인한 기기">
    content
  </AccountFrame>
);
const menu = () => screen.getByRole('navigation', { name: '설정 메뉴' });

describe('AccountFrame', () => {
  // A signed-in member stays inside the service: the landing offers logging in and signing up (Owner 2026-12-18).
  it('sends the logo of every account page to the arrival screen, not the landing', () => {
    render(page);

    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute(
      'href',
      AUTH_ARRIVAL_PATH,
    );
  });

  // The recovery address has its place also while none is kept (Owner 2026-12-28).
  it('holds every page of the settings in one order, with leaving the service last', () => {
    render(page);

    const links = within(menu()).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['계정', '/settings'],
      ['비밀번호 변경', '/account/password'],
      ['복구 이메일', '/settings/recovery-email'],
      ['로그인한 기기', '/account/devices'],
      ['약관·정보', '/settings/about'],
      ['탈퇴하기', '/account/delete'],
    ]);
  });

  it('marks the page the member is on, under one title, with the way up to the settings', () => {
    render(page);

    const here = within(menu())
      .getAllByRole('link')
      .filter((link) => link.hasAttribute('aria-current'));
    expect(here.map((link) => link.textContent)).toEqual(['로그인한 기기']);
    expect(screen.getAllByRole('heading', { level: 1 }).map((title) => title.textContent)).toEqual([
      '로그인한 기기',
    ]);
    // The gear of the bar carries the same name.
    const bar = screen.getByRole('banner');
    const up = screen.getAllByRole('link', { name: /^설정/ }).filter((link) => !bar.contains(link));
    expect(up.map((link) => link.getAttribute('href'))).toEqual(['/settings']);
  });
});
