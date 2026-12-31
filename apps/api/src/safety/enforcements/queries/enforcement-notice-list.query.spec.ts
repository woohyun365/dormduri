import { describe, expect, it, vi } from 'vitest';

vi.mock('@repo/database/sql', () => ({
  getCurrentTimestamp: vi.fn(() => ({})),
}));

import { EnforcementNoticePresenter } from '../presenters/enforcement-notice.presenter.js';
import type {
  EnforcementNoticeRecord,
  EnforcementNoticeRepository,
} from '../repositories/enforcement-notice.repository.js';
import type { RecordSeasonQuery } from '../../queries/record-season.query.js';
import { EnforcementNoticeListQuery } from './enforcement-notice-list.query.js';
import type { PrismaService } from '#platform/database/prisma.service.js';

const now = new Date('2026-07-03T00:00:00.000Z');
const season = { id: 'season-1', label: '2026년 2학기' };

function record(id: string): EnforcementNoticeRecord {
  return {
    type: 'sanction',
    id,
    kind: 'CONTENT_RESTRICTION',
    reason: 'OTHER',
    seasonId: 'season-1',
    startsAt: new Date('2026-07-01T00:00:00.000Z'),
    endsAt: new Date('2026-08-01T00:00:00.000Z'),
    revokedAt: null,
    replacedBySanctionId: null,
    createdAt: new Date('2026-07-01T00:00:00.000Z'),
    // The repository selects no operator field; one that slips in must still not reach the member.
    revokeReason: 'raw internal note must not leak',
  } as EnforcementNoticeRecord;
}

describe('EnforcementNoticeListQuery', () => {
  it('본인에게 적용된 제재 projection을 사용자-facing 내역으로 변환하고 내부 detail을 숨긴다', async () => {
    const findForUser = vi.fn().mockResolvedValue([record('sanction-2'), record('sanction-1')]);
    const prisma = { getDatabaseNow: vi.fn().mockResolvedValue(now) } as unknown as PrismaService;
    const repository = { findForUser } as unknown as EnforcementNoticeRepository;
    const query = new EnforcementNoticeListQuery(
      prisma,
      repository,
      { findByIds: vi.fn().mockResolvedValue([season]) } as unknown as RecordSeasonQuery,
      new EnforcementNoticePresenter(),
    );

    const response = await query.listOwn(
      { id: 'user-1', campus: 'CHUNCHEON', gender: 'M' },
      { cursor: null, limit: 1 },
    );

    expect(findForUser).toHaveBeenCalledWith({ userId: 'user-1', cursor: null, limit: 1, now });
    expect(response).toMatchObject({
      items: [
        {
          id: 'sanction.sanction-2',
          actionType: 'CONTENT_RESTRICTION',
          reasonCategory: 'OTHER',
          seasonLabel: '2026년 2학기',
          scope: 'SEASON_MATCHING',
          policyBasis: 'VIOLATING_CONTENT',
        },
      ],
      pageInfo: { hasNextPage: true },
    });
    expect(typeof response.pageInfo.nextCursor).toBe('string');
    expect(JSON.stringify(response)).not.toContain('raw internal note');
    expect(JSON.stringify(response)).not.toContain('reporterUserId');
  });
});
