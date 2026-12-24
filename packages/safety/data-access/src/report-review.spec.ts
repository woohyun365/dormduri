import { describe, expect, it, vi } from 'vitest';
import { resolveReport, startReportReview, type ReportReviewClient } from './report-review.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');
const step = { reportCaseId: 'report-1', operatorAuditEventId: 'audit-1', now: NOW };

function fakeClient({ moved = 1, found = true } = {}) {
  const updateMany = vi.fn((_input: unknown) => Promise.resolve({ count: moved }));
  const createMany = vi.fn((_input: unknown) => Promise.resolve({ count: 1 }));
  const tx = {
    reportCase: {
      updateMany,
      findUnique: vi.fn(() => Promise.resolve(found ? { id: 'report-1' } : null)),
    },
    reportCaseEvent: { createMany },
  } as unknown as ReportReviewClient;
  return { tx, updateMany, createMany };
}

describe('신고 상태 이동', () => {
  it('검토 시작은 접수 상태에서만 옮기고 감사 id가 든 사건을 남긴다', async () => {
    const fake = fakeClient();
    await startReportReview(fake.tx, step);

    expect(fake.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'report-1', status: { in: ['SUBMITTED'] } },
      data: { status: 'IN_REVIEW', reviewStartedAt: NOW, updatedAt: NOW },
    });
    expect(fake.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [
        {
          eventType: 'REVIEW_STARTED',
          reportCaseId: 'report-1',
          actorType: 'OPERATOR',
          operatorAuditEventId: 'audit-1',
          occurredAt: NOW,
          createdAt: NOW,
        },
      ],
    });
  });

  it('결정은 열린 두 상태에서 끝난 시각과 결과를 쓰고 사건에도 결과를 남긴다', async () => {
    const fake = fakeClient();
    await resolveReport(fake.tx, { ...step, resolution: 'DISMISSED' });

    expect(fake.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'report-1', status: { in: ['SUBMITTED', 'IN_REVIEW'] } },
      data: { status: 'RESOLVED', closedAt: NOW, resolution: 'DISMISSED', updatedAt: NOW },
    });
    expect(fake.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [
        expect.objectContaining({ eventType: 'RESOLVED', metadata: { resolution: 'DISMISSED' } }),
      ],
    });
  });

  it.each([
    ['다른 운영자가 먼저 옮긴 신고', true, 'REPORT_STATE_CHANGED'],
    ['없는 신고', false, 'REPORT_NOT_FOUND'],
  ])('%s에는 사건을 남기지 않고 거절한다', async (_name, found, code) => {
    const fake = fakeClient({ moved: 0, found });

    await expect(
      resolveReport(fake.tx, { ...step, resolution: 'NO_ACTION' }),
    ).rejects.toMatchObject({ code });
    expect(fake.createMany).not.toHaveBeenCalled();
  });
});
