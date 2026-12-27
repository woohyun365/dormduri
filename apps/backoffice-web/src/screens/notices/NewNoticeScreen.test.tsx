import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backofficeNoticeDraftCreateRequestSchema } from '@repo/shared/backoffice';
import { noticeDraft, noticeWithdrawn } from '../../ui/__stories__/notice-fixtures';
import { NewNoticeScreen } from './NewNoticeScreen';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  router.push.mockReset();
});

const save = () => userEvent.click(screen.getByRole('button', { name: '초안 저장' }));

describe('NewNoticeScreen', () => {
  it('names the empty fields before calling the BFF', async () => {
    render(<NewNoticeScreen source={null} />);
    await save();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '저장할 수 없습니다. 제목을 입력하세요. 요약을 입력하세요. 본문을 입력하세요.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('saves a maintenance draft in Korean time, its end following the maintenance, and opens it', async () => {
    fetchMock.mockResolvedValue(Response.json({ notice: noticeDraft }));
    render(<NewNoticeScreen source={null} />);
    await userEvent.type(screen.getByRole('textbox', { name: '제목' }), '점검');
    await userEvent.type(screen.getByRole('textbox', { name: '요약' }), '새벽에 점검합니다.');
    await userEvent.type(screen.getByRole('textbox', { name: '본문' }), '로그인을 쓸 수 없습니다.');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '중요도' }), 'MAINTENANCE');
    fireEvent.change(screen.getByLabelText('점검 시작(KST)'), {
      target: { value: '2026-12-05T02:00' },
    });
    fireEvent.change(screen.getByLabelText('점검 끝(KST)'), {
      target: { value: '2026-12-05T05:00' },
    });
    await save();

    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/notices/${noticeDraft.id}`));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/notices');
    const body: unknown = JSON.parse(String(init!.body));
    expect(backofficeNoticeDraftCreateRequestSchema.safeParse(body).error?.issues).toBeUndefined();
    expect(body).toMatchObject({
      severity: 'MAINTENANCE',
      publishedAt: null,
      expiresAt: '2026-12-04T20:00:00.000Z',
      maintenanceStartsAt: '2026-12-04T17:00:00.000Z',
      maintenanceEndsAt: '2026-12-04T20:00:00.000Z',
    });
    // The draft is opening: a second press sends nothing.
    expect(screen.getByRole('button', { name: '초안 저장' })).toBeDisabled();
  });

  it('takes a title of 50 characters and counts them', async () => {
    render(<NewNoticeScreen source={null} />);
    const title = screen.getByRole('textbox', { name: '제목' });
    expect(title).toHaveAccessibleDescription('0 / 50자');
    await userEvent.type(title, '가'.repeat(51));
    expect(title).toHaveValue('가'.repeat(50));
    expect(title).toHaveAccessibleDescription('50 / 50자');
  });

  it('starts from the text of an earlier notice', () => {
    render(<NewNoticeScreen source={noticeWithdrawn} />);
    expect(screen.getByRole('textbox', { name: '제목' })).toHaveValue(noticeWithdrawn.title);
    expect(screen.getByRole('combobox', { name: '중요도' })).toHaveValue('CRITICAL');
    expect(screen.getByLabelText('게시 시작(KST)')).toHaveValue('');
  });
});
