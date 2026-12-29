import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  measureActive,
  measureAppealed,
  reportAppealed,
  reportNoAction,
  restrictedSuspended,
} from '../__stories__/fixtures';
import type { Restriction } from '../model/restriction';
import { MeasureDetailScreen } from './MeasureDetailScreen';
import { ReportDetailScreen } from './ReportDetailScreen';
import { RestrictedScreen } from './RestrictedScreen';

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
const restrictedTo = (restriction: Restriction) => (
  <RestrictedScreen
    summary={{ kind: restriction.kind, end: restriction.end }}
    restriction={ready(restriction)}
    bar={{ logout: 'idle', onLogout: () => undefined }}
  />
);

const appealPart = () => {
  const part = screen.getByRole('heading', { name: '이의 신청' }).closest('section')!;
  const rows = within(within(part).getByRole('list', { name: '이의 신청' })).getAllByRole('link');
  expect(rows).toHaveLength(1);
  return { part, row: rows[0]! };
};

// The pages of a record lead to an appeal with one row of the app's lists and the restricted member's page with a button
// (Owner 2026-12-28); the appeal written takes its place in a row on all three (Owner PC9-Q46). Only a measure takes one appeal at most (docs/policies/incident-enforcement.md IE-R9).
describe('the appeal part', () => {
  it.each([
    [
      "a report's page",
      <ReportDetailScreen key="r" report={ready(reportNoAction)} unreadCount={0} />,
      '7일 안에 결과 안내',
      `/support/inquiries/new?category=APPEAL&appeal=REPORT_RESULT&related=${reportNoAction.id}`,
    ],
    [
      "a measure's page",
      <MeasureDetailScreen key="m" measure={ready(measureActive)} unreadCount={0} />,
      '한 번만 신청 가능 · 7일 안에 결과 안내',
      `/support/inquiries/new?category=APPEAL&appeal=SANCTION&related=${measureActive.id}`,
    ],
  ])('is one row that leads to the way to write one on %s', (_name, page, line, href) => {
    render(page);
    const { part, row } = appealPart();
    expect(within(row).getByText('이의 신청하기')).toBeVisible();
    expect(within(row).getByText(line)).toBeVisible();
    expect(row).toHaveAttribute('href', href);
    expect(row.querySelector('.lucide-scale')).not.toBeNull();
    // Nothing but the part's name and the row.
    expect(part).toHaveTextContent(new RegExp(`^이의 신청\\s*이의 신청하기\\s*${line}$`));
  });

  it("is one button that leads to the way to write one on the restricted member's page", () => {
    render(restrictedTo(restrictedSuspended));
    const part = screen.getByRole('heading', { name: '이의 신청' }).closest('section')!;
    expect(within(part).getAllByRole('link')).toHaveLength(1);
    expect(within(part).getByRole('link', { name: '이의 신청하기' })).toHaveAttribute(
      'href',
      `/support/inquiries/new?category=APPEAL&appeal=SANCTION&related=${restrictedSuspended.id}`,
    );
    expect(
      within(part).getByText('한 번만 신청할 수 있고, 7일 안에 결과를 알려 드립니다.'),
    ).toBeVisible();
  });

  it.each([
    [
      "a report's page",
      <ReportDetailScreen key="r" report={ready(reportAppealed)} unreadCount={0} />,
    ],
    [
      "a measure's page",
      <MeasureDetailScreen key="m" measure={ready(measureAppealed)} unreadCount={0} />,
    ],
  ])('holds the appeal written in the same row on %s', (_name, page) => {
    render(page);
    const { row } = appealPart();
    expect(within(row).getByText('보낸 이의 신청')).toBeVisible();
    expect(row.querySelector('.lucide-scale')).not.toBeNull();
    expect(screen.queryByText('이의 신청하기')).toBeNull();
  });

  it("gives the button's place to a row of the appeal written on the restricted member's page", () => {
    render(
      restrictedTo({
        ...restrictedSuspended,
        appeal: { inquiryId: 'q5', sentAt: '12월 18일', state: 'reviewing' },
      }),
    );
    const { row } = appealPart();
    expect(within(row).getByText('보낸 이의 신청')).toBeVisible();
    expect(row).toHaveAttribute('href', '/support/inquiries/q5');
    expect(screen.queryByText('이의 신청하기')).toBeNull();
  });
});
