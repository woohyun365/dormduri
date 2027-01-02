import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MeasureDetail, ReportDetail } from '../model/safetyRows';
import { MeasureDetailScreen } from './MeasureDetailScreen';
import { RecordsScreen } from './RecordsScreen';
import { ReportDetailScreen } from './ReportDetailScreen';

const report: ReportDetail = {
  id: 'r3',
  targetType: 'MATCH_REQUEST',
  targetNickname: '푸른고래',
  targetWithdrawn: false,
  reason: 'HATE_OR_DISCRIMINATION',
  receivedAt: '11월 28일',
  season: '2027학년도 1학기',
  stage: 'IN_REVIEW',
  detail: null,
  block: 'none',
  stages: { RECEIVED: '11월 28일', IN_REVIEW: '11월 29일', RESOLVED: null },
  result: null,
  appeal: null,
};

const resolved: ReportDetail = {
  ...report,
  stage: 'RESOLVED',
  stages: { ...report.stages, RESOLVED: '12월 2일' },
  result: 'NO_ACTION',
};

const measure: MeasureDetail = {
  id: 'e3',
  action: 'CONTENT_RESTRICTION',
  reason: 'SPAM_OR_AD',
  scope: 'SEASON_MATCHING',
  season: '2027학년도 1학기',
  start: '12월 10일',
  end: '12월 24일',
  active: true,
  basis: 'VIOLATING_CONTENT',
  appeal: null,
};

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;

// A report's page marks its stage and tells a resolved result only in the large, with the appeal against it; a
// measure's page leads to its appeal or to the appeal written (Owner OUX-Q25, OUX-Q27,
// docs/policies/incident-enforcement.md).
describe('ReportDetailScreen', () => {
  it('marks the stage now and has no result or appeal before the report is resolved', () => {
    render(<ReportDetailScreen report={ready(report)} />);

    const steps = screen.getAllByRole('listitem').filter((item) => item.closest('ol'));
    expect(steps.map((step) => step.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(steps[2]).toHaveTextContent('아직이에요');
    expect(screen.queryByText(/조치했습니다|조치는 하지 않았습니다/)).toBeNull();
    expect(screen.queryByRole('link', { name: /^이의 신청하기/ })).toBeNull();
    expect(screen.getByText('남긴 설명이 없어요')).toBeVisible();
  });

  it('says whom and why the member reported, and has no line for attachments', () => {
    render(<ReportDetailScreen report={ready(report)} />);

    expect(
      screen.getByRole('heading', { level: 1, name: '푸른고래님 매칭 요청 신고' }),
    ).toBeVisible();
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      '신고한 것',
      '이유',
      '시즌',
      '내용',
    ]);
    expect(screen.getByText('시즌').nextElementSibling).toHaveTextContent(/^2027학년도 1학기$/u);
    expect(screen.getByText('매칭 요청 · 푸른고래님')).toBeVisible();
  });

  it.each([
    ['done', '차단했어요'],
    ['failed', '차단하지 못했어요'],
  ] as const)('says what came of a block asked with the report (%s)', (block, words) => {
    render(<ReportDetailScreen report={ready({ ...report, block })} />);
    expect(screen.getByText('함께 한 차단').nextElementSibling).toHaveTextContent(words);
  });

  it('leaves out the review of a report resolved without one', () => {
    const passedOver = { ...resolved, stages: { ...resolved.stages, IN_REVIEW: null } };
    render(<ReportDetailScreen report={ready(passedOver)} />);
    const steps = screen.getAllByRole('listitem').filter((item) => item.closest('ol'));
    expect(steps.map((step) => step.getAttribute('aria-current'))).toEqual([null, 'step']);
    expect(steps[0]).toHaveTextContent('접수됨');
    expect(steps[1]).toHaveTextContent('처리 완료');
    expect(screen.queryByText('아직이에요')).toBeNull();
  });

  it('tells the coarse result of a resolved report and leads to an appeal against it', () => {
    render(<ReportDetailScreen report={ready(resolved)} />);

    expect(screen.getByText('검토했지만 추가 조치는 하지 않았습니다')).toBeVisible();
    expect(screen.getByRole('link', { name: /^이의 신청하기/ })).toHaveAttribute(
      'href',
      '/support/inquiries/new?category=APPEAL&appeal=REPORT_RESULT&related=r3',
    );
  });

  it('shows the appeal written as its inquiry instead of a new one', () => {
    render(
      <ReportDetailScreen
        report={ready({
          ...resolved,
          appeal: { inquiryId: 'q7', status: 'WAITING_OPERATOR', sentAt: '12월 3일' },
        })}
      />,
    );

    const written = screen.getByRole('link', { name: /보낸 이의 신청/ });
    expect(written).toHaveAttribute('href', '/support/inquiries/q7');
    expect(written).toHaveTextContent('답변 준비 중');
    expect(screen.queryByRole('link', { name: /^이의 신청하기/ })).toBeNull();
  });

  it('reads a report it cannot show as not found, with the way back to the records', () => {
    render(<ReportDetailScreen report={{ status: 'missing' }} />);

    expect(screen.getByRole('link', { name: '신고·제재 기록으로' })).toHaveAttribute(
      'href',
      '/account/records',
    );
  });
});

