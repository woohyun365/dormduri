import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountEntrySignalCommand, fallbackChannelOf } from './count-entry-signal.command.js';

const LINK_ID = '6f1c0c0e-6c1f-4f0e-9a53-0d1f5a3f7b11';
const visit = {
  action: 'visited',
  entryPage: 'LANDING',
  channel: 'SEARCH',
  linkId: null,
} as const;
const arrival = {
  action: 'visited',
  entryPage: 'LANDING',
  tags: { source: 'someone', medium: 'made', campaign: 'this-up' },
} as const;

describe('CountEntrySignalCommand', () => {
  const $queryRawTyped = vi.fn();
  const countingSince = vi.fn();
  const recordEntrySignal = vi.fn();
  const command = new CountEntrySignalCommand(
    { $queryRawTyped } as never,
    { countingSince } as never,
    { recordEntrySignal } as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    countingSince.mockResolvedValue('2027-01-01');
    $queryRawTyped.mockResolvedValue([{ day: '2027-01-04', channel: 'PRINT', linkId: LINK_ID }]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('counts a signal in one statement and answers the source it was counted under', async () => {
    await expect(command.execute(visit)).resolves.toEqual({
      counted: true,
      day: '2027-01-04',
      source: { channel: 'PRINT', entryPage: 'LANDING', linkId: LINK_ID },
    });
    expect($queryRawTyped).toHaveBeenCalledTimes(1);
    expect(recordEntrySignal.mock.calls).toEqual([['counted']]);
  });

  it('writes nothing while the policy does not let it count', async () => {
    countingSince.mockResolvedValue(null);

    await expect(command.execute(visit)).resolves.toEqual({
      counted: false,
      reason: 'NOT_COUNTING',
    });
    expect($queryRawTyped).not.toHaveBeenCalled();
    expect(recordEntrySignal.mock.calls).toEqual([['not_counting']]);
  });

  it('answers a failure as not counted and logs only the name of the error', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    $queryRawTyped.mockRejectedValue(new TypeError('failed for this-up of someone'));

    await expect(command.execute(arrival)).resolves.toEqual({ counted: false, reason: 'FAILED' });
    expect(recordEntrySignal.mock.calls).toEqual([['failed']]);
    expect(error.mock.calls).toEqual([['entry signal was not counted: TypeError']]);
  });

  it('counts tags nobody registered as OTHER and keeps a decided channel', () => {
    expect(fallbackChannelOf(arrival)).toBe('OTHER');
    expect(fallbackChannelOf(visit)).toBe('SEARCH');
  });
});
