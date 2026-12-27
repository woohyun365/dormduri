import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { activityCopy } from '../model/activityCopy';
import { LOADING_QUIET_MS } from '../model/loadState';
import { serviceRoute } from '../nav/serviceRoute';
import { ListPane } from './ListPane';

const failure = '목록을 불러오지 못했어요.';
const pane = (list: Parameters<typeof ListPane<string>>[0]['list']) => (
  <ListPane title="내 문의" href={serviceRoute('/support/inquiries')} list={list}>
    {(row) => <p>{row}</p>}
  </ListPane>
);

describe('ListPane', () => {
  it('says in one line that its list could not be read, over the last one when there is one', () => {
    const { rerender } = render(pane({ status: 'unavailable' }));
    expect(screen.getByText(failure)).toBeVisible();
    rerender(pane({ status: 'ready', value: '문의 t1', failed: true }));
    expect(screen.getByText(failure)).toBeVisible();
    expect(screen.getByText('문의 t1')).toBeVisible();
    rerender(pane({ status: 'ready', value: '문의 t1' }));
    expect(screen.queryByText(failure)).toBeNull();
  });

  it('keeps that line over the last list while it is read again, and says when that takes a while', () => {
    vi.useFakeTimers();
    try {
      render(pane({ status: 'ready', value: '문의 t1', failed: true, retrying: true }));
      expect(screen.getByText(failure)).toBeVisible();
      act(() => vi.advanceTimersByTime(LOADING_QUIET_MS));
      expect(screen.getByRole('status')).toHaveTextContent(activityCopy.pane.load.loading.title);
    } finally {
      vi.useRealTimers();
    }
  });
});
