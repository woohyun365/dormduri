import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { toLegalKstDate } from '@repo/legal-util';
import { AccountSessionEndSignal } from '../../../src/auth/sessions/account-session-end-signal.js';
import { AuthSessionRepository } from '../../../src/auth/sessions/auth-session.repository.js';
import { IssueSessionCommand } from '../../../src/auth/sessions/issue-session.command.js';
import type { PrismaService } from '../../../src/platform/database/prisma.service.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createAuthHttpBoundary } from './auth-http-boundary.fixture.js';
import { createSessionHttp } from './session-http.fixture.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const RECONSENT_ID = 'race-terms-reconsent';

// The reconsent gate reads the member's consents and then writes a session. A consent from another device that
// commits between the read and the write must not leave the session behind the gate, and parallel requests of one
// session that all read the gate again must all be answered (authentication AU-R156).
describe('Reconsent gate and a consent that commits in between', () => {
  const suite = useIntegrationTestSuite('auth_reconsent_gate_race');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  async function publishReconsentInEffect() {
    const databaseNow = await suite.prisma.getDatabaseNow();
    const versions = [
      ['race-terms-initial', 'TERMS_OF_SERVICE', 'INITIAL', false, -40],
      ['race-privacy-initial', 'PRIVACY_POLICY', 'INITIAL', false, -40],
      ['race-collection-initial', 'PERSONAL_DATA_COLLECTION_USE_CONSENT', 'INITIAL', false, -40],
      ['race-age-initial', 'AGE_14_OR_ABOVE_NOTICE', 'INITIAL', false, -40],
      [RECONSENT_ID, 'TERMS_OF_SERVICE', 'GENERAL', true, -1],
    ] as const;
    for (const [id, kind, noticeClass, consentRequired, effectiveInDays] of versions) {
      await auth.adminQuery(
        `INSERT INTO "LegalDocumentVersion" (
           "id", "kind", "version", "title", "summaryItems", "sections", "changeSummary",
           "noticeClass", "consentRequired", "effectiveDate", "contentDigest", "publishedAt"
         ) VALUES (
           $1, $2::"LegalDocumentKind", $1, $1, '[]'::jsonb,
           '[{"type":"paragraph","text":"본문"}]'::jsonb, '변경 요약',
           $3::"LegalNoticeClass", $4, $5::date, repeat('0', 64),
           $6::timestamptz - interval '50 days'
         )`,
        [
          id,
          kind,
          noticeClass,
          consentRequired,
          toLegalKstDate(new Date(databaseNow.getTime() + effectiveInDays * DAY_MS)),
          databaseNow,
        ],
      );
    }
  }

  function consent(accessToken: string) {
    return request(sessions.server())
      .post('/api/legal/consents')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ documentVersionIds: [RECONSENT_ID] });
  }

  /**
   * The suite's Prisma service, except that the first read of the member's consents (in or out of a transaction)
   * waits for `between` (a consent from another device) before it returns. Later reads, a retry included, go
   * straight through.
   */
  function prismaPausingAfterConsentRead(between: () => Promise<void>): PrismaService {
    const real = suite.prisma;
    let paused = false;
    const pauseOnce = async () => {
      if (paused) return;
      paused = true;
      await between();
    };
    const pausingRecords = (records: { findMany: (args: unknown) => Promise<unknown> }) => ({
      findMany: async (args: unknown) => {
        const rows = await records.findMany(args);
        await pauseOnce();
        return rows;
      },
    });
    const pausingTx = (tx: object) =>
      new Proxy(tx, {
        get(target, property) {
          const value: unknown = Reflect.get(target, property);
          return property === 'legalAcceptanceRecord'
            ? pausingRecords(value as Parameters<typeof pausingRecords>[0])
            : value;
        },
      });
    return new Proxy(real, {
      get(target, property) {
        if (property === 'runSerializableTransaction') {
          return <T>(operation: (tx: object) => Promise<T>) =>
            target.runSerializableTransaction((tx) => operation(pausingTx(tx)));
        }
        if (property === 'legalAcceptanceRecord') {
          return pausingRecords(
            target.legalAcceptanceRecord as unknown as Parameters<typeof pausingRecords>[0],
          );
        }
        const value: unknown = Reflect.get(target, property);
        return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
      },
    });
  }

  async function storedMark(sessionId: string) {
    return (
      await suite.prisma.authSession.findUniqueOrThrow({
        where: { id: sessionId },
        select: { reconsentRequired: true },
      })
    ).reconsentRequired;
  }

  it('does not write back the mark when the consent commits between the due check read and its write', async () => {
    await publishReconsentInEffect();
    const user = await sessions.createAccount('race-refresh@kangwon.ac.kr');
    const laptop = await sessions.signIn('race-refresh@kangwon.ac.kr');
    const phone = await sessions.signIn('race-refresh@kangwon.ac.kr');
    // The phone's mark is clear and its check time has passed: its next request reads the gate again.
    await auth.adminQuery(
      `UPDATE "AuthSession" SET "reconsentRequired" = false, "reconsentCheckAt" = now() - interval '1 minute'
       WHERE "id" = $1`,
      [phone.sessionId],
    );
    const repository = new AuthSessionRepository(
      prismaPausingAfterConsentRead(async () => {
        await consent(laptop.accessToken).expect(201, { pending: [] });
      }),
      suite.app.get(AccountSessionEndSignal),
    );

    const gate = await repository.refreshReconsentGate(phone.sessionId, user.id);

    expect(gate).toEqual({ reconsentRequired: false, reconsentCheckAt: null });
    expect(await storedMark(phone.sessionId)).toBe(false);
    await request(sessions.server())
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${phone.accessToken}`)
      .expect(200);
  });

  it('does not issue a marked session when the consent commits between the sign-in read and the insert', async () => {
    await publishReconsentInEffect();
    const user = await sessions.createAccount('race-login@kangwon.ac.kr');
    const laptop = await sessions.signIn('race-login@kangwon.ac.kr');
    const issue = new IssueSessionCommand(
      new AuthSessionRepository(
        prismaPausingAfterConsentRead(async () => {
          await consent(laptop.accessToken).expect(201, { pending: [] });
        }),
        suite.app.get(AccountSessionEndSignal),
      ),
    );

    const issued = await issue.execute(user.id, user.email, false, {});

    expect(issued.reconsentRequired).toBe(false);
    expect(await storedMark(issued.sessionId)).toBe(false);
  });

  it('answers every parallel request of a session whose check time just passed', async () => {
    await sessions.createAccount('race-parallel@kangwon.ac.kr');
    const signedIn = await sessions.signIn('race-parallel@kangwon.ac.kr');
    const failures: number[] = [];
    // Each round makes the session due again and sends one page's worth of requests at once: they all read the
    // gate again, and the ones that lose the write to the first must still answer.
    for (let round = 0; round < 5; round += 1) {
      await auth.adminQuery(
        `UPDATE "AuthSession" SET "reconsentCheckAt" = now() - interval '1 minute' WHERE "id" = $1`,
        [signedIn.sessionId],
      );
      const responses = await Promise.all(
        Array.from({ length: 8 }, () =>
          request(sessions.server())
            .get('/api/notifications/unread-count')
            .set('Authorization', `Bearer ${signedIn.accessToken}`),
        ),
      );
      failures.push(
        ...responses.map((response) => response.status).filter((status) => status !== 200),
      );
    }

    expect(failures).toEqual([]);
    expect(await storedMark(signedIn.sessionId)).toBe(false);
  });
});
