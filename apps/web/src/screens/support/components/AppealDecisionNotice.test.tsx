import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { appealDecisionCopy as copy } from '../model/supportCopy';
import { AppealDecisionNotice } from './AppealDecisionNotice';

describe('AppealDecisionNotice', () => {
  // An operator can replace the measure on their own before the appeal ends, and then the new one takes an appeal
  // (incident-enforcement.md IE-R9). The outcome is the same, so only the new measure's page can say it takes none.
  it.each([false, true])(
    'says nothing of an appeal against the new measure (in its thread %s)',
    (inThread) => {
      render(<AppealDecisionNotice outcome="CHANGED" inThread={inThread} />);

      expect(screen.getByText(copy.title.CHANGED)).toBeVisible();
      expect(screen.queryByText(/신청할 수/)).toBeNull();
    },
  );

  it('says that a measure that stands takes no other appeal', () => {
    render(<AppealDecisionNotice outcome="UPHELD" inThread />);

    expect(screen.getByText(copy.title.UPHELD)).toBeVisible();
    expect(screen.getByText('이 조치에는 이의를 더 신청할 수 없습니다.')).toBeVisible();
  });
});
