import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerificationCodePurpose } from '@repo/database/enums';
import { DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET } from '../../../../src/auth/config/auth.config.js';
import { AuthMailOutboxRepository } from '../../../../src/auth/mail/auth-mail-outbox.repository.js';
import { hashAuthPersistenceDimension } from '../../../../src/auth/persistence/auth-persistence-dimension.js';
import { AuthVerificationChallengeRepository } from '../../../../src/auth/verification/challenge/auth-verification-challenge.repository.js';
import {
  AuthVerificationRequestRepository,
  VerificationRequestThrottledError,
} from '../../../../src/auth/verification/request/auth-verification-request.repository.js';
import { PrismaPoolMetricsService } from '../../../../src/platform/observability/metrics/prisma-pool-metrics.service.js';
import { useIntegrationTestSuite } from '../../_support/integration-suite.js';
import { createAuthHttpBoundary } from '../auth-http-boundary.fixture.js';

const PEOPLE = 40;
const FILLED_ROWS = 30_000;
const PURPOSES = [
  'SIGNUP',
  'RESET_PASSWORD',
  'CHANGE_PASSWORD',
  'RECOVERY_EMAIL',
  'FIND_EMAIL',
] as const satisfies readonly VerificationCodePurpose[];

// Many people ask for and enter their codes at the same moment (#1385). Their requests touch different rows but
// the same index pages, so none of them may fail or even be tried again because of another person's request.
// Requests of one person still go one after another under the advisory lock of the address and purpose.
describe('Auth verification under concurrent requests', () => {
  const suite = useIntegrationTestSuite('auth_verification_concurrency');
  const auth = createAuthHttpBoundary(suite);
  let conflicts: { retry: number; exhausted: number };

  beforeEach(() => {
    conflicts = { retry: 0, exhausted: 0 };
    vi.spyOn(
      suite.app.get(PrismaPoolMetricsService),
      'recordSerializableTransactionRetry',
    ).mockImplementation((outcome) => {
      conflicts[outcome] += 1;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const requests = () => suite.app.get(AuthVerificationRequestRepository);
  const challenges = () => suite.app.get(AuthVerificationChallengeRepository);

  function append(input: {
    subjectKey: string;
    purpose?: VerificationCodePurpose;
    requestIpKey: string;
    backstopLimit?: number;
  }) {
    const id = randomUUID();
    const purpose = input.purpose ?? 'SIGNUP';
    return requests()
      .append({
        subjectKey: input.subjectKey,
        purpose,
        requestIpKey: input.requestIpKey,
        cooldownSeconds: 30,
        backstopWindowSeconds: 600,
        backstopLimit: input.backstopLimit ?? 5,
        securityEvent: {
          type: 'VERIFICATION_CODE_REQUESTED',
          severity: 'INFO',
          emailHash: input.subjectKey,
          requestIpHash: input.requestIpKey,
          metadata: { purpose },
        },
        candidate: {
          id,
          subjectKey: input.subjectKey,
          codeHash: `hmac-sha256:${id}`,
          ttlSeconds: 600,
          requestIpKey: input.requestIpKey,
          emailEnvelope: {
            payloadCiphertext: Buffer.from('ciphertext'),
            payloadIv: Buffer.alloc(12),
            payloadAuthTag: Buffer.alloc(16),
            keyVersion: 'test-v1',
          },
        },
      })
      .then(() => id);
  }

  /** Rows of other people, a few of them with a code still waiting, so the planner reads by address. */
  async function fillTables() {
    const client = new Client({ connectionString: suite.databaseSandbox.databaseUrl });
    await client.connect();
    try {
      await client.query(
        `INSERT INTO "VerificationCodeRequestLog" (id, "subjectKey", purpose, "requestIpKey", "createdAt")
         SELECT gen_random_uuid()::text, 'v1:' || encode(sha256(('subject' || n)::bytea), 'hex'), 'SIGNUP',
                'v1:' || encode(sha256(('ip' || n % 500)::bytea), 'hex'), now() - n * interval '1 second'
         FROM generate_series(1, $1::int) n`,
        [FILLED_ROWS],
      );
      await client.query(
        `INSERT INTO "VerificationCode" (id, "subjectKey", purpose, "codeHash", "codeExpiresAt", "deliveryStatus")
         SELECT gen_random_uuid()::text, 'v1:' || encode(sha256(('subject' || n)::bytea), 'hex'), 'SIGNUP', 'h',
                now(), (CASE WHEN n % 50 = 0 THEN 'PENDING' ELSE 'ACCEPTED' END)::"VerificationCodeDeliveryStatus"
         FROM generate_series(1, $1::int) n`,
        [FILLED_ROWS],
      );
      await client.query('ANALYZE "VerificationCodeRequestLog", "VerificationCode"');
    } finally {
      await client.end();
    }
  }

  it.each([
    { table: '빈 table', filled: false, network: '서로 다른 IP', sameIp: false },
    { table: '빈 table', filled: false, network: '한 IP', sameIp: true },
    { table: '행이 많은 table', filled: true, network: '서로 다른 IP', sameIp: false },
    { table: '행이 많은 table', filled: true, network: '한 IP', sameIp: true },
  ])(
    '$table: 서로 다른 40명이 $network 조건에서 동시에 요청하면 모두 충돌 없이 code를 받는다',
    async ({ filled, sameIp }) => {
      if (filled) await fillTables();

      const results = await Promise.allSettled(
        people().map((subjectKey, index) =>
          append({ subjectKey, requestIpKey: ipKey(sameIp ? 'shared' : `network-${index}`) }),
        ),
      );

      expect({ failed: failures(results), ...conflicts }).toEqual({
        failed: [],
        retry: 0,
        exhausted: 0,
      });
      expect(await suite.prisma.authMailOutboxEvent.count({ where: { status: 'PENDING' } })).toBe(
        PEOPLE,
      );
    },
  );

  it.each(PURPOSES)('%s code도 한 IP에서 40명이 동시에 요청하면 모두 받는다', async (purpose) => {
    const results = await Promise.allSettled(
      people().map((subjectKey) => append({ subjectKey, purpose, requestIpKey: ipKey('shared') })),
    );

    expect({ failed: failures(results), ...conflicts }).toEqual({
      failed: [],
      retry: 0,
      exhausted: 0,
    });
  });

  it('가입 code HTTP 요청 40건을 한 IP에서 동시에 보내면 모두 201이다', async () => {
    auth.resetThrottles();

    const responses = await Promise.all(
      Array.from({ length: PEOPLE }, (_, index) =>
        auth.sendCode('SIGNUP', `concurrent-${index}@kangwon.ac.kr`),
      ),
    );

    expect(countBy(responses.map((response) => response.status))).toEqual({ 201: PEOPLE });
    expect(conflicts).toEqual({ retry: 0, exhausted: 0 });
  });

  it('같은 사람이 한 IP에서 동시에 요청하면 하나만 받고 나머지는 재요청 간격으로 거절한다', async () => {
    const subjectKey = personKey('same-person');

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => append({ subjectKey, requestIpKey: ipKey('shared') })),
    );

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(9);
    for (const { reason } of rejected) {
      expect(reason).toBeInstanceOf(VerificationRequestThrottledError);
    }
    expect(await suite.prisma.verificationCodeRequestLog.count({ where: { subjectKey } })).toBe(1);
    expect(await suite.prisma.verificationCode.count({ where: { subjectKey } })).toBe(1);
  });

  it('같은 사람이 여러 IP에서 동시에 요청해도 사람별 한도까지만 받고 대기 code는 하나만 남는다', async () => {
    const subjectKey = personKey('many-networks');
    const backstopLimit = 5;

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, index) =>
        append({ subjectKey, requestIpKey: ipKey(`network-${index}`), backstopLimit }),
      ),
    );

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(results.length - rejected.length).toBe(backstopLimit);
    for (const { reason } of rejected) {
      expect(reason).toBeInstanceOf(VerificationRequestThrottledError);
    }
    const codes = await suite.prisma.verificationCode.findMany({
      where: { subjectKey },
      select: { deliveryStatus: true },
    });
    expect(countBy(codes.map((code) => code.deliveryStatus))).toEqual({
      PENDING: 1,
      SUPERSEDED: backstopLimit - 1,
    });
  });

  it('앞 code의 메일 수락과 새 요청이 겹쳐도 앞 code는 유효하거나 끝난 상태로만 남는다', async () => {
    const outbox = suite.app.get(AuthMailOutboxRepository);

    for (let round = 0; round < 10; round += 1) {
      const subjectKey = personKey(`accept-race-${round}`);
      const first = await append({ subjectKey, requestIpKey: ipKey('network-a') });
      const now = new Date((await suite.prisma.getDatabaseNow()).getTime() + 1_000);
      const claimed = await outbox.claimBatch(suite.prisma, {
        limit: 100,
        now,
        claimLeaseMs: 30_000,
      });
      const event = claimed.find((candidate) => candidate.verificationCodeId === first);

      const [accepted, second] = await Promise.all([
        outbox.markAccepted(suite.prisma, {
          eventId: event!.id,
          now,
          providerMessageId: `message-${round}`,
        }),
        append({ subjectKey, requestIpKey: ipKey('network-b') }),
      ]);

      const codes = await suite.prisma.verificationCode.findMany({
        where: { subjectKey },
        select: { id: true, deliveryStatus: true },
      });
      expect(Object.fromEntries(codes.map((code) => [code.id, code.deliveryStatus]))).toEqual({
        [first]: accepted ? 'ACCEPTED' : 'SUPERSEDED',
        [second]: 'PENDING',
      });
    }
  });

  it('서로 다른 40명이 동시에 code를 확인하거나 틀려도 모두 충돌 없이 처리한다', async () => {
    const issued = await issueAcceptedCodes();
    const target = (code: (typeof issued)[number]) => ({
      ...code,
      purpose: 'SIGNUP' as const,
      maxAttempts: 5,
    });

    const failed = await Promise.allSettled(
      issued.map((code) => challenges().recordFailure(target(code))),
    );
    const verified = await Promise.allSettled(
      issued.map((code) =>
        challenges().markVerifiedAndIssueGrant({
          ...target(code),
          grantTokenHash: randomUUID(),
          grantTtlSeconds: 900,
          eligibleUserId: null,
        }),
      ),
    );

    expect({
      recordFailure: failures(failed),
      verify: failures(verified),
      ...conflicts,
    }).toEqual({ recordFailure: [], verify: [], retry: 0, exhausted: 0 });
    expect(
      await suite.prisma.verificationCode.count({
        where: { failedAttempts: 1, verifiedAt: { not: null } },
      }),
    ).toBe(PEOPLE);
  });

  async function issueAcceptedCodes() {
    const now = await suite.prisma.getDatabaseNow();
    const codes = people().map((subjectKey) => ({ id: randomUUID(), subjectKey }));
    await suite.prisma.verificationCode.createMany({
      data: codes.map((code) => ({
        ...code,
        purpose: 'SIGNUP' as const,
        codeHash: 'hmac-sha256:concurrent',
        issuedAt: now,
        codeExpiresAt: new Date(now.getTime() + 600_000),
      })),
    });
    return codes;
  }
});

function people(): string[] {
  return Array.from({ length: PEOPLE }, (_, index) => personKey(`person-${index}`));
}

// Real keys are HMACs, so they spread over the index; readable keys would all land on one page.
function personKey(name: string): string {
  return hashAuthPersistenceDimension('subject', name, DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET);
}

function ipKey(name: string): string {
  return hashAuthPersistenceDimension('request-ip', name, DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET);
}

/** Why each failed request failed, so a slow machine (no free connection in time) is not read as a conflict. */
function failures(results: readonly PromiseSettledResult<unknown>[]): string[] {
  return results.flatMap((result) => (result.status === 'rejected' ? [String(result.reason)] : []));
}

function countBy(values: readonly (string | number)[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) {
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}