// Which season a record is of stands in its page only, as the list is not by season (Owner 2027-01-01).
it.each([
  ['report', <ReportDetailScreen key="r" report={ready({ ...report, season: null })} />],
  ['measure', <MeasureDetailScreen key="m" measure={ready({ ...measure, season: null })} />],
])('says that a %s of no season is outside one', (_what, page) => {
  render(page);
  expect(screen.getByText('시즌').nextElementSibling).toHaveTextContent(/^비시즌$/u);
});

describe('MeasureDetailScreen', () => {
  it.each([
    ['its end', {}, '진행 중 · 12월 24일에 풀립니다'],
    ['its start when it has no end', { end: null }, '진행 중 · 12월 10일부터'],
    ['its period once it is over', { active: false }, '끝남 · 12월 10일 ~ 12월 24일'],
  ])('says under its name %s', (_what, patch, words) => {
    render(
      <RecordsScreen
        records={{ status: 'loading' }}
        openPath="/account/records/measures/e3"
        unreadCount={0}
      >
        <MeasureDetailScreen measure={ready({ ...measure, ...patch })} />
      </RecordsScreen>,
    );
    expect(screen.getByRole('heading', { level: 1 }).closest('main')).toHaveTextContent(words);
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      '사유',
      '시즌',
      '범위',
      '기간',
      '근거',
    ]);
  });

  it.each([
    ['CONTENT_RESTRICTION', 'SANCTION'],
    ['CONTENT_HIDDEN', 'TEMPORARY_RESTRICTION'],
  ] as const)(
    'shows what a measure (%s) limits and why, and leads to its appeal',
    (action, kind) => {
      render(<MeasureDetailScreen measure={ready({ ...measure, action })} />);

      expect(screen.getByText('범위').nextElementSibling).toHaveTextContent(/^룸메 찾기·매칭$/u);
      expect(screen.getByText('시즌').nextElementSibling).toHaveTextContent(/^2027학년도 1학기$/u);
      expect(screen.getByText('위반이 확인된 콘텐츠 또는 프로필')).toBeVisible();
      expect(screen.getByRole('link', { name: /^이의 신청하기/ })).toHaveAttribute(
        'href',
        `/support/inquiries/new?category=APPEAL&appeal=${kind}&related=e3`,
      );
    },
  );

  it.each([
    ['REVOKED', '취소됨', '운영팀이 이 조치를 취소했습니다.'],
    [
      'REPLACED',
      '바뀜',
      '운영팀이 이 조치를 다른 조치로 변경했습니다. 새 조치는 기록에서 볼 수 있습니다.',
    ],
    ['RESTORED', '취소됨', '운영팀이 조치를 취소하고 가린 글을 다시 공개했습니다.'],
  ] as const)(
    'says that an operator took the measure back (%s), with nothing left to appeal',
    (closure, state, words) => {
      const { rerender } = render(
        <MeasureDetailScreen measure={ready({ ...measure, active: false, closure })} />,
      );
      expect(screen.getByText(state)).toBeVisible();
      expect(screen.getByText(words)).toBeVisible();
      expect(screen.queryByRole('link', { name: /^이의 신청하기/ })).toBeNull();

      const appeal = { inquiryId: 'q8', status: 'RESOLVED', sentAt: '12월 11일' } as const;
      rerender(
        <MeasureDetailScreen measure={ready({ ...measure, active: false, closure, appeal })} />,
      );
      expect(screen.getByRole('link', { name: /보낸 이의 신청/ })).toHaveAttribute(
        'href',
        '/support/inquiries/q8',
      );
    },
  );

  it('names no hidden text when a nickname change was taken back', () => {
    render(
      <MeasureDetailScreen
        measure={ready({
          ...measure,
          action: 'NICKNAME_REPLACED',
          active: false,
          closure: 'RESTORED',
        })}
      />,
    );
    expect(screen.getByText('운영팀이 이 조치를 취소했습니다.')).toBeVisible();
    expect(screen.queryByText(/가린 글/u)).toBeNull();
  });

  it('shows the appeal written with its state', () => {
    render(
      <MeasureDetailScreen
        measure={ready({
          ...measure,
          appeal: { inquiryId: 'q8', status: 'WAITING_USER', sentAt: '12월 11일' },
        })}
      />,
    );

    const written = screen.getByRole('link', { name: /보낸 이의 신청/ });
    expect(written).toHaveAttribute('href', '/support/inquiries/q8');
    expect(written).toHaveTextContent('확인 필요');
  });
});
