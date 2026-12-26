import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { legalEffectiveInstant, toLegalKstDate } from '@repo/legal-util';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { createAuthHttpBoundary } from './auth-http-boundary.fixture.js';
import { createSessionHttp, SESSION_PASSWORD, type SignedIn } from './session-http.fixture.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

interface VersionFixture {
  readonly id: string;
  readonly kind: string;
  readonly noticeClass: 'INITIAL' | 'GENERAL';
  readonly consentRequired: boolean;
  /** Days from today (KST) to the effective date; negative is in effect. */
  readonly effectiveInDays: number;
}

const FIRST_PUBLICATIONS: readonly VersionFixture[] = [
  'TERMS_OF_SERVICE',
  'PRIVACY_POLICY',
  'PERSONAL_DATA_COLLECTION_USE_CONSENT',
  'AGE_14_OR_ABOVE_NOTICE',
].map((kind) => ({
  id: `gate-${kind.toLowerCase()}-initial`,
  kind,
  noticeClass: 'INITIAL',
  consentRequired: false,
  effectiveInDays: -40,
}));

const TERMS_INITIAL_ID = 'gate-terms_of_service-initial';
const TERMS_RECONSENT_ID = 'gate-terms-reconsent';

// The reconsent gate (authentication AU-R156) through the HTTP routes: sign-in and renewal store it on the
// session, the request guard refuses everything outside the allowed routes, and consent releases every session.
describe('Reconsent gate HTTP boundaries', () => {
  const suite = useIntegrationTestSuite('auth_reconsent_gate');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  async function publish(versions: readonly VersionFixture[]) {
    const databaseNow = await suite.prisma.getDatabaseNow();
    for (const version of versions) {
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
          version.id,
          version.kind,
          version.noticeClass,
          version.consentRequired,
          toLegalKstDate(new Date(databaseNow.getTime() + version.effectiveInDays * DAY_MS)),
          databaseNow,
        ],
      );
    }
  }

  /** A member who agreed at signup to the first terms of service. */
  async function createMember(email: string) {
    const user = await sessions.createAccount(email);
    await suite.prisma.legalAcceptanceRecord.create({
      data: {
        userId: user.id,
        documentVersionId: TERMS_INITIAL_ID,
        kind: 'TERMS_OF_SERVICE',
        action: 'AGREE',
        source: 'SIGNUP',
      },
    });
    return user;
  }

  function serviceRequest(accessToken: string) {
    return request(sessions.server())
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${accessToken}`);
  }

  function pendingConsents(accessToken: string) {
    return request(sessions.server())
      .get('/api/legal/consents/pending')
      .set('Authorization', `Bearer ${accessToken}`);
  }

  function consent(accessToken: string, documentVersionIds: string[]) {
    return request(sessions.server())
      .post('/api/legal/consents')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ documentVersionIds });
  }

  async function sessionView(accessToken: string) {
    return (await sessions.currentSession(accessToken).expect(200)).body as {
      authenticated: boolean;
      reconsentRequired?: true;
    };
  }

  function expectRefused(response: request.Response) {
    expect(response.status, JSON.stringify(response.body)).toBe(403);
    expect(response.body).toMatchObject({ code: 'AUTH_RECONSENT_REQUIRED' });
  }

  it('holds a member behind the gate after a reconsent version takes effect and releases every session on consent', async () => {
    await publish([
      ...FIRST_PUBLICATIONS,
      {
        id: TERMS_RECONSENT_ID,
        kind: 'TERMS_OF_SERVICE',
        noticeClass: 'GENERAL',
        consentRequired: true,
        effectiveInDays: -1,
      },
    ]);
    await createMember('gate-member@kangwon.ac.kr');

    const login = await sessions.login('gate-member@kangwon.ac.kr').expect(200);
    expect(login.body).toMatchObject({ success: true, reconsentRequired: true });
    const laptop = login.body as SignedIn;
    const phone = await sessions.signIn('gate-member@kangwon.ac.kr');

    expect(await sessionView(laptop.accessToken)).toMatchObject({
      authenticated: true,
      reconsentRequired: true,
    });
    expectRefused(await serviceRequest(laptop.accessToken));
    expectRefused(await serviceRequest(phone.accessToken));
    const pending = await pendingConsents(laptop.accessToken).expect(200);
    expect(pending.body).toMatchObject({
      pending: [{ kind: 'TERMS_OF_SERVICE', document: { id: TERMS_RECONSENT_ID } }],
    });

    await consent(laptop.accessToken, [TERMS_RECONSENT_ID]).expect(201, { pending: [] });

    await serviceRequest(laptop.accessToken).expect(200);
    await serviceRequest(phone.accessToken).expect(200);
    // A member who owes nothing gets the session response without the field, as before the gate.
    expect(await sessionView(laptop.accessToken)).not.toHaveProperty('reconsentRequired');
    expect(
      await suite.prisma.legalAcceptanceRecord.findMany({
        where: { documentVersionId: TERMS_RECONSENT_ID },
        select: { action: true, source: true },
      }),
    ).toEqual([{ action: 'AGREE', source: 'RECONSENT' }]);
  });

  it('lets a member who has not consented reach only the session, sign-out, reconsent and deletion routes', async () => {
    await publish([
      ...FIRST_PUBLICATIONS,
      {
        id: TERMS_RECONSENT_ID,
        kind: 'TERMS_OF_SERVICE',
        noticeClass: 'GENERAL',
        consentRequired: true,
        effectiveInDays: -1,
      },
    ]);
    const member = await createMember('gate-wait@kangwon.ac.kr');
    const other = await sessions.signIn('gate-wait@kangwon.ac.kr');
    const signedIn = await sessions.signIn('gate-wait@kangwon.ac.kr');
    const passwordHash = member.passwordCredential?.passwordHash;

    // Refused: service routes, the device list and the password change, with nothing changed.
    expectRefused(await serviceRequest(signedIn.accessToken));
    expectRefused(await sessions.listSessions(signedIn.accessToken));
    expectRefused(await sessions.revokeSession(signedIn.accessToken, other.sessionId));
    expectRefused(
      await request(sessions.server())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${signedIn.accessToken}`)
        .send({ currentPassword: SESSION_PASSWORD, newPassword: 'Changed13579' }),
    );
    expect(await sessions.sessionState(other.accessToken)).toBe('authenticated');
    expect(
      (
        await suite.prisma.userPasswordCredential.findUniqueOrThrow({
          where: { userId: member.id },
        })
      ).passwordHash,
    ).toBe(passwordHash);

    // Allowed: reading the session and the pending consents, renewal (public), account deletion and logout.
    expect(await sessionView(signedIn.accessToken)).toMatchObject({ reconsentRequired: true });
    await pendingConsents(signedIn.accessToken).expect(200);
    const renewed = (await sessions.renew(signedIn.renewalToken).expect(200)).body as SignedIn;
    expect(await sessionView(renewed.accessToken)).toMatchObject({ reconsentRequired: true });
    expectRefused(await serviceRequest(renewed.accessToken));
    const deletion = await request(sessions.server())
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${renewed.accessToken}`)
      .send({ password: 'Wrong13579' });
    // The deletion route itself answers: the wrong password is its own refusal, not the gate's.
    expect(deletion.status).toBe(400);
    expect(deletion.body).toMatchObject({ code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' });
    await sessions.logout(renewed.accessToken, renewed.renewalToken).expect(200, { success: true });
    expect(await sessions.sessionState(renewed.accessToken)).toBe('SESSION_REVOKED');
  });

  it('passes an account without consent records when no reconsent version has taken effect', async () => {
    await publish([
      ...FIRST_PUBLICATIONS,
      // Approved but not in effect yet: it does not hold anyone back today.
      {
        id: TERMS_RECONSENT_ID,
        kind: 'TERMS_OF_SERVICE',
        noticeClass: 'GENERAL',
        consentRequired: true,
        effectiveInDays: 8,
      },
    ]);
    await sessions.createAccount('no-records-open@kangwon.ac.kr');

    const login = await sessions.login('no-records-open@kangwon.ac.kr').expect(200);

    expect(login.body).toMatchObject({ success: true });
    expect(login.body).not.toHaveProperty('reconsentRequired');
    await serviceRequest((login.body as SignedIn).accessToken).expect(200);
  });

  it('holds an account without consent records once any reconsent version took effect, even under a later version that does not ask', async () => {
    await publish([
      ...FIRST_PUBLICATIONS,
      {
        id: TERMS_RECONSENT_ID,
        kind: 'TERMS_OF_SERVICE',
        noticeClass: 'GENERAL',
        consentRequired: true,
        effectiveInDays: -10,
      },
      {
        id: 'gate-terms-later',
        kind: 'TERMS_OF_SERVICE',
        noticeClass: 'GENERAL',
        consentRequired: false,
        effectiveInDays: -1,
      },
    ]);
    await sessions.createAccount('no-records-held@kangwon.ac.kr');

    const login = await sessions.login('no-records-held@kangwon.ac.kr').expect(200);
    expect(login.body).toMatchObject({ success: true, reconsentRequired: true });
    const signedIn = login.body as SignedIn;
    expectRefused(await serviceRequest(signedIn.accessToken));
    // The member consents to the version in effect, which covers the one that asked.
    const pending = await pendingConsents(signedIn.accessToken).expect(200);
    expect(pending.body).toMatchObject({
      pending: [{ kind: 'TERMS_OF_SERVICE', document: { id: 'gate-terms-later' } }],
    });

    await consent(signedIn.accessToken, ['gate-terms-later']).expect(201, { pending: [] });
    await serviceRequest(signedIn.accessToken).expect(200);
  });

  it('holds a session renewed just before a reconsent version takes effect from its first request after that time', async () => {
    await publish([
      ...FIRST_PUBLICATIONS,
      {
        id: TERMS_RECONSENT_ID,
        kind: 'TERMS_OF_SERVICE',
        noticeClass: 'GENERAL',
        consentRequired: true,
        effectiveInDays: 1,
      },
    ]);
    await createMember('gate-boundary@kangwon.ac.kr');
    const signedIn = await sessions.signIn('gate-boundary@kangwon.ac.kr');
    const renewed = (await sessions.renew(signedIn.renewalToken).expect(200)).body as SignedIn;
    await serviceRequest(renewed.accessToken).expect(200);

    const version = await suite.prisma.legalDocumentVersion.findUniqueOrThrow({
      where: { id: TERMS_RECONSENT_ID },
    });
    const effectiveAt = legalEffectiveInstant(version.effectiveDate.toISOString().slice(0, 10));
    const stored = await suite.prisma.authSession.findUniqueOrThrow({
      where: { id: signedIn.sessionId },
    });
    expect(stored).toMatchObject({ reconsentRequired: false, reconsentCheckAt: effectiveAt });

    // A day passes on the database clock: the version takes effect and the stored check time is behind us.
    // The access token from the renewal is still valid; nothing renews in between.
    await auth.adminQuery(
      `UPDATE "LegalDocumentVersion" SET "effectiveDate" = "effectiveDate" - 1 WHERE "id" = $1`,
      [TERMS_RECONSENT_ID],
    );
    await auth.adminQuery(
      `UPDATE "AuthSession" SET "reconsentCheckAt" = "reconsentCheckAt" - interval '1 day' WHERE "id" = $1`,
      [signedIn.sessionId],
    );

    expectRefused(await serviceRequest(renewed.accessToken));
    expect(
      await suite.prisma.authSession.findUniqueOrThrow({ where: { id: signedIn.sessionId } }),
    ).toMatchObject({ reconsentRequired: true, reconsentCheckAt: null });
  });

  // Unattended synthetic accounts (deploy smoke and cron) pass the gate so a reconsent version does not fail them;
  // the Owner check account stays behind it and consents like a member (catalog VO-15 node B part, D-AEV5).
  const SYNTHETIC_KINDS = [
    { kind: 'SYNTHETIC_UNATTENDED', held: false },
    { kind: 'SYNTHETIC_OWNER_CHECK', held: true },
  ] as const;

  async function createSynthetic(email: string, kind: (typeof SYNTHETIC_KINDS)[number]['kind']) {
    const account = await createMember(email);
    const updated = await auth.adminQuery(
      `UPDATE "UserAccount" SET "kind" = $2::"UserAccountKind" WHERE "id" = $1`,
      [account.id, kind],
    );
    expect(updated).toBe(1);
    return account;
  }

  async function expectHeld(accessToken: string, held: boolean) {
    expect(Object.hasOwn(await sessionView(accessToken), 'reconsentRequired')).toBe(held);
    const listed = await sessions.listSessions(accessToken);
    if (held) {
      expectRefused(listed);
    } else {
      expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    }
  }

  it.each(SYNTHETIC_KINDS)(
    'judges a $kind account by its kind at sign-in and renewal and records its sign-in',
    async ({ kind, held }) => {
      await publish([
        ...FIRST_PUBLICATIONS,
        {
          id: TERMS_RECONSENT_ID,
          kind: 'TERMS_OF_SERVICE',
          noticeClass: 'GENERAL',
          consentRequired: true,
          effectiveInDays: -1,
        },
      ]);
      const email = `gate-${kind.toLowerCase().replaceAll('_', '-')}@kangwon.ac.kr`;
      const account = await createSynthetic(email, kind);

      const login = await sessions.login(email).expect(200);
      expect(login.body).toMatchObject({ success: true });
      expect(Object.hasOwn(login.body as object, 'reconsentRequired')).toBe(held);
      const signedIn = login.body as SignedIn;
      await expectHeld(signedIn.accessToken, held);
      const renewed = (await sessions.renew(signedIn.renewalToken).expect(200)).body as SignedIn;
      await expectHeld(renewed.accessToken, held);

      // Security monitoring keeps synthetic accounts: their sign-in is recorded as a member's is.
      expect(
        await suite.prisma.authSecurityEvent.count({
          where: { type: 'LOGIN_SUCCESS', actorUserId: account.id, targetUserId: account.id },
        }),
      ).toBe(1);
    },
  );

  it.each(SYNTHETIC_KINDS)(
    'judges a $kind session by its kind when a reconsent version takes effect after sign-in',
    async ({ kind, held }) => {
      await publish([
        ...FIRST_PUBLICATIONS,
        {
          id: TERMS_RECONSENT_ID,
          kind: 'TERMS_OF_SERVICE',
          noticeClass: 'GENERAL',
          consentRequired: true,
          effectiveInDays: 1,
        },
      ]);
      const email = `gate-later-${kind.toLowerCase().replaceAll('_', '-')}@kangwon.ac.kr`;
      await createSynthetic(email, kind);
      const signedIn = await sessions.signIn(email);
      await expectHeld(signedIn.accessToken, false);

      // A day passes on the database clock, as in the member case above. An unattended session stored no check
      // time at sign-in, so it gets a passed one too: the guard then reads the gate again for both kinds.
      await auth.adminQuery(
        `UPDATE "LegalDocumentVersion" SET "effectiveDate" = "effectiveDate" - 1 WHERE "id" = $1`,
        [TERMS_RECONSENT_ID],
      );
      await auth.adminQuery(
        `UPDATE "AuthSession" SET "reconsentCheckAt" = COALESCE("reconsentCheckAt", now()) - interval '1 day'
         WHERE "id" = $1`,
        [signedIn.sessionId],
      );

      await expectHeld(signedIn.accessToken, held);
      // The read again stored its gate, which leaves no later check time.
      expect(
        await suite.prisma.authSession.findUniqueOrThrow({ where: { id: signedIn.sessionId } }),
      ).toMatchObject({ reconsentRequired: held, reconsentCheckAt: null });
    },
  );
});
