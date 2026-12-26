import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { placeRetentionHoldTx, releaseRetentionHoldTx } from '@repo/retention-data-access';
import { ensureRetentionCaseTx } from '#compliance/retention/vault/retention-case.repository.js';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';

// A hold that was added to a withdrawn member's anchor covers the rows archived after it, under the same case, so one
// release ends all of them (data-retention.md, the section on legal holds, reports and disputes). The withdrawal's own
// hold never takes the added one's place.
const DAY_MS = 24 * 60 * 60 * 1_000;

describe('added hold carry integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('added_hold_carry');

  const after = (time: Date, days: number) => new Date(time.getTime() + days * DAY_MS);

  /** Withdraws a member and puts the archive off, so the test places its hold before any object exists. */
  async function withdrawWithLateArchive(userId: string) {
    const email = `${userId}@kangwon.ac.kr`;
    await fixture.seedVerifiedUser({ userId, email, nickname: userId });
    const accessToken = await fixture.issueAccessToken(userId, email);
    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);
    const deletedAt = new Date((response.body as { deletedAt: string }).deletedAt);
    await fixture.adminPrisma.archiveJob.updateMany({
      data: { nextRunAt: after(deletedAt, 2) },
    });
    const anchor = await fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
      where: { originalUserId: userId },
      select: { id: true, disposeAfter: true },
    });
    return { anchorId: anchor.id, deletedAt, withdrawalHoldUntil: anchor.disposeAfter };
  }

  /** The hold an approved backoffice request leaves on the anchor. */
  function addApprovedHold(anchorId: string, holdUntil: Date | null) {
    return fixture.adminPrisma.$transaction(async (tx) => {
      const { id: retentionCaseId } = await ensureRetentionCaseTx(tx, {
        reason: 'LEGAL_HOLD',
        triggerRetainedIdentityId: anchorId,
        sourceTable: 'AdminApprovalRequest',
        sourceId: `request-of-${anchorId}`,
      });
      await placeRetentionHoldTx(tx, {
        subject: { kind: 'retained-identity', id: anchorId },
        retentionCaseId,
        holdReason: 'LEGAL_HOLD',
        holdUntil,
      });
      return retentionCaseId;
    });
  }

  function anchorOf(anchorId: string) {
    return fixture.adminPrisma.retainedIdentity.findUnique({
      where: { id: anchorId },
      select: { disposeAfter: true },
    });
  }

  function objectsOf(anchorId: string) {
    return fixture.adminPrisma.retainedVaultObject.findMany({
      where: { subjectRetainedIdentityId: anchorId },
      select: {
        id: true,
        disposeAfter: true,
        holds: {
          select: { retentionCaseId: true, holdReason: true, holdUntil: true, releasedAt: true },
        },
      },
    });
  }

  async function sweep(now: Date) {
    const result = await fixture.retentionSweepScheduler.runSweep(now);
    expect(result.failedTasks).toEqual([]);
  }

  it('보존을 건 뒤에 보관한 객체도 같은 case의 보존을 갖고, 풀면 식별 정보와 함께 지워진다', async () => {
    const { anchorId, deletedAt, withdrawalHoldUntil } =
      await withdrawWithLateArchive('legal-member');
    const caseId = await addApprovedHold(anchorId, null);
    await expect(objectsOf(anchorId)).resolves.toEqual([]);

    await sweep(after(deletedAt, 3));

    const objects = await objectsOf(anchorId);
    expect(objects.length).toBeGreaterThan(0);
    for (const object of objects) {
      expect(object.disposeAfter).toBeNull();
      expect(object.holds).toHaveLength(2);
      expect(object.holds).toContainEqual({
        retentionCaseId: caseId,
        holdReason: 'LEGAL_HOLD',
        holdUntil: null,
        releasedAt: null,
      });
      expect(object.holds).toContainEqual(
        expect.objectContaining({
          holdReason: 'ACCOUNT_DELETION',
          holdUntil: withdrawalHoldUntil,
        }),
      );
    }

    await sweep(after(deletedAt, 30));
    await expect(anchorOf(anchorId)).resolves.toEqual({ disposeAfter: null });
    await expect(objectsOf(anchorId)).resolves.toHaveLength(objects.length);

    const releasedAt = after(deletedAt, 31);
    await fixture.adminPrisma.$transaction(async (tx) => {
      const subjects = [
        { kind: 'retained-identity' as const, id: anchorId },
        ...objects.map(({ id }) => ({ kind: 'retained-vault-object' as const, id })),
      ];
      for (const subject of subjects) {
        await releaseRetentionHoldTx(tx, {
          subject,
          retentionCaseId: caseId,
          releaseReason: 'OPERATOR_RELEASE',
          releasedAt,
        });
      }
    });
    await sweep(after(deletedAt, 32));
    await expect(objectsOf(anchorId)).resolves.toEqual([]);
    await expect(anchorOf(anchorId)).resolves.toBeNull();
  });

  it('보관하기 전에 푼 보존은 나중에 보관한 객체에 걸리지 않는다', async () => {
    const { anchorId, deletedAt, withdrawalHoldUntil } =
      await withdrawWithLateArchive('released-member');
    const caseId = await addApprovedHold(anchorId, after(deletedAt, 400));
    await fixture.adminPrisma.$transaction((tx) =>
      releaseRetentionHoldTx(tx, {
        subject: { kind: 'retained-identity', id: anchorId },
        retentionCaseId: caseId,
        releaseReason: 'OPERATOR_RELEASE',
        releasedAt: after(deletedAt, 1),
      }),
    );

    await sweep(after(deletedAt, 3));

    const objects = await objectsOf(anchorId);
    expect(objects.length).toBeGreaterThan(0);
    for (const object of objects) {
      expect(object.disposeAfter).toEqual(withdrawalHoldUntil);
      expect(object.holds.map(({ retentionCaseId }) => retentionCaseId)).not.toContain(caseId);
    }
    await sweep(after(deletedAt, 6));
    await expect(objectsOf(anchorId)).resolves.toEqual([]);
    await expect(anchorOf(anchorId)).resolves.toBeNull();
  });
});
