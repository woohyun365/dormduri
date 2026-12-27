import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { legalEffectiveInstant, toLegalKstDate } from '@repo/legal-util';
import {
  EMAIL_SENDER,
  type EmailSender,
} from '#user/auth/adapters/email/email-sender.interface.js';
import { AuthMailDispatcherService } from '#user/auth/mail/auth-mail-dispatcher.service.js';
import { AuthMailOutboxWriter } from '#user/auth/mail/auth-mail-outbox-writer.service.js';
import { AuthMailEnvelopeReader } from '#user/auth/mail/auth-mail-envelope-reader.service.js';
import { LegalRevisionNoticeSweepTask } from '../../../../src/app/lifecycle/adapters/lifecycle-sweep-tasks.adapter.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

interface VersionFixture {
  readonly id: string;
  readonly kind: string;
  readonly noticeClass: 'INITIAL' | 'GENERAL' | 'SIGNIFICANT';
  readonly consentRequired: boolean;
  /** Days from the database day; negative is in the past. */
  readonly effectiveInDays: number;
  /** Hours from the database now; negative is in the past. */
  readonly publishedInHours: number;
}

const NOTICED_VERSION = 'notice-terms-significant';
const NOTICE_SUMMARY = '중대한 변경 요약';

// Only the approved significant terms of service version still in its notice period is due. The general
// version, the significant version already in effect and the version approved in the future are not.
const VERSIONS: readonly VersionFixture[] = [
  {
    id: 'notice-terms-initial',
    kind: 'TERMS_OF_SERVICE',
    noticeClass: 'INITIAL',
    consentRequired: false,
    effectiveInDays: -40,
    publishedInHours: -50 * 24,
  },
  {
    id: NOTICED_VERSION,
    kind: 'TERMS_OF_SERVICE',
    noticeClass: 'SIGNIFICANT',
    consentRequired: true,
    effectiveInDays: 30,
    publishedInHours: -1,
  },
  {
    id: 'notice-privacy-general',
    kind: 'PRIVACY_POLICY',
    noticeClass: 'GENERAL',
    consentRequired: false,
    effectiveInDays: 10,
    publishedInHours: -1,
  },
  {
    id: 'notice-consent-significant-effective',
    kind: 'PERSONAL_DATA_COLLECTION_USE_CONSENT',
    noticeClass: 'SIGNIFICANT',
    consentRequired: true,
    effectiveInDays: 0,
    publishedInHours: -31 * 24,
  },
  {
    id: 'notice-age-significant-future',
    kind: 'AGE_14_OR_ABOVE_NOTICE',
    noticeClass: 'SIGNIFICANT',
    consentRequired: false,
    effectiveInDays: 40,
    publishedInHours: 2,
  },
];

// Six members still in the service, one who withdrew and one synthetic account (Owner check, D-ADB10): the
// withdrawn and the synthetic account get no notice. Five notice mails are sendable per second.
const MEMBERS = [
  'notice-member-1',
  'notice-member-2',
  'notice-member-3',
  'notice-member-4',
  'notice-member-5',
  'notice-member-6',
] as const;
const WITHDRAWN_MEMBER = 'notice-member-withdrawn';
const SYNTHETIC_ACCOUNT = 'notice-synthetic-owner-check';

interface StoredNoticeMail {
  id: string;
  targetUserId: string | null;
  status: string;
  availableAt: Date;
  expiresAt: Date;
}

/**
 * The revision notice sweep against PostgreSQL with the user API role (separated role mode in CI): the due
 * version query, the serializable transaction that writes the outbox rows and the notice row, the notice
 * row primary key, and the dispatcher that sends them through the email sender.
 */
