import { describe, expect, it } from 'vitest';
import { policyRowsSince } from './policy-table-rows.policy.js';

const TABLE = { caption: '보유기간', rows: ['가', '나'] };

const version = (
  effectiveDate: string,
  names: readonly string[],
  status: 'scheduled' | 'current' | 'previous' = 'previous',
) => ({
  effectiveDate,
  status,
  sections: [
    {
      type: 'table',
      caption: '보유기간',
      headers: ['항목'],
      rows: ['회원', ...names].map((name) => [name]),
    },
  ],
});

describe('policyRowsSince', () => {
  it('answers the first version of the unbroken run up to the one in effect', () => {
    expect(
      policyRowsSince(
        [
          version('2026-05-01', ['가', '나', '다'], 'current'),
          version('2026-04-01', ['나', '가']),
          version('2026-03-01', []),
          version('2026-02-01', ['가', '나']),
        ],
        TABLE,
      ),
    ).toBe('2026-04-01');
  });

  it('leaves out a version that is not in effect yet', () => {
    const scheduled = version('2026-06-01', ['가', '나'], 'scheduled');

    expect(policyRowsSince([scheduled, version('2026-05-01', [], 'current')], TABLE)).toBeNull();
    expect(
      policyRowsSince([scheduled, version('2026-05-01', ['가', '나'], 'current')], TABLE),
    ).toBe('2026-05-01');
  });

  it('needs every row in the named table of the version in effect', () => {
    expect(policyRowsSince([], TABLE)).toBeNull();
    expect(policyRowsSince([version('2026-05-01', ['가'], 'current')], TABLE)).toBeNull();
    expect(
      policyRowsSince([version('2026-05-01', ['가', '나'], 'current')], {
        ...TABLE,
        caption: '다른 표',
      }),
    ).toBeNull();
  });
});
