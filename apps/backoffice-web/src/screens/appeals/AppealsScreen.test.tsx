import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noteTicketChange, takeListIsOld } from '@/screens/support/ticket-changes';
import { APPEAL_CURSOR, APPEALS_DRAWN_AT, openAppeals } from '@/ui/__stories__/appeal-fixtures';
import { AppealsScreen } from './AppealsScreen';

// The list of open appeals (backoffice-web README §17): what a row shows without opening it, and where it opens.

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  router.refresh.mockReset();
  takeListIsOld();
});

const show = (appeals = openAppeals, nextCursor: string | null = null) =>
  render(<AppealsScreen appeals={appeals} nextCursor={nextCursor} renderedAt={APPEALS_DRAWN_AT} />);
const rows = () => screen.getAllByRole('row').slice(1);

describe('the open appeals', () => {
  it('say the kind, the state and the times, and mark the one past its deadline', () => {
    show();
    expect(
      within(rows()[0]!)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([
      'a1f04c72',
      '이용 제한 조치',
      '답변 필요',
      '2026-12-22 18:20기한 지남',
      '2026-12-15 18:20',
      '2026-12-18 11:11',
    ]);
    expect(screen.getAllByText('기한 지남')).toHaveLength(1);
  });

  it('open on their own screen, and one against a report result as the inquiry it is answered in', () => {
    show();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      openAppeals.map(({ id, appealCategory }) =>
        appealCategory === 'REPORT_RESULT' ? `/support/${id}` : `/appeals/${id}`,
      ),
    );
  });

  it('link the next page by the cursor of the API', () => {
    show(openAppeals, APPEAL_CURSOR);
    expect(screen.getByRole('link', { name: '다음 이의 보기' })).toHaveAttribute(
      'href',
      `/appeals?cursor=${APPEAL_CURSOR}`,
    );
  });

  it('are read again once after this tab decided one', () => {
    noteTicketChange(openAppeals[0]!.id, APPEALS_DRAWN_AT);
    show([]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText('열린 이의가 없습니다.')).toBeVisible();
  });
});