describe('legal revision notice integration', () => {
  const suite = useIntegrationTestSuite('legal_revision_notice');
  let task: LegalRevisionNoticeSweepTask;
  let databaseNow: Date;

  async function withAdmin<T>(work: (client: Client) => Promise<T>): Promise<T> {
    // Published versions, their withdrawal and verification reads use the suite admin connection: no user
    // API runtime role writes published legal versions.
    const client = new Client({ connectionString: suite.databaseSandbox.databaseUrl });
    await client.connect();
    try {
      return await work(client);
    } finally {
      await client.end();
    }
  }

  async function storedNoticeMails(): Promise<StoredNoticeMail[]> {
    return suite.prisma.authMailOutboxEvent.findMany({
      where: { mailKind: 'LEGAL_REVISION_NOTICE' },
      select: { id: true, targetUserId: true, status: true, availableAt: true, expiresAt: true },
      orderBy: { targetUserId: 'asc' },
    });
  }

  async function storedNotices() {
    return withAdmin(async (client) => {
      const result = await client.query<{ legalVersionId: string; recipientCount: number }>(
        `SELECT "legalVersionId", "recipientCount" FROM "LegalRevisionNotice" ORDER BY "legalVersionId"`,
      );
      return result.rows;
    });
  }

  /** Sweeps that wait for the lock of the notice queue. */
  async function waitingNoticeSweeps(): Promise<number> {
    return withAdmin(async (client) => {
      const result = await client.query<{ waiting: number }>(
        `
          SELECT COUNT(*)::int AS "waiting" FROM pg_locks
          WHERE "locktype" = 'advisory' AND NOT "granted"
            AND "classid"::bigint = (hashtext('legal_revision_notice')::bigint & 4294967295)
        `,
      );
      return result.rows[0]!.waiting;
    });
  }

  function effectiveDateOf(version: VersionFixture): string {
    return toLegalKstDate(new Date(databaseNow.getTime() + version.effectiveInDays * DAY_MS));
  }

  async function insertVersion(client: Client, version: VersionFixture): Promise<void> {
    await client.query(
      `
        INSERT INTO "LegalDocumentVersion" (
          "id", "kind", "version", "title", "summaryItems", "sections", "changeSummary",
          "noticeClass", "consentRequired", "effectiveDate", "contentDigest", "publishedAt"
        ) VALUES (
          $1, $2::"LegalDocumentKind", $1, $1, '[]'::jsonb,
          '[{"type":"paragraph","text":"본문"}]'::jsonb, $3,
          $4::"LegalNoticeClass", $5, $6::date, repeat('0', 64),
          $7::timestamptz + make_interval(hours => $8)
        )
      `,
      [
        version.id,
        version.kind,
        NOTICE_SUMMARY,
        version.noticeClass,
        version.consentRequired,
        effectiveDateOf(version),
        databaseNow,
        version.publishedInHours,
      ],
    );
  }

  beforeEach(async () => {
    task = suite.app.get(LegalRevisionNoticeSweepTask);
    databaseNow = await suite.prisma.getDatabaseNow();
    await withAdmin(async (client) => {
      for (const version of VERSIONS) {
        await insertVersion(client, version);
      }
    });
    for (const userId of [...MEMBERS, WITHDRAWN_MEMBER, SYNTHETIC_ACCOUNT]) {
      await suite.prisma.userAccount.create({
        data: {
          id: userId,
          email: `${userId}@kangwon.ac.kr`,
          emailNormalized: `${userId}@kangwon.ac.kr`,
          emailVerifiedAt: databaseNow,
          deletedAt: userId === WITHDRAWN_MEMBER ? databaseNow : null,
          kind: userId === SYNTHETIC_ACCOUNT ? 'SYNTHETIC_OWNER_CHECK' : 'MEMBER',
          passwordCredential: { create: { passwordHash: 'integration-password-hash' } },
          profileBasics: { create: { gender: 'M', campus: 'CHUNCHEON' } },
        },
      });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('승인한 중대 판 하나에 탈퇴하지 않은 회원마다 메일 하나를 넣고 회원 수를 안내 기록에 남긴다', async () => {
    const result = await task.run(databaseNow);

    expect(result).toEqual({ noticedVersions: 1, queuedMails: MEMBERS.length });
    const noticed = VERSIONS.find((version) => version.id === NOTICED_VERSION)!;
    const expiresAt = legalEffectiveInstant(effectiveDateOf(noticed));
    const mails = await storedNoticeMails();
    expect(mails.map((mail) => [mail.targetUserId, mail.status])).toEqual(
      MEMBERS.map((userId) => [userId, 'PENDING']),
    );
    expect(mails.every((mail) => mail.expiresAt.getTime() === expiresAt.getTime())).toBe(true);
    // Five mails a second: the sixth member's mail waits one second.
    expect(mails.map((mail) => mail.availableAt.getTime() - databaseNow.getTime())).toEqual([
      0, 0, 0, 0, 0, 1_000,
    ]);
    expect(await storedNotices()).toEqual([
      { legalVersionId: NOTICED_VERSION, recipientCount: MEMBERS.length },
    ]);

    const rows = await suite.prisma.authMailOutboxEvent.findMany({
      where: { mailKind: 'LEGAL_REVISION_NOTICE', targetUserId: MEMBERS[0] },
    });
    const envelope = suite.app.get(AuthMailEnvelopeReader).decrypt({
      payloadCiphertext: Buffer.from(rows[0]!.payloadCiphertext!),
      payloadIv: Buffer.from(rows[0]!.payloadIv!),
      payloadAuthTag: Buffer.from(rows[0]!.payloadAuthTag!),
      keyVersion: rows[0]!.keyVersion,
    });
    expect(envelope).toEqual({
      schemaVersion: 1,
      mailKind: 'LEGAL_REVISION_NOTICE',
      email: `${MEMBERS[0]}@kangwon.ac.kr`,
      legalVersionId: NOTICED_VERSION,
      documentKind: 'TERMS_OF_SERVICE',
      appliesFrom: effectiveDateOf(noticed),
      changeSummary: NOTICE_SUMMARY,
    });
  });

  it('한 sweep에 걸린 판 둘의 안내 메일도 합쳐 초당 5통씩 처리 가능해진다', async () => {
    await withAdmin((client) =>
      insertVersion(client, {
        id: 'notice-privacy-significant',
        kind: 'PRIVACY_POLICY',
        noticeClass: 'SIGNIFICANT',
        consentRequired: false,
        effectiveInDays: 31,
        publishedInHours: -1,
      }),
    );

    await expect(task.run(databaseNow)).resolves.toEqual({
      noticedVersions: 2,
      queuedMails: MEMBERS.length * 2,
    });
    // The second version's mails start the second after the first version's last mail.
    const offsets = (await storedNoticeMails())
      .map((mail) => mail.availableAt.getTime() - databaseNow.getTime())
      .sort((left, right) => left - right);
    expect(offsets).toEqual([0, 0, 0, 0, 0, 1_000, 2_000, 2_000, 2_000, 2_000, 2_000, 3_000]);
  });

  it('앞 판 메일이 모두 지금 처리 가능해도 다음 판 메일은 그 1초 뒤부터 처리 가능해진다', async () => {
    // Five members: the first version's five mails are all due at the sweep time itself.
    await suite.prisma.userAccount.update({
      where: { id: MEMBERS[5] },
      data: { deletedAt: databaseNow },
    });
    await withAdmin((client) =>
      insertVersion(client, {
        id: 'notice-privacy-significant',
        kind: 'PRIVACY_POLICY',
        noticeClass: 'SIGNIFICANT',
        consentRequired: false,
        effectiveInDays: 31,
        publishedInHours: -1,
      }),
    );

    await expect(task.run(databaseNow)).resolves.toEqual({ noticedVersions: 2, queuedMails: 10 });
    const offsets = (await storedNoticeMails())
      .map((mail) => mail.availableAt.getTime() - databaseNow.getTime())
      .sort((left, right) => left - right);
    expect(offsets).toEqual([0, 0, 0, 0, 0, 1_000, 1_000, 1_000, 1_000, 1_000]);
  });

  it('다시 돌리면 안내 기록이 있는 판에는 아무것도 넣지 않는다', async () => {
    await task.run(databaseNow);

    await expect(task.run(new Date(databaseNow.getTime() + 60_000))).resolves.toEqual({
      noticedVersions: 0,
      queuedMails: 0,
    });
    expect(await storedNoticeMails()).toHaveLength(MEMBERS.length);
    expect(await storedNotices()).toHaveLength(1);
  });

  it('두 sweep이 동시에 돌아도 안내 기록 한 행과 회원마다 메일 하나만 남는다', async () => {
    const results = await Promise.all([task.run(databaseNow), task.run(databaseNow)]);

    expect(results.map((result) => result.noticedVersions).sort()).toEqual([0, 1]);
    expect(results.reduce((sum, result) => sum + result.queuedMails, 0)).toBe(MEMBERS.length);
    expect(await storedNoticeMails()).toHaveLength(MEMBERS.length);
    expect(await storedNotices()).toEqual([
      { legalVersionId: NOTICED_VERSION, recipientCount: MEMBERS.length },
    ]);
  });

  it('뒤에 온 sweep은 앞 sweep이 commit할 때까지 기다리고 한 번만 다시 해 본다', async () => {
    // A conflict cancels the later sweep while the earlier one still writes its commit, so without the wait a slow
    // commit outlasted every retry and the later sweep ended with an error.
    const writer = suite.app.get(AuthMailOutboxWriter);
    const append = writer.appendLegalRevisionNotices.bind(writer);
    let markQueued!: () => void;
    let release!: () => void;
    const queued = new Promise<void>((resolve) => (markQueued = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    const appended = vi
      .spyOn(writer, 'appendLegalRevisionNotices')
      .mockImplementationOnce(async (...input) => {
        const count = await append(...input);
        markQueued();
        await held;
        return count;
      });
    const transactions = vi.spyOn(suite.prisma, '$transaction');

    const earlier = task.run(databaseNow);
    await queued;
    const later = task.run(databaseNow);
    try {
      await vi.waitFor(async () => expect(await waitingNoticeSweeps()).toBe(1), { timeout: 5_000 });
      expect(appended).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }

    await expect(earlier).resolves.toEqual({ noticedVersions: 1, queuedMails: MEMBERS.length });
    await expect(later).resolves.toEqual({ noticedVersions: 0, queuedMails: 0 });
    // One transaction of the earlier sweep, and two of the later: the snapshot of its first is from before the wait.
    expect(transactions).toHaveBeenCalledTimes(3);
    expect(await storedNoticeMails()).toHaveLength(MEMBERS.length);
  });

  it('회원이 없으면 대상 수 0인 안내 기록만 남고 메일 행은 없다', async () => {
    // While Auth is closed the API stage has no member, and its deploy check stops on a mail row made since it closed.
    await suite.prisma.userAccount.updateMany({ data: { deletedAt: databaseNow } });

    await expect(task.run(databaseNow)).resolves.toEqual({ noticedVersions: 1, queuedMails: 0 });
    expect(await suite.prisma.authMailOutboxEvent.count()).toBe(0);
    expect(await storedNotices()).toEqual([{ legalVersionId: NOTICED_VERSION, recipientCount: 0 }]);
  });

  it('철회한 판은 넣지 않는다', async () => {
    await withAdmin((client) =>
      client.query(`UPDATE "LegalDocumentVersion" SET "withdrawnAt" = $2 WHERE "id" = $1`, [
        NOTICED_VERSION,
        databaseNow,
      ]),
    );

    await expect(task.run(databaseNow)).resolves.toEqual({ noticedVersions: 0, queuedMails: 0 });
    expect(await storedNoticeMails()).toEqual([]);
    expect(await storedNotices()).toEqual([]);
  });

  it('dispatcher는 처리 가능 시각이 온 안내 메일을 발송자에 넘기고 철회 뒤 남은 메일은 보내지 않는다', async () => {
    const emailSender = suite.app.get<EmailSender>(EMAIL_SENDER);
    const send = vi.spyOn(emailSender, 'sendLegalRevisionNotice');
    const dispatcher = suite.app.get(AuthMailDispatcherService);
    await task.run(databaseNow);
    const noticed = VERSIONS.find((version) => version.id === NOTICED_VERSION)!;

    // Before the sixth mail's time only the first five go out.
    const first = await dispatcher.dispatchOnce(new Date(databaseNow.getTime() + 500));
    expect(first).toMatchObject({ claimedCount: 5, acceptedCount: 5, supersededCount: 0 });
    expect(send).toHaveBeenCalledTimes(5);
    // Mails of the same second go out in outbox id order, not member order.
    expect(send.mock.calls.map(([input]) => input.email).sort()).toEqual(
      MEMBERS.slice(0, 5).map((userId) => `${userId}@kangwon.ac.kr`),
    );
    for (const [input] of send.mock.calls) {
      expect(input).toMatchObject({
        documentKind: 'TERMS_OF_SERVICE',
        appliesFrom: effectiveDateOf(noticed),
        changeSummary: NOTICE_SUMMARY,
      });
    }

    // Withdrawn before the last mail's turn: it is superseded, not sent.
    await withAdmin((client) =>
      client.query(`UPDATE "LegalDocumentVersion" SET "withdrawnAt" = $2 WHERE "id" = $1`, [
        NOTICED_VERSION,
        new Date(databaseNow.getTime() + 1_000),
      ]),
    );
    const second = await dispatcher.dispatchOnce(new Date(databaseNow.getTime() + 2_000));
    expect(second).toMatchObject({ claimedCount: 1, acceptedCount: 0, supersededCount: 1 });
    expect(send).toHaveBeenCalledTimes(5);
    expect((await storedNoticeMails()).map((mail) => mail.status)).toEqual([
      'ACCEPTED',
      'ACCEPTED',
      'ACCEPTED',
      'ACCEPTED',
      'ACCEPTED',
      'SUPERSEDED',
    ]);
  });

  it('dispatcher는 발송 차례 전에 탈퇴한 회원의 안내 메일을 보내지 않는다', async () => {
    const send = vi.spyOn(suite.app.get<EmailSender>(EMAIL_SENDER), 'sendLegalRevisionNotice');
    const dispatcher = suite.app.get(AuthMailDispatcherService);
    await task.run(databaseNow);
    const leaving = MEMBERS[5];
    await suite.prisma.userAccount.update({
      where: { id: leaving },
      data: { deletedAt: databaseNow },
    });

    const result = await dispatcher.dispatchOnce(new Date(databaseNow.getTime() + 2_000));
    expect(result).toMatchObject({ claimedCount: 6, acceptedCount: 5, supersededCount: 1 });
    expect(send.mock.calls.map(([input]) => input.email).sort()).toEqual(
      MEMBERS.slice(0, 5).map((userId) => `${userId}@kangwon.ac.kr`),
    );
    const mails = await storedNoticeMails();
    expect(mails.find((mail) => mail.targetUserId === leaving)?.status).toBe('SUPERSEDED');
  });
});
