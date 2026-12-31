import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectionCopy } from '@/screens/ui/model/connectionCopy';
import { ConnectionWatch, NOTICE_AFTER_MS, RETRY_AFTER_MS, STAYS_MS } from './ConnectionWatch';
import { untilConnected } from './untilConnected';

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
let up = false;
let page = new AbortController();
const attempt = vi.fn(() => (up ? Promise.resolve('answer') : Promise.reject(new Error('cut'))));
const cutOff = () => void untilConnected(attempt, { signal: page.signal }).catch(() => undefined);
const said = () => screen.getByRole('status').textContent;
const button = () => screen.queryByRole('button', { name: connectionCopy.retry });
const notice = () => document.querySelector('.notice');
const room = () => document.querySelector('.notice-room');
const touch = (matches: boolean) =>
  vi.mocked(window.matchMedia).mockImplementation((query) => ({ matches, media: query }) as never);

describe('ConnectionWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    up = false;
    page = new AbortController();
    attempt.mockClear();
    touch(false);
  });
  afterEach(() => {
    page.abort();
    vi.useRealTimers();
    vi.mocked(Math.random).mockRestore();
  });

  it('says nothing of a short break', async () => {
    render(<ConnectionWatch />);
    cutOff();
    await pass(NOTICE_AFTER_MS - 1);
    up = true;
    await pass(60_000);
    expect(said()).toBe('');
    expect(notice()).not.toHaveAttribute('data-shown');
  });

  it('says that it is asked again, then offers the way to ask, and goes once connected', async () => {
    render(<ConnectionWatch />);
    cutOff();
    await pass(0);
    await pass(NOTICE_AFTER_MS);
    expect(said()).toBe(connectionCopy.retrying);
    expect(notice()).toHaveAttribute('data-shown');
    expect(button()).toBeNull();

    await pass(RETRY_AFTER_MS - NOTICE_AFTER_MS);
    expect(said()).toBe(connectionCopy.offered);
    const asked = attempt.mock.calls.length;
    const retry = button()!;
    retry.focus();
    fireEvent.click(retry);
    await pass(0);
    expect(attempt).toHaveBeenCalledTimes(asked + 1);
    expect(said()).toBe(connectionCopy.asking);
    expect(button()).toBe(retry);
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await pass(STAYS_MS);
    expect(said()).toBe(connectionCopy.offered);

    up = true;
    fireEvent.click(retry);
    await pass(0);
    expect(notice()).toHaveAttribute('data-shown');
    await pass(STAYS_MS);
    expect(said()).toBe('');
    expect(notice()).not.toHaveAttribute('data-shown');
  });

  it('gives a page that can scroll room under the notice, until the member is out of it', async () => {
    touch(true);
    render(<ConnectionWatch />);
    cutOff();
    await pass(0);
    expect(room()).toBeNull();
    await pass(NOTICE_AFTER_MS);
    const end = room()!;
    const top = vi.spyOn(end, 'getBoundingClientRect');
    top.mockReturnValue({ top: window.innerHeight - 1 } as DOMRect);
    up = true;
    await pass(60_000);
    expect(notice()).not.toHaveAttribute('data-shown');
    expect(room()).toBe(end);

    top.mockReturnValue({ top: window.innerHeight } as DOMRect);
    act(() => void window.dispatchEvent(new Event('scroll')));
    expect(room()).toBeNull();
  });

  it.each([
    { free: 100, touches: true, lifted: true, tight: false, roomy: false },
    { free: 10, touches: true, lifted: false, tight: false, roomy: true },
    { free: 10, touches: false, lifted: true, tight: true, roomy: false },
  ])(
    'stands over the foot of the screen where that leaves nothing covered: $free px free, touch $touches',
    async ({ free, touches, lifted, tight, roomy }) => {
      touch(touches);
      const box = (at: Partial<DOMRect>) => (element: HTMLElement | null) => {
        if (element) element.getBoundingClientRect = () => at as DOMRect;
      };
      const bottom = window.innerHeight;
      render(
        <>
          <main>
            <p ref={box({ bottom: bottom - 80 - free })}>form</p>
          </main>
          <footer data-notice-floor="" ref={box({ bottom })}>
            <p ref={box({ top: bottom - 80 })}>legal</p>
          </footer>
          <ConnectionWatch />
        </>,
      );
      Object.defineProperty(notice()!, 'offsetHeight', { value: 68 });
      cutOff();
      await pass(0);
      await pass(NOTICE_AFTER_MS);
      expect(notice()!.hasAttribute('data-lifted')).toBe(lifted);
      expect(notice()!.hasAttribute('data-tight')).toBe(tight);
      expect(room() !== null).toBe(roomy);
    },
  );

  it.each([
    { free: 100, over: '150px', roomy: false },
    { free: 10, over: '', roomy: true },
  ])(
    'stands over the button that is right on the foot where that leaves nothing covered: $free px free',
    async ({ free, over, roomy }) => {
      touch(true);
      const box = (at: Partial<DOMRect>) => (element: HTMLElement | null) => {
        if (element) element.getBoundingClientRect = () => at as DOMRect;
      };
      const bottom = window.innerHeight;
      render(
        <>
          <main>
            <form ref={box({ bottom: bottom - 90 })}>
              <p ref={box({ bottom: bottom - 150 - free })}>answer</p>
              <p className="sr-only" ref={box({ bottom: 1 })} />
              <div data-notice-over="" ref={box({ top: bottom - 150 })}>
                next
              </div>
            </form>
          </main>
          <footer data-notice-floor="" ref={box({ bottom })}>
            <p ref={box({ top: bottom - 80 })}>legal</p>
          </footer>
          <ConnectionWatch />
        </>,
      );
      Object.defineProperty(notice()!, 'offsetHeight', { value: 68 });
      cutOff();
      await pass(0);
      await pass(NOTICE_AFTER_MS);
      expect((notice() as HTMLElement).style.getPropertyValue('--notice-over')).toBe(over);
      expect(notice()!.hasAttribute('data-lifted')).toBe(!roomy);
      expect(room() !== null).toBe(roomy);
    },
  );
});
