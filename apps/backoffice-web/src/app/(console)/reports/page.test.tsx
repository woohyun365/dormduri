import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackofficePermission } from '@repo/shared/backoffice';
import { activeReportOperator, messageReport, openReports } from '@/ui/__stories__/report-fixtures';

// The list names no member, and each read of one report is recorded as a view (operator-access.md OA-R12): one read a
// page, never without the permission or for an id that is not one.

const fakes = vi.hoisted(() => ({ list: vi.fn(), one: vi.fn(), session: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/server/backoffice-read', () => ({
  readBackoffice: fakes.list,
  readBackofficeTarget: fakes.one,
}));
vi.mock('@/server/session', () => ({
  requireFullSession: fakes.session,
  hasPermission: (
    session: { permissions: readonly BackofficePermission[] },
    permission: BackofficePermission,
  ) => session.permissions.includes(permission),
}));
const { default: ReportsPage } = await import('./page');
const { default: ReportPage } = await import('./[reportId]/page');

function signIn(without: readonly BackofficePermission[] = []) {
  const { session } = activeReportOperator;
  fakes.session.mockResolvedValue({
    ...activeReportOperator,
    session: {
      ...session,
      permissions: session.permissions.filter((permission) => !without.includes(permission)),
    },
  });
  fakes.list.mockResolvedValue({
    kind: 'ok',
    data: { items: openReports, pageInfo: { hasNextPage: false, nextCursor: null } },
  });
  fakes.one.mockResolvedValue({ kind: 'ok', data: messageReport });
}
const openList = async (query: Record<string, string> = {}) =>
  render(await ReportsPage({ searchParams: Promise.resolve(query) }));
const openOne = async (reportId = messageReport.report.id) =>
  render(await ReportPage({ params: Promise.resolve({ reportId }) }));

afterEach(() => {
  fakes.list.mockReset();
  fakes.one.mockReset();
});

describe('/reports', () => {
  it('reads the list its address asks for and opens no report', async () => {
    signIn();
    await openList({ status: 'IN_REVIEW', riskTier: 'HIGH' });
    expect(fakes.list).toHaveBeenCalledTimes(1);
    const [path, , query] = fakes.list.mock.calls[0]!;
    expect(path).toBe('/reports');
    expect(String(query)).toBe('status=IN_REVIEW&riskTier=HIGH');
    expect(fakes.one).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: '신고 목록' })).toBeVisible();
  });

  it('reads nothing without the permission', async () => {
    signIn(['admin:report:read']);
    await openList();
    await openOne();
    expect(fakes.list).not.toHaveBeenCalled();
    expect(fakes.one).not.toHaveBeenCalled();
  });
});

describe('/reports/:id', () => {
  it('reads the report once and offers each action only with its permission', async () => {
    signIn();
    await openOne();
    expect(fakes.one).toHaveBeenCalledTimes(1);
    expect(fakes.one.mock.calls[0]![0]).toBe(`/reports/${messageReport.report.id}`);
    expect(screen.getByRole('button', { name: '검토 시작' })).toBeVisible();
    expect(screen.getByRole('link', { name: '회원 열기' })).toBeVisible();
    cleanup();
    signIn(['admin:report:decide', 'admin:user:read']);
    await openOne();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByRole('link', { name: '회원 열기' })).toBeNull();
  });

  it('reads nothing for an id that is not one', async () => {
    signIn();
    await expect(openOne('../users')).rejects.toThrow('not found');
    expect(fakes.one).not.toHaveBeenCalled();
  });
});
