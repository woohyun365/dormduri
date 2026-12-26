import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadCopy } from '../model/loadCopy';
import { LoadStatus } from './LoadStatus';

const copy: LoadCopy = {
  loading: { title: '공지를 불러오고 있어요.' },
  done: '공지를 불러왔어요.',
  slow: { title: '시간이 걸리고 있어요', detail: '조금만 기다려 주세요.' },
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

// What a read says of itself (#1528): nothing when it ends within 0.3 seconds.
describe('LoadStatus', () => {
  it('says nothing of a quick read', () => {
    const { rerender } = render(status({}));
    pass(299);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    rerender(status({ status: 'ready' }));
    pass(1000);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText('자리')).toBeNull();
  });

  it('tells a screen reader that a longer read runs, and then that it is done', () => {
    const { rerender } = render(status({}));
    pass(300);
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러오고 있어요.');
    rerender(status({ status: 'ready' }));
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러왔어요.');
  });

  it('keeps the skeleton under the box that says the connection is slow', () => {
    render(status({ status: 'slow' }));
    expect(screen.getByText('자리')).toBeInTheDocument();
    expect(screen.getByText('시간이 걸리고 있어요')).toBeInTheDocument();
  });

  it('says a failure at once, without the line of a read that is done', () => {
    const { rerender } = render(status({}));
    pass(300);
    rerender(status({ status: 'unavailable' }));
    expect(screen.getByRole('alert')).toHaveTextContent('공지를 불러오지 못했어요');
    expect(screen.queryByText(/불러(오고 있어요|왔어요)/)).toBeNull();
  });

  it('tells the end of a read that found nothing', () => {
    const { rerender } = render(status({ missing: '없는 공지예요' }));
    pass(300);
    rerender(status({ status: 'missing', missing: '없는 공지예요' }));
    expect(screen.getByRole('status')).toHaveTextContent('없는 공지예요');
    expect(screen.queryByText('자리')).toBeNull();
  });

  it('says that the connection is slow over the value kept while another is read', () => {
    render(status({ status: 'ready', changing: 'slow' }));
    expect(screen.getByText('시간이 걸리고 있어요')).toBeInTheDocument();
    expect(screen.queryByText('자리')).toBeNull();
  });

  it('tells of another value read under the one shown', () => {
    const { rerender } = render(status({ status: 'ready', changing: 'loading' }));
    expect(screen.queryByText('자리')).toBeNull();
    pass(300);
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러오고 있어요.');
    rerender(status({ status: 'ready' }));
    expect(screen.getByRole('status')).toHaveTextContent('공지를 불러왔어요.');
  });
});
