import { describe, expect, it, vi } from 'vitest';
import { createRetentionAccessLog } from './create-retention-access-log.command.js';

type AccessLogCreateArgs = { data: Record<string, unknown> };

function createPrismaDouble() {
  return {
    retentionAccessLog: {
      create: vi
        .fn<(arg0: AccessLogCreateArgs) => Promise<undefined>>()
        .mockResolvedValue(undefined),
    },
  };
}

describe('createRetentionAccessLog', () => {
  it('approval/access metadata와 3년 뒤 파기 기한을 기록한다', async () => {
    const prisma = createPrismaDouble();
    const createdAt = new Date('2026-01-01T00:00:00.000Z');

    await createRetentionAccessLog(prisma as never, {
      targetType: 'IDENTITY_ANCHOR',
      retainedIdentityId: 'retained-identity-1',
      accessedBy: 'operator-1',
      accessReason: 'REPORT_REVIEW',
      approvalReference: 'approval-1',
      purpose: 'dispute resolution',
      result: 'DISCLOSED',
      disclosedFields: ['email'],
      createdAt,
    });

    const expectedHoldUntil = new Date('2028-12-31T00:00:00.000Z');
    expect(prisma.retentionAccessLog.create).toHaveBeenCalledTimes(1);
    const [accessLogCreateArgs] = prisma.retentionAccessLog.create.mock.calls[0]!;
    expect(accessLogCreateArgs.data).toMatchObject({
      targetType: 'IDENTITY_ANCHOR',
      retainedIdentityId: 'retained-identity-1',
      accessedBy: 'operator-1',
      approvalReference: 'approval-1',
      purpose: 'dispute resolution',
      disclosedFields: ['email'],
      logRetentionHoldUntil: expectedHoldUntil,
      createdAt,
    });
  });
});
