import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeLogin } from '@/auth/pageMemory';
import { sayDone } from './doneNotice';
import { DONE_STAYS_MS, DoneWatch, SPOKEN_AFTER_MS } from './DoneWatch';

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const say = (words: string) => act(() => sayDone(words));
const spoken = () => screen.getByRole('status').textContent;
const notice = () => document.querySelector('.done-notice')!;
const pill = () => notice().firstElementChild!;
const isShown = () => notice().hasAttribute('data-shown');
const look = (state: DocumentVisibilityState) =>
  act(() => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  });

describe('DoneWatch', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows what is done for five seconds and tells a screen reader of it once', () => {
    render(<DoneWatch />);
    expect(isShown()).toBe(false);
    say('닉네임을 바꿨어요');
    expect(isShown()).toBe(true);
    expect(pill()).toHaveTextContent('닉네임을 바꿨어요');
    expect(spoken()).toBe('');
    pass(SPOKEN_AFTER_MS);
    expect(spoken()).toBe('닉네임을 바꿨어요');
    pass(DONE_STAYS_MS - SPOKEN_AFTER_MS - 1);
    expect(isShown()).toBe(true);
    pass(1);
    expect(isShown()).toBe(false);
    expect(spoken()).toBe('');
    // It fades out with its words.
    expect(pill()).toHaveTextContent('닉네임을 바꿨어요');
  });

  it('stays under a mouse, and goes five seconds after the mouse left', () => {
    render(<DoneWatch />);
    say('닉네임을 바꿨어요');
    fireEvent.pointerEnter(pill(), { pointerType: 'mouse' });
    pass(DONE_STAYS_MS * 3);
    expect(isShown()).toBe(true);
    fireEvent.pointerLeave(pill(), { pointerType: 'mouse' });
    pass(DONE_STAYS_MS - 1);
    expect(isShown()).toBe(true);
    pass(1);
    expect(isShown()).toBe(false);
  });

  it('goes at a press, and the next one is not held by it', () => {
    render(<DoneWatch />);
    say('첫 말');
    fireEvent.pointerEnter(pill(), { pointerType: 'mouse' });
    fireEvent.click(pill());
    expect(isShown()).toBe(false);
    say('다음 말');
    pass(DONE_STAYS_MS);
    expect(isShown()).toBe(false);
  });

  it('does not run out while the tab is out of sight', () => {
    render(<DoneWatch />);
    say('닉네임을 바꿨어요');
    look('hidden');
    pass(DONE_STAYS_MS * 3);
    expect(isShown()).toBe(true);
    look('visible');
    pass(DONE_STAYS_MS);
    expect(isShown()).toBe(false);
  });

  it('gives its place to the next one, which has its own five seconds', () => {
    render(<DoneWatch />);
    say('첫 말');
    pass(DONE_STAYS_MS - 1);
    say('다음 말');
    pass(1);
    expect(isShown()).toBe(true);
    expect(pill()).toHaveTextContent('다음 말');
    pass(DONE_STAYS_MS - 1);
    expect(isShown()).toBe(false);
  });

  it('goes with the login it was said in', () => {
    render(<DoneWatch />);
    say('조용한 룸메님 차단을 해제했어요');
    act(() => changeLogin());
    expect(isShown()).toBe(false);
    expect(spoken()).toBe('');
  });
});
