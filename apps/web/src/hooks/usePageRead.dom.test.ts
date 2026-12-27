import { act, renderHook } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropMemory, recall, tellSession, type Keep } from '@/auth/pageMemory';
import { signedIn } from '@/test/member-bff';
import { usePageRead } from './usePageRead';

type Answer = { ok: true; data: string };
const answered = (data: string) => () => Promise.resolve<Answer>({ ok: true, data });
const never = () => new Promise<Answer>(() => undefined);
const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// Another read in the same place (#1528): the value before stays until the new one is answered, however long it runs.
describe('usePageRead with another read', () => {
  it('keeps the value until the new read is answered', async () => {
    const first = answered('a');
    const { result, rerender } = renderHook(({ read }) => usePageRead(read, { keep: 'never' }), {
      initialProps: { read: first as () => Promise<Answer> },
    });
    await pass(0);
    expect(result.current).toMatchObject({ state: { status: 'ready', value: 'a' }, stale: false });

    rerender({ read: never });
    expect(result.current).toMatchObject({
      state: { status: 'ready', value: 'a' },
      stale: true,
    });
    await pass(60_000);
    expect(result.current).toMatchObject({ state: { status: 'ready', value: 'a' }, stale: true });

    // A third read takes the place of the second, and its answer the value's.
    const third = () =>
      new Promise<Answer>((resolve) => setTimeout(() => resolve({ ok: true, data: 'c' }), 1_000));
    rerender({ read: third });
    expect(result.current.stale).toBe(true);
    await pass(1_000);
    expect(result.current).toMatchObject({ state: { status: 'ready', value: 'c' }, stale: false });
  });

  it('gives a failure its place, and a read before any value its own phases', async () => {
    const { result, rerender } = renderHook(({ read }) => usePageRead(read, { keep: 'never' }), {
      initialProps: { read: never as () => Promise<Answer> },
    });
    await pass(0);
    expect(result.current).toMatchObject({ state: { status: 'loading' }, stale: false });
    rerender({ read: answered('b') });
    await pass(0);
    expect(result.current.state).toEqual({ status: 'ready', value: 'b' });
    rerender({ read: () => Promise.reject(new Error('offline')) });
    await pass(0);
    expect(result.current).toMatchObject({ state: { status: 'unavailable' }, stale: false });
  });
});

