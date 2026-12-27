import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backofficeNoticeDraftUpdateRequestSchema,
  backofficeNoticePublishedUpdateRequestSchema,
} from '@repo/shared/backoffice';
import {
  noticeDraft,
  noticeEnded,
  noticeLive,
  noticeMaintenanceDraft,
  noticePassedDraft,
  noticeScheduled,
  NOTICES_DRAWN_AT,
  noticeWithdrawn,
} from '../../ui/__stories__/notice-fixtures';
import type { NoticeDetail } from './notice-form';
import { NoticeEditor } from './NoticeEditor';

// One notice in each stage (backoffice-web README §9): the actions a stage and a permission offer, the revision every
// write goes with, and the passkey before anything members read changes.

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => browser);
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  // The stage and every check before sending are as of the drawing time; the browser clock never decides them.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(NOTICES_DRAWN_AT) });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  fetchMock.mockReset();
  browser.startAuthentication.mockReset();
  router.push.mockReset();
  router.refresh.mockReset();
});

const failed = (status: number, code: string) => Response.json({ error: { code } }, { status });
const answered = (notice: NoticeDetail) => Response.json({ notice });
const sent = (index: number) => {
  const [url, init] = fetchMock.mock.calls[index]!;
  return { url, body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined };
};

function show(
  notice: NoticeDetail,
  permissions: { readonly canEdit: boolean; readonly canPublish: boolean } = {
    canEdit: true,
    canPublish: true,
  },
) {
  return render(<NoticeEditor notice={notice} renderedAt={NOTICES_DRAWN_AT} {...permissions} />);
}

const button = (name: string) => screen.queryByRole('button', { name });
const title = () => screen.getByRole('textbox', { name: '제목' });
const typeTitle = () => userEvent.type(title(), ' 개정');

async function confirm(open: string, dialog: string, yes: string) {
  await userEvent.click(screen.getByRole('button', { name: open }));
  await userEvent.click(
    within(screen.getByRole('alertdialog', { name: dialog })).getByRole('button', { name: yes }),
  );
}

describe('the actions of a stage', () => {
  it.each([
    ['a draft', noticeDraft, ['저장', '지금 게시', '초안 버리기'], true],
    [
      'a draft with a start ahead',
      noticeMaintenanceDraft,
      ['저장', '게시 예약', '초안 버리기'],
      true,
    ],
    ['a scheduled notice', noticeScheduled, ['게시한 공지 고치기', '예약 취소'], true],
    ['a live notice', noticeLive, ['게시한 공지 고치기', '공지 내리기'], true],
    ['an ended notice', noticeEnded, [], false],
    ['a withdrawn notice', noticeWithdrawn, [], false],
  ] as const)('offers for %s only its own actions', (_, notice, actions, editable) => {
    show(notice);
    expect(screen.queryAllByRole('button').map((item) => item.textContent)).toEqual(actions);
    if (editable) expect(title()).toBeEnabled();
    else expect(title()).toBeDisabled();
  });

  it('moves the start of a draft and not of a published notice', () => {
    const { unmount } = show(noticeDraft);
    expect(screen.getByLabelText('게시 시작(KST)')).toBeEnabled();
    unmount();
    show(noticeScheduled);
    expect(screen.getByLabelText('게시 시작(KST)')).toBeDisabled();
    expect(screen.getByLabelText('게시 끝(KST)')).toBeEnabled();
  });

  it('copies an ended or withdrawn notice into a new draft', () => {
    show(noticeWithdrawn);
    expect(screen.getByRole('link', { name: '이 내용으로 새 초안 만들기' })).toHaveAttribute(
      'href',
      `/notices/new?from=${noticeWithdrawn.id}`,
    );
  });

  it('offers the edit permission no publication and the publish permission no draft change', () => {
    const { unmount } = show(noticeDraft, { canEdit: true, canPublish: false });
    expect(button('저장')).not.toBeNull();
    expect(button('지금 게시')).toBeNull();
    unmount();
    const { unmount: closePublisher } = show(noticeDraft, { canEdit: false, canPublish: true });
    expect(button('저장')).toBeNull();
    expect(button('초안 버리기')).toBeNull();
    expect(button('지금 게시')).toBeEnabled();
    expect(title()).toBeDisabled();
    closePublisher();
    show(noticeLive, { canEdit: true, canPublish: false });
    expect(button('게시한 공지 고치기')).toBeNull();
    expect(button('공지 내리기')).toBeNull();
    expect(title()).toBeDisabled();
  });

  it('keeps the publication closed while its planned start passed or a change is unsaved', async () => {
    const { unmount } = show(noticePassedDraft);
    expect(button('게시 예약')).toBeDisabled();
    expect(screen.getByText(/예정한 게시 시작이 지났습니다/u)).toBeVisible();
    unmount();
    show(noticeDraft);
    expect(button('지금 게시')).toBeEnabled();
    await typeTitle();
    expect(button('지금 게시')).toBeDisabled();
  });
});

