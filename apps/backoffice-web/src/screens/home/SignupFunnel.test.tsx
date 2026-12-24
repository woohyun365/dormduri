import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { activeCaseOperator, signupFunnels } from '@/ui/__stories__/user-fixtures';
import { HomeDashboard } from './HomeDashboard';

// The home's 가입 흐름 card: the home page reads the steps only for a session with `admin:user:read`.

const home = (funnels: Parameters<typeof HomeDashboard>[0]['signupFunnels']) =>
  render(
    <HomeDashboard
      session={activeCaseOperator.session}
      pending={null}
      legalPending={null}
      signupFunnels={funnels}
    />,
  );
const card = () => screen.queryByRole('region', { name: '가입 흐름' });

describe('HomeDashboard sign-up steps', () => {
  it('shows each step of 7 and 30 days with its share of the sign-ups', () => {
    const { week, month } = signupFunnels;
    home(signupFunnels);
    const share = (part: number, all: number) => `${part}명 (${Math.round((part / all) * 100)}%)`;
    expect(
      within(card()!)
        .getAllByRole('rowheader')
        .map((step) => step.textContent),
    ).toEqual(['가입', 'email 인증', '첫 로그인']);
    expect(within(card()!).getByRole('row', { name: /^첫 로그인/u })).toHaveTextContent(
      `첫 로그인${share(week.firstLoginCount, week.signedUpCount)}${share(month.firstLoginCount, month.signedUpCount)}`,
    );
  });

  it('shows no share of nobody', () => {
    const nobody = {
      ...signupFunnels.week,
      signedUpCount: 0,
      emailVerifiedCount: 0,
      firstLoginCount: 0,
    };
    home({ week: nobody, month: { ...nobody, days: 30 } });
    expect(within(card()!).getByRole('row', { name: /^첫 로그인/u })).toHaveTextContent(
      '첫 로그인0명0명',
    );
  });

  it('says the steps could not be read and keeps the rest of the home, and draws no card without them', () => {
    const view = home('unavailable');
    expect(card()).toHaveTextContent('가입 흐름을 지금 읽지 못했습니다.');
    expect(screen.getByRole('region', { name: '처리할 일' })).toBeInTheDocument();
    view.unmount();
    home(null);
    expect(card()).toBeNull();
  });
});
