import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackofficeReportDetailResponse } from '@repo/shared/backoffice';
import { showSessionEnd } from '@/client/session-end';
import {
  earlierMeasuresReport,
  messageReport,
  profileReport,
  RENDERED_AT,
  replacedMeasureReport,
  resolvedReport,
  withdrawnReport,
} from '@/ui/__stories__/report-fixtures';
import { MEMBER_ID } from '@/ui/__stories__/user-fixtures';
import { ReportScreen } from './ReportScreen';

const passkey = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => passkey);
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

// One report (operator-access.md OA-R12, incident-enforcement.md): the decision sends what the operator chose, a step that
// stops the account is confirmed first, and the screen draws the answer instead of reading the report again.

const fetchMock = vi.fn<typeof fetch>();
const failed = (status: number, code: string) => Response.json({ error: { code } }, { status });
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  ]);
const ID = messageReport.report.id;
const DECIDE = `/api/reports/${ID}/decision`;
const answered = (fields: object = {}) =>
  Response.json({
    reportId: ID,
    status: 'RESOLVED',
    reviewStartedAt: RENDERED_AT,
    closedAt: RENDERED_AT,
    resolution: 'ACTION_TAKEN',
    ...fields,
  });

const show = (
  detail: BackofficeReportDetailResponse = messageReport,
  { canDecide = true, canOpenMember = true } = {},
) =>
  render(
    <ReportScreen
      readId={crypto.randomUUID()}
      detail={detail}
      canDecide={canDecide}
      canOpenMember={canOpenMember}
      renderedAt={RENDERED_AT}
    />,
  );
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const choose = (label: string, value: string) =>
  userEvent.selectOptions(screen.getByLabelText(label), value);

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  act(() => showSessionEnd(null));
  expect(router.refresh).not.toHaveBeenCalled();
  fetchMock.mockReset();
  passkey.startAuthentication.mockReset();
});

describe('the measures of earlier accounts', () => {
  const COUNTED = /전 계정의 조치 2건을 함께 셌습니다/u;
  const takeAction = () => choose('결과', 'ACTION_TAKEN');

  it('are told beside the suggested step they count in, with the way to the member', async () => {
    show(earlierMeasuresReport);
    await takeAction();
    expect(screen.getByText(COUNTED)).toBeVisible();
    expect(screen.getByRole('link', { name: '회원 상세에서 보기' })).toHaveAttribute(
      'href',
      `/users/${earlierMeasuresReport.reportedMember!.userId}?purpose=REPORT_REVIEW`,
    );
  });

  it('have no link for an operator who cannot open members', async () => {
    show(earlierMeasuresReport, { canOpenMember: false });
    await takeAction();
    expect(screen.getByText(COUNTED)).toBeVisible();
    expect(screen.queryByRole('link', { name: '회원 상세에서 보기' })).toBeNull();
  });

  it('are not mentioned when none counts', async () => {
    show();
    await takeAction();
    expect(screen.queryByText(/전 계정/u)).toBeNull();
  });
});

describe('what the report shows', () => {
  it('names both members by id only and marks the reported text among those around it', () => {
    show();
    expect(screen.getByRole('region', { name: '대화 메시지 신고' })).toHaveTextContent(
      messageReport.report.reporterUserId,
    );
    const texts = within(screen.getByRole('region', { name: '신고된 글' })).getAllByRole(
      'listitem',
    );
    expect(texts.map((item) => item.textContent?.includes('가만두지'))).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(texts[2]).toHaveTextContent('신고받은 회원 · 메시지');
    expect(within(texts[2]!).getByText('신고된 글')).toBeVisible();
    expect(screen.getByRole('link', { name: '회원 열기' })).toHaveAttribute(
      'href',
      `/users/${MEMBER_ID}?purpose=REPORT_REVIEW`,
    );
  });

  it('claims no text where the record moved to the restricted store', () => {
    show(withdrawnReport);
    expect(screen.getByText(/이 자리의 기록은 제한 보관소로 옮겼습니다/u)).toBeVisible();
    expect(screen.getByRole('region', { name: '신고받은 회원' })).toHaveTextContent('탈퇴한 회원');
  });

  it('tells a measure another one took the place of from one taken back', () => {
    show(replacedMeasureReport);
    expect(screen.getByRole('row', { name: /이용 정지/u })).toHaveTextContent('변경됨');
    expect(screen.queryByText('취소됨')).toBeNull();
  });

  it('offers nothing to do without the permissions, or once it is decided', () => {
    show(messageReport, { canDecide: false, canOpenMember: false }).unmount();
    show(resolvedReport);
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByRole('region', { name: '결정' })).toBeNull();
    expect(screen.getByText('위반을 확인하고 조치')).toBeVisible();
  });

  it('takes the texts away when the session ends and does not bring them back', () => {
    show();
    act(() => showSessionEnd('idle'));
    act(() => showSessionEnd(null));
    expect(document.body).not.toHaveTextContent('가만두지');
    expect(screen.getByRole('status')).toHaveTextContent('접속이 끝나 신고 내용을 지웠습니다.');
  });
});

