import { describe, expect, it } from 'vitest';
import {
  copyStrings,
  INTERNAL_COPY_PATTERN,
  RAW_ID_PATTERN,
} from '@/screens/ui/test-support/userCopyChecks';
import * as emailCodeCopy from '@/screens/ui/model/emailCodeCopy';
import * as frameCopy from './frameCopy';
import * as loginCopy from './loginCopy';
import * as passwordResetCopy from './passwordResetCopy';
import * as reconsentCopy from './reconsentCopy';
import * as requestCopy from '@/screens/ui/model/requestCopy';
import * as signupCopy from './signupCopy';

// The notices of a failure are among them, which a page test shows only one at a time.
describe('the words of the auth screens', () => {
  it.each(
    Object.entries({
      emailCodeCopy,
      frameCopy,
      loginCopy,
      passwordResetCopy,
      reconsentCopy,
      requestCopy,
      signupCopy,
    }),
  )('%s names no internal word or id', (_, copy) => {
    const strings = copyStrings(copy, ['곰두리']);
    expect(strings.length).toBeGreaterThan(0);
    for (const text of strings) {
      expect(text).not.toMatch(INTERNAL_COPY_PATTERN);
      expect(text).not.toMatch(RAW_ID_PATTERN);
    }
  });
});
