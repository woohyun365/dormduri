import { describe, expect, it } from 'vitest';
import {
  copyStrings,
  INTERNAL_COPY_PATTERN,
  RAW_ID_PATTERN,
} from '@/screens/ui/test-support/userCopyChecks';
import * as accountCopy from './accountCopy';
import * as arrivalCopy from './arrivalCopy';
import * as deleteCopy from './deleteCopy';
import * as devicesCopy from './devicesCopy';
import * as passwordChangeCopy from './passwordChangeCopy';

// The notices of a failure are among them, which a page test shows only one at a time.
describe('the words of the account screens', () => {
  it.each(
    Object.entries({ accountCopy, arrivalCopy, deleteCopy, devicesCopy, passwordChangeCopy }),
  )('%s names no internal word or id', (_, copy) => {
    const strings = copyStrings(copy, ['Safari · iOS']);
    expect(strings.length).toBeGreaterThan(0);
    for (const text of strings) {
      expect(text).not.toMatch(INTERNAL_COPY_PATTERN);
      expect(text).not.toMatch(RAW_ID_PATTERN);
    }
  });

  it('names each account page by its title in the menu', () => {
    expect([accountCopy.accountMenuCopy.password, accountCopy.accountMenuCopy.devices]).toEqual([
      passwordChangeCopy.passwordChangeCopy.title,
      devicesCopy.devicesCopy.title,
    ]);
    expect(accountCopy.accountMenuCopy.delete).toBe(deleteCopy.deleteCopy.title);
  });
});
