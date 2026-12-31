import { Logger } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountDeletionReasonRegistry } from '#user/account-lifecycle/ports/account-deletion-reason.port.js';
import { WithdrawalReasonRegistration } from './withdrawal-reason.registration.js';

const NOTE = '직접 쓴 글 표본';
const LEVELS = ['log', 'warn', 'error', 'debug', 'verbose'] as const;

describe('WithdrawalReasonRegistration', () => {
  // Request logs and traces find their request the way this storage does.
  const request = new AsyncLocalStorage<string>();
  const count = vi.fn();
  const keep = vi.fn();
  const recordNoteFailure = vi.fn();
  const reasons = new AccountDeletionReasonRegistry();
  new WithdrawalReasonRegistration(
    reasons,
    { execute: count } as never,
    { execute: keep } as never,
    { recordNoteFailure } as never,
    { isOpen: vi.fn() } as never,
  );
  const withdraw = () =>
    request.run('withdrawal', () => reasons.collect({ reason: 'OTHER', note: NOTE }));

  beforeEach(() => {
    vi.clearAllMocks();
    count.mockResolvedValue('period');
    keep.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('counts the reason in the request and keeps the note outside of it, also after a wait', async () => {
    const seen: Record<string, string | undefined> = {};
    count.mockImplementation(() => {
      seen.count = request.getStore();
      return Promise.resolve('period');
    });
    keep.mockImplementation(async () => {
      seen.keep = request.getStore();
      await new Promise((resolve) => setImmediate(resolve));
      seen.keepAfterWait = request.getStore();
    });

    await withdraw();
    await vi.waitFor(() => expect(seen).toHaveProperty('keepAfterWait'));

    expect(seen).toEqual({ count: 'withdrawal', keep: undefined, keepAfterWait: undefined });
    expect(keep.mock.calls).toEqual([[{ periodId: 'period', note: NOTE }]]);
  });

  it('writes no log line for a kept note', async () => {
    const lines = LEVELS.map((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );

    await withdraw();
    await keep.mock.results[0]?.value;
    await new Promise((resolve) => setImmediate(resolve));

    expect(keep).toHaveBeenCalledOnce();
    expect(lines.flatMap(({ mock }) => mock.calls)).toEqual([]);
    expect(recordNoteFailure).not.toHaveBeenCalled();
  });

  it('reports a note that was not kept outside of the request, with only the name of the error', async () => {
    const lines: [string | undefined, unknown[]][] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((...line: unknown[]) => {
      lines.push([request.getStore(), line]);
    });
    keep.mockRejectedValue(new TypeError(`cannot keep ${NOTE}`));

    await withdraw();
    await vi.waitFor(() => expect(lines).toHaveLength(1));

    expect(lines).toEqual([[undefined, ['withdrawal note was not kept: TypeError']]]);
    expect(recordNoteFailure).toHaveBeenCalledOnce();
  });
});