describe('a save', () => {
  it('sends the draft at the revision the screen read and then at the one it was answered', async () => {
    fetchMock.mockImplementation(async () =>
      answered({ ...noticeDraft, title: `${noticeDraft.title} 개정`, revision: 3 }),
    );
    show(noticeDraft);
    expect(button('저장')).toBeDisabled();
    await typeTitle();
    await userEvent.click(button('저장')!);
    expect(await screen.findByText(/초안을 저장했습니다/u)).toBeVisible();
    expect(sent(0).url).toBe(`/api/notices/${noticeDraft.id}`);
    expect(
      backofficeNoticeDraftUpdateRequestSchema.safeParse(sent(0).body).error?.issues,
    ).toBeUndefined();
    expect(sent(0).body).toMatchObject({ revision: 2, title: `${noticeDraft.title} 개정` });
    expect(button('저장')).toBeDisabled();

    await userEvent.type(title(), ' 둘');
    await userEvent.click(button('저장')!);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sent(1).body).toMatchObject({ revision: 3 });
  });

  it('keeps its revision and its changes when a newer notice arrives', async () => {
    fetchMock.mockResolvedValue(failed(409, 'conflict'));
    const { rerender } = show(noticeDraft);
    await typeTitle();
    rerender(
      <NoticeEditor
        notice={{ ...noticeDraft, title: '다른 제목', revision: 3 }}
        renderedAt={NOTICES_DRAWN_AT}
        canEdit
        canPublish
      />,
    );
    expect(title()).toHaveValue(`${noticeDraft.title} 개정`);
    await userEvent.click(button('저장')!);
    expect(await screen.findByRole('alert')).toHaveTextContent('이미 처리됐거나');
    expect(sent(0).body).toMatchObject({ revision: 2 });
    expect(title()).toHaveValue(`${noticeDraft.title} 개정`);
  });

  it('shows a newer notice when nothing is unsaved', () => {
    const { rerender } = show(noticeDraft);
    rerender(
      <NoticeEditor
        notice={{ ...noticeDraft, title: '다른 제목', revision: 3 }}
        renderedAt={NOTICES_DRAWN_AT}
        canEdit
        canPublish
      />,
    );
    expect(title()).toHaveValue('다른 제목');
  });

  it('shows the long title of an older notice whole and asks to shorten it before a save', async () => {
    const older = '가'.repeat(51);
    show({ ...noticeLive, title: older });
    expect(title()).toHaveValue(older);
    expect(title()).toHaveAccessibleDescription('51 / 50자');
    await userEvent.type(screen.getByRole('textbox', { name: '요약' }), ' 더');
    await userEvent.click(button('게시한 공지 고치기')!);
    expect(await screen.findByText(/제목을 50자 이내로 줄이세요\./u)).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('changes a live notice after a passkey, and sends no start', async () => {
    fetchMock
      .mockResolvedValueOnce(failed(403, 'reauthentication_required'))
      .mockResolvedValueOnce(Response.json({ challengeId: 'challenge', options: {} }))
      .mockResolvedValueOnce(Response.json({ reauthenticatedUntil: '2026-12-01T01:05:00.000Z' }))
      .mockResolvedValueOnce(answered({ ...noticeLive, revision: 5 }));
    browser.startAuthentication.mockResolvedValue({ id: 'credential' });
    show(noticeLive);
    await typeTitle();
    await userEvent.click(button('게시한 공지 고치기')!);
    expect(await screen.findByText(/공지를 고쳤습니다/u)).toBeVisible();
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
    expect(sent(3).url).toBe(`/api/notices/${noticeLive.id}/published`);
    expect(sent(3).body).toEqual(sent(0).body);
    expect(
      backofficeNoticePublishedUpdateRequestSchema.safeParse(sent(3).body).error?.issues,
    ).toBeUndefined();
  });

  it('refuses for a live notice an end that passed, before calling the BFF', async () => {
    show(noticeLive);
    fireEvent.change(screen.getByLabelText('게시 끝(KST)'), {
      target: { value: '2026-12-01T09:00' },
    });
    await userEvent.click(button('게시한 공지 고치기')!);
    expect(screen.getByRole('alert')).toHaveTextContent('게시 끝이 이미 지났습니다.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('judges a new end with the drawing time, not a browser clock that runs ahead', async () => {
    vi.setSystemTime(Date.parse(NOTICES_DRAWN_AT) + 10 * 60_000);
    fetchMock.mockResolvedValueOnce(answered({ ...noticeLive, revision: 5 }));
    show(noticeLive);
    fireEvent.change(screen.getByLabelText('게시 끝(KST)'), {
      target: { value: '2026-12-01T10:05' },
    });
    await userEvent.click(button('게시한 공지 고치기')!);
    expect(await screen.findByText(/공지를 고쳤습니다/u)).toBeVisible();
    expect(sent(0).url).toBe(`/api/notices/${noticeLive.id}/published`);
  });
});

describe('a change of stage', () => {
  it('publishes now, shows the notice live at the database time and moves focus to the result', async () => {
    fetchMock.mockResolvedValue(
      answered({
        ...noticeDraft,
        status: 'PUBLISHED',
        revision: 3,
        publishedAt: '2026-12-01T01:00:20.000Z',
      }),
    );
    show(noticeDraft);
    await confirm('지금 게시', '지금 게시', '게시하기');
    const text = await screen.findByText(/공지를 게시했습니다/u);
    await waitFor(() => expect(text.closest('[role="status"]')).toHaveFocus());
    expect(sent(0)).toEqual({
      url: `/api/notices/${noticeDraft.id}/publish`,
      body: { revision: 2, publishedAt: null },
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // The published start is after the drawing time; the notice is live, not scheduled.
    expect(button('공지 내리기')).not.toBeNull();
    expect(button('예약 취소')).toBeNull();
  });

  it('schedules at the saved start and cancels the schedule back to a draft', async () => {
    fetchMock.mockResolvedValueOnce(answered({ ...noticeMaintenanceDraft, ...noticeScheduled }));
    show(noticeMaintenanceDraft);
    await confirm('게시 예약', '게시 예약', '예약하기');
    expect(await screen.findByText(/공지를 예약했습니다/u)).toBeVisible();
    expect(sent(0).body).toEqual({
      revision: 2,
      publishedAt: noticeMaintenanceDraft.publishedAt,
    });
    fetchMock.mockResolvedValueOnce(answered({ ...noticeMaintenanceDraft, revision: 4 }));
    await userEvent.click(button('예약 취소')!);
    expect(await screen.findByText(/예약을 취소했습니다/u)).toBeVisible();
    expect(sent(1)).toEqual({
      url: expect.stringMatching(/\/cancel-schedule$/u),
      body: { revision: 3 },
    });
    expect(button('게시 예약')).toBeEnabled();
  });

  it('keeps a refused publication in its confirmation, in words about the times', async () => {
    fetchMock.mockResolvedValue(failed(400, 'invalid_request'));
    show(noticeMaintenanceDraft);
    await confirm('게시 예약', '게시 예약', '예약하기');
    const dialog = screen.getByRole('alertdialog', { name: '게시 예약' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('지금 시각에 맞지 않아');
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('withdraws a live notice and leaves nothing to change', async () => {
    fetchMock.mockResolvedValue(
      answered({
        ...noticeLive,
        status: 'WITHDRAWN',
        revision: 5,
        withdrawnAt: '2026-12-01T01:00:20.000Z',
      }),
    );
    show(noticeLive);
    await confirm('공지 내리기', '공지 내리기', '내리기');
    expect(await screen.findByText(/공지를 내렸습니다/u)).toBeVisible();
    expect(sent(0)).toEqual({
      url: `/api/notices/${noticeLive.id}/withdraw`,
      body: { revision: 4 },
    });
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(title()).toBeDisabled();
  });

  it('sends nothing more when the operator cancels the passkey', async () => {
    fetchMock
      .mockResolvedValueOnce(failed(403, 'reauthentication_required'))
      .mockResolvedValueOnce(Response.json({ challengeId: 'challenge', options: {} }));
    browser.startAuthentication.mockRejectedValue(new Error('cancelled'));
    show(noticeLive);
    await confirm('공지 내리기', '공지 내리기', '내리기');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(button('공지 내리기')).not.toBeNull();
  });

  it('discards a draft and goes back to the list', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    show(noticeDraft);
    await confirm('초안 버리기', '초안 버리기', '버리기');
    await waitFor(() => expect(router.push).toHaveBeenCalledExactlyOnceWith('/notices'));
    expect(sent(0)).toEqual({
      url: `/api/notices/${noticeDraft.id}/discard`,
      body: { revision: 2 },
    });
  });
});

describe('unsaved changes', () => {
  it('asks before an in-app link and goes only when confirmed', async () => {
    render(
      <>
        <a href="/audit">감사</a>
        <NoticeEditor notice={noticeDraft} renderedAt={NOTICES_DRAWN_AT} canEdit canPublish />
      </>,
    );
    await typeTitle();
    await userEvent.click(screen.getByRole('link', { name: '감사' }));
    const dialog = screen.getByRole('alertdialog', { name: '저장하지 않은 변경' });
    expect(router.push).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: '저장하지 않고 떠나기' }));
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/audit');
  });

  it('sends nothing on Enter in a field', async () => {
    show(noticeLive);
    await userEvent.type(title(), ' 개정{Enter}');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
