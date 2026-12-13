import { describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Prisma } from '@repo/database/client';
import {
  DEFAULT_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
  DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET,
} from '../../../src/auth/config/auth.config.js';
import { hashAuthPersistenceDimension } from '../../../src/auth/persistence/auth-persistence-dimension.js';
import { archiveAuthSecurityRecordJob } from '../../../src/account-lifecycle/retention/auth-security-record-archive.handler.js';
import { RetentionWorkerPrismaService } from '../../../src/platform/database/prisma.service.js';
import { archiveJobWorkItemSelect } from '../../../src/retention/archive-jobs/archive-job.types.js';
import { createEnvRetentionVaultKeyring } from '../../../src/retention/vault/retained-vault-keyring.js';
import { parseRetainedAuthSecurityRecordPayload } from '../../../src/retention/vault/retained-vault-payload-codecs.js';
import { discloseRetainedVaultPayload } from '../../../src/retention/vault/retained-vault.service.js';
import { useAccountLifecycleIntegrationFixture } from '../_support/account-lifecycle.fixture.js';

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;
const VAULT_KEY_ENV = 'RETENTION_VAULT_AUTH_SECURITY_RECORD_ENCRYPTION_KEY_BASE64';

type DeletionResponse = { state: string; deletedAt: string };

