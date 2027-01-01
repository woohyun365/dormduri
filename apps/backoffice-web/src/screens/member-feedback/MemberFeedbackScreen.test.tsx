import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberFeedbackResponse } from '@repo/shared/backoffice';
import {
  collectingFeedback,
  memberFeedback,
  memberFeedbackNotes,
  noFeedback,
} from '@/ui/__stories__/member-feedback-fixtures';
import { periodLabel } from './member-feedback-labels';
import { MemberFeedbackScreen } from './MemberFeedbackScreen';

// Member feedback (data-retention.md DR-R28): what the API leaves out as too few is said so and never read as zero.

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const show = (feedback: MemberFeedbackResponse) =>
  render(<MemberFeedbackScreen feedback={feedback} />);
const table = () =>
  within(screen.getByRole('table'))
    .getAllByRole<HTMLTableRowElement>('row')
    .map((row) => [...row.cells].map((cell) => cell.textContent));

describe('member feedback', () => {
  it('shows the newest period beside the one before, with the small choices as one sum', () => {
    show(memberFeedback);
    expect(table()).toEqual([
      ['이유', '분포', '2027년 3월', '2027년 1~2월'],
      ['더 이상 필요하지 않아요', '', '14건', '9건'],
      ['마음에 맞는 회원이 없어요', '', '9건', '11건'],
      ['사용하기 불편해요', '', '7건', '6건'],
      ['자주 쓰지 않아요', '', '5건', '합계에 포함'],
      ['적게 고른 이유 합계', '', '7건', '8건'],
      ['고르지 않음', '', '12건', '10건'],
      ['전체', '', '54건', '44건'],
    ]);
  });

  it('shows an earlier period on choice, and the first one alone', async () => {
    show(memberFeedback);
    await userEvent.selectOptions(screen.getByLabelText('기간'), '2026년 12월');
    expect(table()).toEqual([
      ['이유', '분포', '2026년 12월'],
      ['더 이상 필요하지 않아요', '', '12건'],
      ['고르지 않음', '', '11건'],
      ['전체', '', '23건'],
    ]);
  });

  it('tells answers coming in from no answer at all', () => {
    const { unmount } = show(collectingFeedback);
    expect(screen.getByRole('region', { name: '탈퇴 이유' })).toHaveTextContent('모으는 중입니다.');
    expect(screen.queryByRole('table')).toBeNull();
    unmount();
    show(noFeedback);
    expect(screen.getByText('받은 의견이 없습니다.')).toBeVisible();
  });

  it('shows a question and a choice it has no name for as their codes', () => {
    show({
      surveys: [
        {
          survey: 'SEASON',
          question: 'NEXT',
          collecting: false,
          periods: [
            {
              startsOn: '2027-03-01',
              endsOn: '2027-03-31',
              total: 10,
              choices: [{ choice: 'LATER', count: 10 }],
              smallChoicesTotal: null,
            },
          ],
        },
      ],
    });
    expect(screen.getByRole('region', { name: 'SEASON.NEXT' })).toHaveTextContent('LATER');
  });
});

// What members wrote (data-retention.md DR-R31), which the page reads for the owner only (operator-access.md OA-R9).
describe('what members wrote', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const notes = memberFeedbackNotes.periods[0]!.notes;
  const showNotes = () =>
    render(<MemberFeedbackScreen feedback={memberFeedback} notes={memberFeedbackNotes} />);
  const written = (name: string) => screen.getByRole('region', { name });
  const askFirst = async () => {
    await userEvent.click(screen.getAllByRole('button', { name: '지우기' })[0]!);
    return screen.getByRole('alertdialog', { name: '글 지우기' });
  };

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    router.refresh.mockReset();
  });

  it('lists the notes of the chosen period under its counts', async () => {
    showNotes();
    const list = written("'그 밖의 이유'에 쓴 글 · 2027년 3월");
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.querySelector('p')?.textContent),
    ).toEqual(notes.map(({ body }) => body));
    await userEvent.selectOptions(screen.getByLabelText('기간'), '2027년 1~2월');
    expect(written("'그 밖의 이유'에 쓴 글 · 2027년 1~2월")).toHaveTextContent(
      '남아 있는 글이 없습니다.',
    );
    expect(screen.queryByText(notes[0]!.body)).toBeNull();
  });

  it('says nothing of notes to an operator the page read none for', () => {
    show(memberFeedback);
    expect(screen.getAllByRole('region').map((region) => region.id)).not.toContain(
      'feedback-withdrawal-reason-notes',
    );
    expect(screen.queryByText(/쓴 글/u)).toBeNull();
  });

  it('deletes a note only after the confirmation, then says so and reads the page again', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    showNotes();
    const dialog = await askFirst();
    expect(dialog).toHaveTextContent(notes[0]!.body);
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: '지우기' }));

    const result = await screen.findByText('글을 지웠습니다.');
    expect(result).toHaveFocus();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `/api/member-feedback/notes/${notes[0]!.id}/delete`,
    ]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('keeps the confirmation open and says why when the note was not deleted', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: 'internal_error' } }, { status: 500 }),
    );
    showNotes();
    const dialog = await askFirst();
    await userEvent.click(within(dialog).getByRole('button', { name: '지우기' }));
    expect(await within(dialog).findByRole('alert')).toBeVisible();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe('the name of a period', () => {
  it.each([
    ['2027-03-01', '2027-03-31', '2027년 3월'],
    ['2027-01-01', '2027-02-28', '2027년 1~2월'],
    ['2026-12-01', '2027-01-31', '2026년 12월~2027년 1월'],
    ['2027-03-05', '2027-03-31', '2027-03-05 ~ 2027-03-31'],
  ])('reads %s to %s as %s', (startsOn, endsOn, label) => {
    expect(periodLabel({ startsOn, endsOn })).toBe(label);
  });
});
