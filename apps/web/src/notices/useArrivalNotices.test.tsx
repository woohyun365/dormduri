import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { noticeWindowCopy as copy } from '@/screens/notices/model/noticeCopy';
import { setAsideToday } from './shown/deviceMemory';
import { forgetPageMemory } from './shown/shownNotices';
import { bundle, closedRecord, notice, stubNotices } from './test-support/noticeBff';
import { useArrivalNotices } from './useArrivalNotices';

const critical = (id: string) => notice(id, { severity: 'CRITICAL' });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function Arrival() {
  const { topNotice, overlay } = useArrivalNotices(true);
  return (
    <>
      {topNotice('w-full')}
      {overlay}
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  forgetPageMemory();
});
afterEach(() => vi.unstubAllGlobals());

// The window ends with '다시 보지 않기' on its last notice (notification-inbox.md NI-R8).
it('keeps the last notice away for good and the ones passed before it for the day', async () => {
  const two = bundle([critical('a'), critical('b')]);
  const bff = stubNotices({ banner: [two], closed: [closedRecord(), closedRecord('b')] });
  const visit = render(<Arrival />);
  expect(await screen.findByRole('dialog', { name: /공지 a$/u })).toBeInTheDocument();
  press(copy.next);
  press(copy.hide);

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(bff.closes()).toEqual([{ noticeId: 'b' }]);
  expect([...setAsideToday(new Date())]).toEqual(['a']);
  visit.unmount();

  // The next visit of the day: the passed notice stands in the band and opens no window.
  render(<Arrival />);
  expect(await screen.findByRole('region', { name: '공지' })).toHaveTextContent('공지 a');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(bff.texts()).toEqual(['a', 'b']);
});
