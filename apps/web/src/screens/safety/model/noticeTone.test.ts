import { describe, expect, it } from 'vitest';
import { informalSentences } from '@/screens/ui/test-support/userCopyChecks';
import { restrictedCopy, withdrawalCopy } from './restrictedCopy';
import { measureDetailCopy, recordsCopy, reportDetailCopy } from './safetyCopy';

const { suspended, banned, appeal } = restrictedCopy;

describe('the notices of a measure, a report result and leaving under a restriction', () => {
  it.each(
    Object.entries({
      suspended,
      banned,
      appeal: [appeal.reviewing, appeal.asked, appeal.reviewed],
      withdrawal: [
        withdrawalCopy.facts,
        withdrawalCopy.suspended,
        withdrawalCopy.banned,
        withdrawalCopy.agree,
        withdrawalCopy.inquiry.body,
      ],
      records: recordsCopy.description,
      report: reportDetailCopy.results,
      measure: measureDetailCopy.closures,
    }),
  )('%s is formal', (_, notices) => {
    expect(informalSentences(notices)).toEqual([]);
  });
});
