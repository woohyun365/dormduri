import { describe, expect, it } from 'vitest';
import { informalSentences } from '@/screens/ui/test-support/userCopyChecks';
import { mapCancelRefusal, withdrawalCancelCopy } from './withdrawalCancel';

describe('taking a withdrawal request back', () => {
  it.each([
    ['ACCOUNT_WITHDRAWAL_ALREADY_RUN', 'executed'],
    ['ACCOUNT_WITHDRAWAL_NOT_REQUESTED', 'closed'],
    ['ACCOUNT_WITHDRAWAL_REQUEST_CHANGED', 'failed'],
    [undefined, 'failed'],
  ] as const)('reads a refusal of %s as %s', (code, outcome) => {
    expect(mapCancelRefusal({ code })).toBe(outcome);
  });

  it('asks formally', () => {
    const { title, detail } = withdrawalCancelCopy.confirm;
    expect(title).toMatch(/니까\?$/);
    expect(informalSentences(detail)).toEqual([]);
  });
});