// data-retention.md DR-R12: what a withdrawal does to the member's sign-in, session and security records.
describe('withdrawn member auth record retention integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('withdrawn_auth_records');

  const emailOf = (userId: string) => `${userId}@kangwon.ac.kr`;
  const hmac = (dimension: 'subject' | 'request-ip' | 'user-agent', value: string) =>
    hashAuthPersistenceDimension(
      dimension,
      value,
      process.env.AUTH_PERSISTENCE_HMAC_SECRET ?? DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET,
      process.env.AUTH_PERSISTENCE_HMAC_KEY_VERSION ?? DEFAULT_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
    );

  async function seedMember(userId: string) {
    await fixture.seedVerifiedUser({ userId, email: emailOf(userId), nickname: userId });
  }

  async function minutesAgo(minutes: number) {
    return new Date((await fixture.prisma.getDatabaseNow()).getTime() - minutes * 60 * 1_000);
  }

  async function seedSession(userId: string, input: { id: string; deviceName: string }) {
    const createdAt = await minutesAgo(120);
    await fixture.prisma.authSession.create({
      data: {
        id: input.id,
        userId,
        sessionTokenHash: `${input.id}-session-token-hash`,
        refreshTokenHash: `${input.id}-refresh-token-hash`,
        deviceName: input.deviceName,
        expiresAt: new Date(createdAt.getTime() + 14 * DAY_MS),
        createdAt,
      },
    });
    return createdAt;
  }

  async function seedEvents(events: Prisma.AuthSecurityEventCreateManyInput[]) {
    await fixture.prisma.authSecurityEvent.createMany({ data: events });
  }

  // Sign-in failure, verification code and code request rows of one address.
  async function seedAddressRecords(email: string) {
    const now = await fixture.prisma.getDatabaseNow();
    await fixture.prisma.loginAttempt.create({
      data: { emailNormalized: email, failureCount: 2, lastFailedAt: now },
    });
    for (const purpose of ['SIGNUP', 'RESET_PASSWORD'] as const) {
      await fixture.prisma.verificationCode.create({
        data: {
          subjectKey: hmac('subject', email),
          purpose,
          codeHash: `${purpose}-code-hash`,
          codeExpiresAt: now,
          requestIpKey: hmac('request-ip', '203.0.113.7'),
        },
      });
      await fixture.prisma.verificationCodeRequestLog.create({
        data: {
          subjectKey: hmac('subject', email),
          purpose,
          requestIpKey: hmac('request-ip', '203.0.113.7'),
        },
      });
    }
  }

  async function countAddressRecords(email: string) {
    const subjectKey = hmac('subject', email);
    return {
      loginAttempts: await fixture.prisma.loginAttempt.count({
        where: { emailNormalized: email },
      }),
      codes: await fixture.prisma.verificationCode.count({ where: { subjectKey } }),
      requestLogs: await fixture.prisma.verificationCodeRequestLog.count({
        where: { subjectKey },
      }),
    };
  }

  async function withdraw(userId: string) {
    const accessToken = await fixture.issueAccessToken(userId, emailOf(userId));
    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);
    const { deletedAt } = response.body as DeletionResponse;
    const retained = await fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
      where: { originalUserId: userId },
    });
    return { deletedAt: new Date(deletedAt), retainedIdentityId: retained.id };
  }

  function findRecordJob(retainedIdentityId: string) {
    return fixture.adminPrisma.archiveJob.findFirstOrThrow({
      where: { retainedIdentityId, target: 'AUTH_SECURITY_RECORD' },
      select: archiveJobWorkItemSelect,
    });
  }

  async function readVaultRecords(retainedIdentityId: string) {
    const objects = await fixture.adminPrisma.retainedVaultObject.findMany({
      where: { subjectRetainedIdentityId: retainedIdentityId, target: 'AUTH_SECURITY_RECORD' },
      include: { holds: true },
      orderBy: [{ sourceTable: 'desc' }, { retainedAt: 'asc' }, { id: 'asc' }],
    });
    const records = [];
    for (const object of objects) {
      const disclosure = await discloseRetainedVaultPayload(
        fixture.adminPrisma as never,
        {
          retainedVaultObjectId: object.id,
          accessedBy: 'integration-test',
          accessReason: 'LAW_ENFORCEMENT_REQUEST',
          approvalReference: 'integration',
          purpose: '보관 값 확인',
          parsePlaintext: parseRetainedAuthSecurityRecordPayload,
        },
        { keyring: createEnvRetentionVaultKeyring() },
      );
      records.push({ object, payload: disclosure.payload });
    }
    return records;
  }

  function eventIds(where: Prisma.AuthSecurityEventWhereInput) {
    return fixture.prisma.authSecurityEvent
      .findMany({ where, select: { id: true }, orderBy: { id: 'asc' } })
      .then((rows) => rows.map((row) => row.id));
  }

  it('탈퇴 transaction은 그 이메일의 로그인 실패·인증 code·code 요청 기록을 지우고 다른 회원 기록은 둔다', async () => {
    await seedMember('leaver');
    await seedMember('stayer');
    await seedAddressRecords(emailOf('leaver'));
    await seedAddressRecords(emailOf('stayer'));
    await expect(countAddressRecords(emailOf('leaver'))).resolves.toEqual({
      loginAttempts: 1,
      codes: 2,
      requestLogs: 2,
    });

    await withdraw('leaver');

    await expect(countAddressRecords(emailOf('leaver'))).resolves.toEqual({
      loginAttempts: 0,
      codes: 0,
      requestLogs: 0,
    });
    await expect(countAddressRecords(emailOf('stayer'))).resolves.toEqual({
      loginAttempts: 1,
      codes: 2,
      requestLogs: 2,
    });
  });

  it('일반 탈퇴는 세션·보안 사건을 지우고 정한 값만 5일 hold로 보관한 뒤 폐기한다', async () => {
    await seedMember('leaver');
    await seedMember('stayer');
    const signedInAt = await seedSession('leaver', {
      id: 'leaver-session',
      deviceName: 'Chrome · macOS',
    });
    await seedSession('stayer', { id: 'stayer-session', deviceName: 'Safari · iOS' });
    const emailHash = hmac('subject', emailOf('leaver'));
    const requestIpHash = hmac('request-ip', '203.0.113.7');
    const at = await minutesAgo(60);
    await seedEvents([
      {
        id: 'e1-login',
        type: 'LOGIN_SUCCESS',
        actorUserId: 'leaver',
        targetUserId: 'leaver',
        sessionId: 'leaver-session',
        emailHash,
        requestIpHash,
        userAgentHash: hmac('user-agent', 'Mozilla'),
        metadata: { rememberMe: false },
        createdAt: at,
      },
      // Failures and lockouts carry the address only.
      { id: 'e2-failure', type: 'LOGIN_FAILURE', emailHash, requestIpHash, createdAt: at },
      { id: 'e3-lockout', type: 'LOGIN_LOCKOUT', emailHash, requestIpHash, createdAt: at },
      {
        id: 'e4-reuse',
        type: 'SESSION_TOKEN_REUSE_DETECTED',
        targetUserId: 'leaver',
        sessionId: 'leaver-session',
        requestIpHash,
        createdAt: at,
      },
      {
        id: 'e5-refresh',
        type: 'SESSION_REFRESH_SUCCESS',
        targetUserId: 'leaver',
        sessionId: 'leaver-session',
        requestIpHash,
        createdAt: at,
      },
      { id: 'e6-mail', type: 'MAIL_SEND_SUCCESS', emailHash, createdAt: at },
      {
        id: 'e7-password',
        type: 'CHANGE_PASSWORD_SUCCEEDED',
        actorUserId: 'leaver',
        targetUserId: 'leaver',
        createdAt: at,
      },
      // A refused access token carries the session only.
      {
        id: 'e8-rejected',
        type: 'OPAQUE_TRANSPORT_REJECTED',
        sessionId: 'leaver-session',
        requestIpHash,
        createdAt: at,
      },
      {
        id: 'o1-login',
        type: 'LOGIN_SUCCESS',
        actorUserId: 'stayer',
        targetUserId: 'stayer',
        sessionId: 'stayer-session',
        emailHash: hmac('subject', emailOf('stayer')),
        createdAt: at,
      },
      { id: 'o2-refresh', type: 'SESSION_REFRESH_SUCCESS', sessionId: 'stayer-session' },
      { id: 'o3-unknown', type: 'LOGIN_FAILURE', emailHash: hmac('subject', 'x@kangwon.ac.kr') },
    ]);

    const { deletedAt, retainedIdentityId } = await withdraw('leaver');
    // The withdrawal request itself only ends the sessions; the sweep moves the rows.
    await expect(
      fixture.prisma.authSession.count({ where: { userId: 'leaver', revokedAt: null } }),
    ).resolves.toBe(0);
    await expect(findRecordJob(retainedIdentityId)).resolves.toMatchObject({
      payload: { authSubjectKey: emailHash, deletedAt: deletedAt.toISOString() },
    });

    const sweep = await fixture.retentionSweepScheduler.runSweep(new Date(deletedAt.getTime() + 1));
    expect(sweep.results['archive-job-retry']).toMatchObject({
      retryScheduledCount: 0,
      manualReviewCount: 0,
    });

    await expect(fixture.prisma.authSession.findMany({ select: { id: true } })).resolves.toEqual([
      { id: 'stayer-session' },
    ]);
    await expect(eventIds({})).resolves.toEqual(['o1-login', 'o2-refresh', 'o3-unknown']);

    const records = await readVaultRecords(retainedIdentityId);
    expect(
      records.map(({ object }) => ({
        sourceTable: object.sourceTable,
        sourceId: object.sourceId,
        keyPurpose: object.keyPurpose,
        holds: object.holds.map((hold) => [hold.holdReason, hold.holdUntil?.toISOString()]),
      })),
    ).toEqual([
      {
        sourceTable: 'AuthSession',
        sourceId: 'leaver',
        keyPurpose: 'AUTH_SECURITY_RECORD',
        holds: [
          ['ACCOUNT_DELETION', new Date(deletedAt.getTime() + 5 * DAY_MS - HOUR_MS).toISOString()],
        ],
      },
      {
        sourceTable: 'AuthSecurityEvent',
        sourceId: 'e1-login',
        keyPurpose: 'AUTH_SECURITY_RECORD',
        holds: [
          ['ACCOUNT_DELETION', new Date(deletedAt.getTime() + 5 * DAY_MS - HOUR_MS).toISOString()],
        ],
      },
    ]);
    const [sessions, events] = records.map(({ payload }) => payload);
    const keptSession = (sessions as { sessions: Array<Record<string, unknown>> }).sessions.find(
      (session) => session.id === 'leaver-session',
    );
    expect(keptSession).toEqual({
      id: 'leaver-session',
      deviceName: 'Chrome · macOS',
      createdAt: signedInAt.toISOString(),
      expiresAt: new Date(signedInAt.getTime() + 14 * DAY_MS).toISOString(),
      revokedAt: deletedAt.toISOString(),
    });
    const kept = (id: string, type: string, rest: Record<string, unknown>) => ({
      id,
      type,
      createdAt: at.toISOString(),
      sessionId: null,
      emailHash: null,
      requestIpHash: null,
      ...rest,
    });
    expect(events).toEqual({
      schemaVersion: 1,
      events: [
        kept('e1-login', 'LOGIN_SUCCESS', {
          sessionId: 'leaver-session',
          emailHash,
          requestIpHash,
        }),
        kept('e2-failure', 'LOGIN_FAILURE', { emailHash, requestIpHash }),
        kept('e3-lockout', 'LOGIN_LOCKOUT', { emailHash, requestIpHash }),
        kept('e4-reuse', 'SESSION_TOKEN_REUSE_DETECTED', {
          sessionId: 'leaver-session',
          requestIpHash,
        }),
        kept('e7-password', 'CHANGE_PASSWORD_SUCCEEDED', {}),
      ],
    });

    // The address HMAC leaves the job once the move is done.
    const job = await findRecordJob(retainedIdentityId);
    expect(job).toMatchObject({ status: 'SUCCEEDED' });
    expect(job.payload).toEqual({
      schemaVersion: 1,
      source: 'ACCOUNT_DELETE',
      target: 'AUTH_SECURITY_RECORD',
      deletedAt: deletedAt.toISOString(),
    });

    // Five days after the withdrawal every vault copy of the account (these records and the nickname audit) is
    // deleted with the anchor, and the disposal record counts them.
    // Only the leaver withdrew, so every vault object in the schema is the leaver's.
    const vaultObjectsBefore = await fixture.adminPrisma.retainedVaultObject.count();
    expect(vaultObjectsBefore).toBeGreaterThanOrEqual(records.length);
    const fiveDaysLater = new Date(deletedAt.getTime() + 5 * DAY_MS);
    await fixture.retentionSweepScheduler.runSweep(fiveDaysLater);
    await expect(fixture.adminPrisma.retainedVaultObject.count()).resolves.toBe(0);
    await expect(
      fixture.adminPrisma.retainedIdentity.count({ where: { id: retainedIdentityId } }),
    ).resolves.toBe(0);
    await expect(
      fixture.adminPrisma.dataDisposalRecord.aggregate({
        where: { task: 'retained-vault-object' },
        _sum: { deletedCount: true },
      }),
    ).resolves.toEqual({ _sum: { deletedCount: vaultObjectsBefore } });
  });

  it('신고가 열린 회원이 탈퇴하면 보관 기록이 식별 anchor와 같은 3년 hold를 받아 5일 폐기에서 남는다', async () => {
    await seedMember('reported');
    await seedSession('reported', { id: 'reported-session', deviceName: 'Chrome · Windows' });
    await seedEvents([
      {
        id: 'r1-login',
        type: 'LOGIN_SUCCESS',
        targetUserId: 'reported',
        sessionId: 'reported-session',
        createdAt: await minutesAgo(30),
      },
    ]);
    await fixture.prisma.reportCase.create({
      data: {
        reporterUserId: 'reporter-user',
        targetType: 'PROFILE',
        targetId: 'reported',
        targetUserId: 'reported',
        reason: 'THREAT',
        riskTier: 'HIGH',
        status: 'SUBMITTED',
        falseReportDisclaimerAcceptedAt: await fixture.prisma.getDatabaseNow(),
        targetSnapshot: { schemaVersion: 1 },
      },
    });

    const { deletedAt, retainedIdentityId } = await withdraw('reported');
    await fixture.retentionSweepScheduler.runSweep(new Date(deletedAt.getTime() + 6 * DAY_MS));

    await expect(eventIds({})).resolves.toEqual([]);
    await expect(fixture.prisma.authSession.count()).resolves.toBe(0);
    const records = await readVaultRecords(retainedIdentityId);
    expect(records).toHaveLength(2);
    for (const { object, payload } of records) {
      expect(object.state).toBe('RETAINED');
      expect(object.holds.map((hold) => [hold.holdReason, hold.holdUntil?.toISOString()])).toEqual([
        ['REPORT_REVIEW', new Date(deletedAt.getTime() + 365 * 3 * DAY_MS).toISOString()],
      ]);
      expect(payload).not.toBeNull();
    }
  });

  it('옮기기 전에 같은 이메일로 다시 가입한 계정의 기록은 남긴다', async () => {
    await seedMember('leaver');
    const emailHash = hmac('subject', emailOf('leaver'));
    await seedEvents([
      { id: 'old-failure', type: 'LOGIN_FAILURE', emailHash, createdAt: await minutesAgo(5) },
    ]);
    const { deletedAt, retainedIdentityId } = await withdraw('leaver');

    await fixture.seedVerifiedUser({
      userId: 'returner',
      email: emailOf('leaver'),
      nickname: 'returner',
    });
    await seedSession('returner', { id: 'returner-session', deviceName: 'Chrome · macOS' });
    await seedAddressRecords(emailOf('leaver'));
    await seedEvents([
      {
        id: 'new-login',
        type: 'LOGIN_SUCCESS',
        targetUserId: 'returner',
        sessionId: 'returner-session',
        emailHash,
        createdAt: new Date(deletedAt.getTime() + 1_000),
      },
      {
        id: 'new-failure',
        type: 'LOGIN_FAILURE',
        emailHash,
        createdAt: new Date(deletedAt.getTime() + 1_000),
      },
    ]);

    await fixture.retentionSweepScheduler.runSweep(new Date(deletedAt.getTime() + 2_000));

    await expect(findRecordJob(retainedIdentityId)).resolves.toMatchObject({
      status: 'SUCCEEDED',
    });
    await expect(eventIds({})).resolves.toEqual(['new-failure', 'new-login']);
    await expect(fixture.prisma.authSession.findMany({ select: { id: true } })).resolves.toEqual([
      { id: 'returner-session' },
    ]);
    await expect(countAddressRecords(emailOf('leaver'))).resolves.toEqual({
      loginAttempts: 1,
      codes: 2,
      requestLogs: 2,
    });
  });

  it('묶음 크기를 넘는 사건은 나눠 옮기고, 중간에 실패한 뒤 다시 돌면 빠짐과 중복 없이 끝난다', async () => {
    await seedMember('leaver');
    await seedSession('leaver', { id: 'leaver-session', deviceName: 'Chrome · macOS' });
    const base = await minutesAgo(60);
    await seedEvents(
      Array.from({ length: 5 }, (_, index) => ({
        id: `event-${index}`,
        // The renewal rows are deleted without a copy.
        type: index === 1 ? ('SESSION_REFRESH_SUCCESS' as const) : ('LOGIN_SUCCESS' as const),
        targetUserId: 'leaver',
        sessionId: 'leaver-session',
        createdAt: new Date(base.getTime() + index * 1_000),
      })),
    );
    const { deletedAt, retainedIdentityId } = await withdraw('leaver');
    const job = await findRecordJob(retainedIdentityId);
    const worker = fixture.app.get(RetentionWorkerPrismaService);
    const keyring = createEnvRetentionVaultKeyring();

    // The key goes missing after the first batch.
    let calls = 0;
    const failing = await archiveAuthSecurityRecordJob(
      {
        prisma: worker,
        job,
        now: deletedAt,
        retainedVaultOptions: {
          keyring: {
            getCipher: (purpose) => ((calls += 1) === 1 ? keyring.getCipher(purpose) : null),
          },
        },
      },
      { batchSize: 2 },
    );
    expect(failing).toEqual({
      ok: false,
      errorCode: 'AUTH_SECURITY_RECORD_KEY_UNAVAILABLE',
    });
    await expect(eventIds({})).resolves.toEqual(['event-2', 'event-3', 'event-4']);
    await expect(fixture.prisma.authSession.count()).resolves.toBe(2);
    await expect(findRecordJob(retainedIdentityId)).resolves.toMatchObject({
      payload: { authSubjectKey: hmac('subject', emailOf('leaver')) },
    });

    await expect(
      archiveAuthSecurityRecordJob(
        { prisma: worker, job, now: deletedAt, retainedVaultOptions: { keyring } },
        { batchSize: 2 },
      ),
    ).resolves.toEqual({ ok: true });
    await expect(eventIds({})).resolves.toEqual([]);
    await expect(fixture.prisma.authSession.count()).resolves.toBe(0);
    const records = await readVaultRecords(retainedIdentityId);
    const keptEventIds = records.flatMap(({ payload }) =>
      payload && 'events' in payload ? payload.events.map((event) => event.id as string) : [],
    );
    expect(keptEventIds.sort()).toEqual(['event-0', 'event-2', 'event-3', 'event-4']);

    // A worker that stopped after the move but before the job update runs it again without a change.
    const finishedJob = await findRecordJob(retainedIdentityId);
    await expect(
      archiveAuthSecurityRecordJob({
        prisma: worker,
        job: finishedJob,
        now: deletedAt,
        retainedVaultOptions: { keyring },
      }),
    ).resolves.toEqual({ ok: true });
    await expect(readVaultRecords(retainedIdentityId)).resolves.toHaveLength(records.length);
  });

  it('이미 정리된 session의 사건도 옮기고, 중간에 실패한 뒤 다시 돌아도 session id만 있는 사건을 남기지 않는다', async () => {
    await seedMember('leaver');
    await seedMember('stayer');
    const base = await minutesAgo(60);
    const at = (index: number) => new Date(base.getTime() + index * 1_000);
    // The session row is gone (30 days after its end), its events stay for 90 days. Only the sign-in names the member.
    await seedEvents([
      {
        id: 'g0-login',
        type: 'LOGIN_SUCCESS',
        targetUserId: 'leaver',
        sessionId: 'gone-session',
        createdAt: at(0),
      },
      {
        id: 'g1-rejected',
        type: 'OPAQUE_TRANSPORT_REJECTED',
        sessionId: 'gone-session',
        createdAt: at(1),
      },
      {
        id: 'g2-reuse',
        type: 'SESSION_TOKEN_REUSE_DETECTED',
        sessionId: 'gone-session',
        createdAt: at(2),
      },
      {
        id: 'g3-ended',
        type: 'SESSION_REVOKED',
        sessionId: 'gone-session',
        createdAt: at(3),
      },
      {
        id: 'o1-login',
        type: 'LOGIN_SUCCESS',
        targetUserId: 'stayer',
        sessionId: 'other-gone-session',
        createdAt: at(0),
      },
      {
        id: 'o2-reuse',
        type: 'SESSION_TOKEN_REUSE_DETECTED',
        sessionId: 'other-gone-session',
        createdAt: at(1),
      },
    ]);
    const { deletedAt, retainedIdentityId } = await withdraw('leaver');
    const job = await findRecordJob(retainedIdentityId);
    const worker = fixture.app.get(RetentionWorkerPrismaService);
    const keyring = createEnvRetentionVaultKeyring();

    // The key goes missing after the first batch.
    let calls = 0;
    await expect(
      archiveAuthSecurityRecordJob(
        {
          prisma: worker,
          job,
          now: deletedAt,
          retainedVaultOptions: {
            keyring: {
              getCipher: (purpose) => ((calls += 1) === 1 ? keyring.getCipher(purpose) : null),
            },
          },
        },
        { batchSize: 2 },
      ),
    ).resolves.toEqual({ ok: false, errorCode: 'AUTH_SECURITY_RECORD_KEY_UNAVAILABLE' });
    await expect(eventIds({ sessionId: 'gone-session' })).resolves.toHaveLength(2);

    await expect(
      archiveAuthSecurityRecordJob(
        { prisma: worker, job, now: deletedAt, retainedVaultOptions: { keyring } },
        { batchSize: 2 },
      ),
    ).resolves.toEqual({ ok: true });
    await expect(eventIds({})).resolves.toEqual(['o1-login', 'o2-reuse']);
    const records = await readVaultRecords(retainedIdentityId);
    const keptEventIds = records.flatMap(({ payload }) =>
      payload && 'events' in payload ? payload.events.map((event) => event.id as string) : [],
    );
    expect(keptEventIds.sort()).toEqual(['g0-login', 'g2-reuse', 'g3-ended']);
  });

  it('보관소 key가 없으면 기록을 지우지 않고 재시도하며, key가 생기면 이어서 끝난다', async () => {
    await seedMember('leaver');
    await seedEvents([
      {
        id: 'k1-login',
        type: 'LOGIN_SUCCESS',
        targetUserId: 'leaver',
        createdAt: await minutesAgo(10),
      },
    ]);
    const { deletedAt, retainedIdentityId } = await withdraw('leaver');

    const key = process.env[VAULT_KEY_ENV];
    delete process.env[VAULT_KEY_ENV];
    try {
      await fixture.retentionSweepScheduler.runSweep(new Date(deletedAt.getTime() + 1));
    } finally {
      process.env[VAULT_KEY_ENV] = key;
    }
    const retrying = await findRecordJob(retainedIdentityId);
    expect(retrying).toMatchObject({
      status: 'RETRY_SCHEDULED',
      attemptCount: 1,
      lastErrorCode: 'AUTH_SECURITY_RECORD_KEY_UNAVAILABLE',
    });
    await expect(eventIds({})).resolves.toEqual(['k1-login']);

    await fixture.retentionSweepScheduler.runSweep(new Date(deletedAt.getTime() + 2 * HOUR_MS));
    await expect(findRecordJob(retainedIdentityId)).resolves.toMatchObject({
      status: 'SUCCEEDED',
    });
    await expect(eventIds({})).resolves.toEqual([]);
  });
});