describe('the work on it', () => {
  it('starts the review and shows the new state', async () => {
    fetchMock.mockResolvedValueOnce(
      answered({ status: 'IN_REVIEW', closedAt: null, resolution: null }),
    );
    show();
    await press('검토 시작');
    expect(await screen.findByText(/검토를 시작했습니다/u)).toBeVisible();
    expect(calls()).toEqual([[`/api/reports/${ID}/review-start`, undefined]]);
    expect(screen.getByText('검토 중')).toBeVisible();
    expect(screen.queryByRole('button', { name: '검토 시작' })).toBeNull();
    expect(screen.getByRole('form', { name: '신고 결정' })).toBeVisible();
  });

  it('closes a report without a measure in one step', async () => {
    fetchMock.mockResolvedValueOnce(answered({ resolution: 'NO_ACTION' }));
    show();
    expect(screen.getByRole('button', { name: '결정하기' })).toBeDisabled();
    await choose('결과', 'NO_ACTION');
    await press('결정하기');
    expect(await screen.findByText(/신고한 회원에게 결과를 알렸습니다/u)).toBeVisible();
    expect(calls()).toEqual([[DECIDE, { resolution: 'NO_ACTION' }]]);
    expect(screen.queryByRole('region', { name: '결정' })).toBeNull();
  });

  it('confirms a suspension before it asks for the passkey', async () => {
    show();
    await choose('결과', 'ACTION_TAKEN');
    await choose('위반 정도', 'CRITICAL');
    await press('결정하기');
    const dialog = screen.getByRole('alertdialog', { name: '이용 정지 확인' });
    expect(fetchMock).not.toHaveBeenCalled();
    passkey.startAuthentication.mockResolvedValue({ id: 'credential' });
    fetchMock
      .mockResolvedValueOnce(failed(403, 'reauthentication_required'))
      .mockResolvedValueOnce(Response.json({ challengeId: 'c', options: {} }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(answered());
    await userEvent.click(within(dialog).getByRole('button', { name: '이용 정지하기' }));
    expect(await screen.findByText(/조치하고 두 회원에게 알렸습니다/u)).toBeVisible();
    const decision = {
      resolution: 'ACTION_TAKEN',
      reason: 'THREAT',
      sanction: { kind: 'SUSPENSION', severity: 'CRITICAL', stepOverrideReason: null },
      hideReportedText: false,
    };
    expect(calls().filter(([url]) => url === DECIDE)).toEqual([
      [DECIDE, decision],
      [DECIDE, decision],
    ]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('says that a measure on a withdrawn member is a record only', async () => {
    show(withdrawnReport);
    await choose('결과', 'ACTION_TAKEN');
    await choose('위반 정도', 'CRITICAL');
    expect(screen.getByLabelText('조치')).toHaveAccessibleDescription(
      '탈퇴한 회원이라 이용 제한은 걸리지 않습니다.',
    );
    await press('결정하기');
    expect(screen.getByRole('alertdialog', { name: '이용 정지 확인' })).toHaveAccessibleDescription(
      '탈퇴한 회원입니다. 이용 정지 기록만 남기고 신고를 끝냅니다. 회원에게 알림과 메일은 가지 않습니다.',
    );
  });

  it('keeps the confirmation open when the decision is refused', async () => {
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    show();
    await choose('결과', 'ACTION_TAKEN');
    await choose('위반 정도', 'CRITICAL');
    await press('결정하기');
    await press('이용 정지하기');
    expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent(
      '결정하지 못했습니다.',
    );
    expect(screen.getByText('검토 전')).toBeVisible();
  });

  it('hides the reported text alone, or with a step', async () => {
    fetchMock.mockResolvedValueOnce(answered());
    show(profileReport);
    await choose('결과', 'ACTION_TAKEN');
    await choose('무엇을 할지', 'TEXT_ONLY');
    await press('결정하기');
    await screen.findByText(/결정했습니다/u);
    expect(calls()[0]![1]).toEqual({
      resolution: 'ACTION_TAKEN',
      reason: 'HATE_OR_DISCRIMINATION',
      sanction: null,
      hideReportedText: true,
    });
  });

  it('says that the texts and the record were read before the decision', async () => {
    fetchMock.mockResolvedValueOnce(answered());
    show({
      ...profileReport,
      reportedMember: { ...profileReport.reportedMember!, sanctions: [], contentMeasures: [] },
    });
    expect(screen.getByText('제재나 글을 가린 기록이 없습니다.')).toBeVisible();
    await choose('결과', 'ACTION_TAKEN');
    await choose('무엇을 할지', 'TEXT_ONLY');
    await press('결정하기');
    await screen.findByText(/결정했습니다/u);
    expect(screen.queryByText('제재나 글을 가린 기록이 없습니다.')).toBeNull();
    expect(screen.getByRole('region', { name: '신고받은 회원' })).toHaveTextContent(
      '이번 조치는 회원의 제재 이력에서 볼 수 있습니다.',
    );
    expect(screen.getByRole('region', { name: '신고된 글' })).toHaveTextContent('가려 둔 글');
  });

  it('sends the guide for a profile mismatch with its own reason', async () => {
    fetchMock.mockResolvedValueOnce(answered());
    show(profileReport);
    await choose('결과', 'ACTION_TAKEN');
    await choose('무엇을 할지', 'FEEDBACK');
    await userEvent.click(screen.getByRole('checkbox', { name: /신고된 글도 가리기/u }));
    await press('결정하기');
    await screen.findByText(/결정했습니다/u);
    expect(calls()[0]![1]).toEqual({
      resolution: 'ACTION_TAKEN',
      reason: 'FALSE_PROFILE',
      sanction: { kind: 'FEEDBACK' },
      hideReportedText: true,
    });
  });
});