// A page opened again (fe.state.last-value-first): what the tab kept shows until the page's own read is answered.
describe('usePageRead with what the tab kept', () => {
  const keep = { name: 'letter' };
  type Read = () => Promise<Answer | { ok: false; status: number; code?: string }>;
  const after = (ms: number, data: string): Read =>
    vi.fn(() => new Promise<Answer>((give) => setTimeout(() => give({ ok: true, data }), ms)));
  const open = (read: Read, kept: Keep<string> = keep) =>
    renderHook((props) => usePageRead(props.read, { keep: props.kept }), {
      initialProps: { read, kept },
    });
  const ready = (value: string) => ({ state: { status: 'ready', value } });

  beforeEach(async () => {
    tellSession(signedIn() as Parameters<typeof tellSession>[0]);
    const { unmount } = open(answered('a'));
    await pass(0);
    unmount();
  });

  it('shows it at once and puts the new value in its place', async () => {
    const { result } = open(after(100, 'b'));
    expect(result.current).toMatchObject({ ...ready('a'), unchecked: true, stale: false });
    await pass(100);
    expect(result.current).toMatchObject({ ...ready('b'), unchecked: false });
    expect(recall(keep)).toEqual({ value: 'b' });
  });

  it('keeps a change made meanwhile: an answer asked for before it is asked for again', async () => {
    const answers = ['a', 'a, changed'];
    const read = vi.fn(
      () =>
        new Promise<Answer>((give) => {
          const data = answers.shift() ?? 'none left';
          setTimeout(() => give({ ok: true, data }), 100);
        }),
    );
    const { result } = open(read);
    act(() => result.current.change((value) => `${value}, changed`));
    expect(result.current).toMatchObject(ready('a, changed'));
    await pass(100);
    expect(result.current).toMatchObject({ ...ready('a, changed'), unchecked: true });
    await pass(100);
    expect(result.current).toMatchObject({ ...ready('a, changed'), unchecked: false });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('changes what the next page starts with, also after the page was left', async () => {
    const { result, unmount } = open(never);
    const { change } = result.current;
    unmount();
    change((value) => `${value}, changed`);
    expect(open(never).result.current).toMatchObject(ready('a, changed'));
  });

  it("gives the page's own value to whoever needs it", async () => {
    const { result } = open(after(100, 'b'));
    const given = vi.fn();
    void result.current.latest().then(given);
    await pass(50);
    expect(given).not.toHaveBeenCalled();
    await pass(50);
    expect(given).toHaveBeenCalledWith('b');
  });

  // The member can press between the drawing of the failure and the effects that run after it.
  it('waits for the read again also when it is asked for as soon as the failure is drawn', async () => {
    const answers = [Promise.reject(new Error('offline')), answered('b')()];
    const read = () => answers.shift() ?? never();
    const given = vi.fn();
    const { result } = renderHook(() => {
      const page = usePageRead(read, { keep });
      const asked = useRef(false);
      useLayoutEffect(() => {
        if (asked.current || page.state.status !== 'ready' || !page.state.failed) return;
        asked.current = true;
        void page.latest().then(given);
      });
      return page;
    });
    await pass(0);
    await pass(0);
    expect(given.mock.calls).toEqual([['b']]);
    expect(result.current).toMatchObject(ready('b'));
  });

  it('stays under a failure until a read succeeds, and through a quiet read that fails', async () => {
    const failing: Read = () => Promise.resolve({ ok: false, status: 503 });
    let next = failing;
    const read = () => next();
    const { result } = open(read);
    await pass(0);
    expect(result.current.state).toEqual({ status: 'ready', value: 'a', failed: true });
    next = after(100, 'b');
    act(() => result.current.retry());
    expect(result.current.state).toEqual({
      status: 'ready',
      value: 'a',
      failed: true,
      retrying: true,
    });
    await pass(100);
    expect(result.current.state).toEqual({ status: 'ready', value: 'b' });
    next = failing;
    act(() => result.current.readAgain());
    await pass(0);
    expect(result.current.state).toEqual({ status: 'ready', value: 'b' });
  });

  it.each([
    ['one that must not outlive a failure', { ...keep, dropOnFailure: true as const }, 503],
    ['a record that is gone', keep, 404],
  ])('leaves the page and the tab: %s', async (_what, kept, status) => {
    const { result } = open(() => Promise.resolve({ ok: false, status }), kept);
    expect(result.current).toMatchObject(ready('a'));
    await pass(0);
    expect(result.current.state).toMatchObject({ status: 'unavailable', refusal: { status } });
    expect(recall(keep)).toBeUndefined();
  });

  it('leaves the page when the login changes, and what was asked before is not kept', async () => {
    const { result } = open(after(100, 'b'));
    act(() => dropMemory());
    expect(result.current.state).toEqual({ status: 'loading' });
    await pass(100);
    expect(recall(keep)).toBeUndefined();
  });

  it('says that it could not be read when the login changes under a failure, and reads on a retry', async () => {
    const failing: Read = () => Promise.resolve({ ok: false, status: 503 });
    let next = failing;
    const read = () => next();
    const { result } = open(read);
    await pass(0);
    act(() => dropMemory());
    expect(result.current.state).toEqual({ status: 'unavailable' });
    next = after(100, 'b');
    act(() => result.current.retry());
    expect(result.current.state).toEqual({ status: 'loading' });
    await pass(100);
    expect(result.current.state).toEqual({ status: 'ready', value: 'b' });
  });

  it('waits for another read that is on its way when the login changes, and keeps no failure of the one before', async () => {
    const { result, rerender } = open(() => Promise.resolve({ ok: false, status: 503 }));
    await pass(0);
    expect(result.current.state).toMatchObject({ failed: true });
    rerender({ read: after(100, 'b'), kept: { name: 'other letter' } });
    act(() => dropMemory());
    expect(result.current.state).toEqual({ status: 'loading' });
    await pass(100);
    expect(result.current.state).toEqual({ status: 'ready', value: 'b' });
  });

  it('shows what was kept of another read in the same place, not the one before', async () => {
    const other = { name: 'other letter' };
    const first = open(answered('z'), other);
    await pass(0);
    first.unmount();
    const { result, rerender } = open(answered('a'));
    await pass(0);
    rerender({ read: never, kept: other });
    expect(result.current).toMatchObject({ ...ready('z'), stale: false, unchecked: true });
  });
});
