import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SignupSourceEraseRegistry,
  SignupSourceRecordRegistry,
} from '#user/account-lifecycle/ports/signup-source.port.js';
import { SignupSourceRegistration } from './signup-source.registration.js';

const LINK_ID = '6f1c0c0e-6c1f-4f0e-9a53-0d1f5a3f7b11';
const source = { channel: 'SEARCH', entryPage: 'NOTICE', linkId: null } as const;

describe('SignupSourceRegistration', () => {
  const createMany = vi.fn();
  const findUnique = vi.fn();
  const countingSince = vi.fn();
  const recordSignupSource = vi.fn();
  const recorder = new SignupSourceRecordRegistry();
  const eraser = new SignupSourceEraseRegistry();
  new SignupSourceRegistration(
    recorder,
    eraser,
    { signupAttribution: { createMany }, promotionLink: { findUnique } } as never,
    { countingSince } as never,
    { recordSignupSource } as never,
  );
  const outcome = (name: string) =>
    vi.waitFor(() => expect(recordSignupSource.mock.calls).toEqual([[name]]));

  beforeEach(() => {
    vi.clearAllMocks();
    countingSince.mockResolvedValue('2027-01-01');
    createMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the source, with the channel of a registered link', async () => {
    findUnique.mockResolvedValue({ id: LINK_ID, channel: 'PRINT' });

    recorder.record({ userId: 'user', source: { ...source, linkId: LINK_ID } });
    await outcome('counted');

    expect(createMany).toHaveBeenCalledWith({
      data: [{ userId: 'user', channel: 'PRINT', entryPage: 'NOTICE', promotionLinkId: LINK_ID }],
    });
  });

  it('keeps nothing while the policy does not let the service count', async () => {
    countingSince.mockResolvedValue(null);

    recorder.record({ userId: 'user', source });
    await outcome('not_counting');

    expect(createMany).not.toHaveBeenCalled();
  });

  it('returns at once even when nothing answers', () => {
    countingSince.mockReturnValue(new Promise(() => undefined));

    expect(recorder.record({ userId: 'user', source })).toBeUndefined();
  });

  it('logs only the name of an error and does not throw it', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    createMany.mockRejectedValue(new TypeError('failed for user'));

    recorder.record({ userId: 'user', source });
    await outcome('failed');

    expect(error.mock.calls).toEqual([['signup source was not kept: TypeError']]);
  });

  it('deletes the source of the member in the transaction it is given', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });

    await eraser.eraseTx({ signupAttribution: { deleteMany } } as never, 'user');

    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'user' } });
  });
});
