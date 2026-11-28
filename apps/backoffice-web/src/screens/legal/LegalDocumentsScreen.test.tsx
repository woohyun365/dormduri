import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { LegalBackofficeVersion } from '@repo/shared/backoffice';
import { LEGAL_VERSION_STATE_LABELS } from '@/ui/labels';
import { LegalDocumentsScreen } from './LegalDocumentsScreen';
import type { LegalDocumentsOverview } from './legal-types';

// The legal first screen (design guide ④ list): every document kind as a section, its published versions newest
// first with their state, and a link from each version to its detail. The API lists only kinds that have a version.

const OWNER = '1a7c3e90-0000-4000-8000-000000000001';
const SCHEDULED_ID = '8d4a3f51-0000-4000-8000-0000000000f1';
const CURRENT_ID = 'privacy-policy-2026-06-22';

const version = (overrides: Partial<LegalBackofficeVersion>): LegalBackofficeVersion => ({
  id: CURRENT_ID,
  kind: 'PRIVACY_POLICY',
  version: CURRENT_ID,
  title: '개인정보 처리방침',
  changeSummary: '첫 게시',
  noticeClass: 'INITIAL',
  consentRequired: false,
  effectiveDate: '2026-11-20',
  appliesUntil: null,
  contentDigest: 'a'.repeat(64),
  publishedAt: '2026-11-26T10:00:00+09:00',
  withdrawnAt: null,
  requestedByAccountId: OWNER,
  approvedByAccountId: OWNER,
  selfApproved: true,
  ...overrides,
});

const overview: LegalDocumentsOverview = {
  documents: [
    {
      kind: 'PRIVACY_POLICY',
      versions: [
        {
          ...version({
            id: SCHEDULED_ID,
            version: SCHEDULED_ID,
            noticeClass: 'GENERAL',
            effectiveDate: '2026-12-10',
            selfApproved: false,
          }),
          state: 'scheduled',
        },
        { ...version({}), state: 'current' },
      ],
    },
  ],
};

describe('LegalDocumentsScreen', () => {
  it('lists each published version with its state and links it to its detail', () => {
    render(<LegalDocumentsScreen overview={overview} />);

    const table = screen.getByRole('region', { name: '개인정보 처리방침 판 목록' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual([
      '2026-12-10',
      '2026-11-20',
    ]);
    expect(within(rows[0]!).getByText(LEGAL_VERSION_STATE_LABELS.scheduled)).toBeInTheDocument();
    expect(within(rows[1]!).getByText(LEGAL_VERSION_STATE_LABELS.current)).toBeInTheDocument();
    expect(within(rows[0]!).queryByText('자기 승인')).not.toBeInTheDocument();
    expect(within(rows[1]!).getByText('자기 승인')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: '2026-12-10' })).toHaveAttribute(
      'href',
      `/legal/versions/${SCHEDULED_ID}`,
    );
    expect(within(table).getByRole('link', { name: '2026-11-20' })).toHaveAttribute(
      'href',
      `/legal/versions/${CURRENT_ID}`,
    );
  });

  it('shows every document kind and says a kind without a version has none', () => {
    render(<LegalDocumentsScreen overview={overview} />);

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['이용약관', '개인정보 처리방침', '개인정보 수집·이용 동의', '만 14세 이상 확인']);
    const terms = screen.getByRole('region', { name: '이용약관' });
    expect(within(terms).getByText('게시된 판이 없습니다.')).toBeInTheDocument();
    expect(within(terms).queryByRole('table')).not.toBeInTheDocument();
  });
});
