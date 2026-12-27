import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadCopy } from '../model/loadCopy';
import { LOADING_QUIET_MS } from '../model/loadState';
import { LoadStatus } from './LoadStatus';

const copy: LoadCopy = {
  loading: { title: '공지를 불러오고 있어요.' },
  done: '공지를 불러왔어요.',
  slow: '공지를 불러오는 데 시간이 걸리고 있어요.',
  failed: { title: '공지를 불러오지 못했어요', detail: '다시 시도해 주세요.', retry: '다시' },
} as LoadCopy;
type Props = Parameters<typeof LoadStatus>[0];
const status = (props: Partial<Props>) => (
  <LoadStatus status="loading" copy={copy} {...props}>
    <p>자리</p>
  </LoadStatus>
);
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// What a read says of itself (#1528): nothing when it was quick.
describe('LoadStatus', () => {
  it('says nothing of a quick read', () => {
    const { rerender } = render(status({}));
    pass(LOADING_QUIET_MS - 1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    rerender(status({ status: 'ready' }));
    pass(1000);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText('자리')).toBeNull();
  });

  it('tells a screen reader that a longer read runs, and then that it is done', () => {
    const { rerender } = render(status({}));
    pass(LOADING_QUIET_MS);
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러오고 있어요.');
    rerender(status({ status: 'ready' }));
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러왔어요.');
  });

  it('tells a screen reader alone that a read runs long, and then its end', () => {
    const { rerender } = render(status({}));
    pass(4_999);
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러오고 있어요.');
    pass(1);
    const line = screen.getByRole('status');
    expect(line).toHaveTextContent('공지를 불러오는 데 시간이 걸리고 있어요.');
    expect(line).toHaveClass('sr-only');
    expect(screen.getByText('자리')).toBeInTheDocument();
    rerender(status({ status: 'ready' }));
    expect(line).toHaveTextContent('공지를 불러왔어요.');
  });

  it('says a failure at once, without the line of a read that is done', () => {
    const { rerender } = render(status({}));
    pass(LOADING_QUIET_MS);
    rerender(status({ status: 'unavailable' }));
    expect(screen.getByRole('alert')).toHaveTextContent('공지를 불러오지 못했어요');
    expect(screen.queryByText(/불러(오고 있어요|왔어요)/)).toBeNull();
  });

  it('keeps a failure while it is read again, takes no second press, and says the next failure anew', () => {
    const onRetry = vi.fn();
    const { rerender } = render(status({ status: 'unavailable', onRetry }));
    const told = screen.getByRole('alert');
    rerender(status({ status: 'retrying', onRetry }));
    expect(screen.getByRole('alert')).toBe(told);
    fireEvent.click(screen.getByRole('button', { name: '다시' }));
    expect(onRetry).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    pass(LOADING_QUIET_MS);
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러오고 있어요.');
    expect(screen.queryByText('자리')).toBeNull();
    rerender(status({ status: 'unavailable', onRetry }));
    expect(screen.queryByText('공지를 불러오고 있어요.')).toBeNull();
    // A new element, or a screen reader says nothing of the same words.
    expect(told).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('공지를 불러오지 못했어요');
  });

  it('tells that a read again under a failure is done', () => {
    const { rerender } = render(status({ status: 'retrying' }));
    pass(LOADING_QUIET_MS);
    rerender(status({ status: 'ready' }));
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러왔어요.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('tells the end of a read that found nothing', () => {
    const { rerender } = render(status({ missing: '없는 공지예요' }));
    pass(LOADING_QUIET_MS);
    rerender(status({ status: 'missing', missing: '없는 공지예요' }));
    expect(screen.getByRole('status')).toHaveTextContent('없는 공지예요');
    expect(screen.queryByText('자리')).toBeNull();
  });

  it('tells of another value read under the one shown', () => {
    const { rerender } = render(status({ status: 'ready', changing: true }));
    expect(screen.queryByText('자리')).toBeNull();
    pass(LOADING_QUIET_MS);
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러오고 있어요.');
    pass(5_000 - LOADING_QUIET_MS);
    expect(screen.getByRole('status')).toHaveTextContent(copy.slow);
    rerender(status({ status: 'ready' }));
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러왔어요.');
  });
});
