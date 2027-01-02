import { randomUUID } from 'node:crypto';
import {
  measureCommandResponseSchema,
  nicknameEnforceResponseSchema,
  type NicknameEnforceRequest,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  reauthenticate,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';
import { reportData, type Participation, type ReportData } from '../support/report-data.js';
import { DueContentDeletions } from '#safety/reports/due-content-deletions.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const WHY = 'why the operator took it back';
const TEMPORARY = /^회원\d{6}$/u;

/**
 * A nickname an operator replaces, confirms and puts back, against real PostgreSQL as `dormduri_backoffice` with the
 * grant table applied (docs/policies/community-safety.md 닉네임 제재 특칙).
 */
describe('backoffice nickname enforcement', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let support: RegisteredOperator;
  let unconfirmed: RegisteredOperator;
  let withoutRole: RegisteredOperator;
  let openSeason: string;
  let endedSeason: string;
  let count = 0;

  const post = (path: string, body: object, operator = support) =>
    test.http.post(path).set(bearer(operator.token)).send(body);
  const send = (
    userId: string,
    expectedNickname: string,
    more: Partial<NicknameEnforceRequest> = {},
    operator = support,
  ) =>
    post(
      `/users/${userId}/nickname/enforce`,
      { expectedNickname, reason: 'REPORT_REVIEW', category: 'HATE_OR_DISCRIMINATION', ...more },
      operator,
    );
  const enforce = async (userId: string, expectedNickname: string) => {
    const response = await send(userId, expectedNickname);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return nicknameEnforceResponseSchema.parse(response.body);
  };
  const restore = async (measureId: string) => {
    const response = await post(`/content-measures/${measureId}/restore`, { reason: WHY });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return measureCommandResponseSchema.parse(response.body);
  };
  const nameOf = async (userId: string) =>
    (await data.db.userDisplayIdentity.findUniqueOrThrow({ where: { userId } })).nickname;
  const rename = (userId: string, nickname: string) =>
    data.db.userDisplayIdentity.update({
      where: { userId },
      data: {
        nickname,
        nicknameNormalized: nickname.toLowerCase(),
        nicknameChangedAt: new Date(),
      },
    });
  /** A member with a nickname nobody else has, which was changed today. */
  const named = async (nickname = `Named${(count += 1)}`) => {
    const userId = await data.member();
    await data.db.userDisplayIdentity.create({
      data: {
        userId,
        nickname,
        nicknameNormalized: nickname.toLowerCase(),
        nicknameChangedAt: new Date(),
      },
    });
    return { userId, nickname };
  };
  /** The member in a season, with a registration snapshot and an entry in the match history of another member. */
  const inSeason = async (userId: string, seasonId: string, nickname: string) => {
    const target = await data.participant(userId, seasonId);
    const other = await data.participant(await data.member(), seasonId);
    const snapshot = {
      nicknameSnapshot: nickname,
      nicknameNormalizedSnapshot: nickname.toLowerCase(),
    };
    await data.db.seasonParticipantProfile.update({
      where: { participantId: target.participantId },
      data: snapshot,
    });
    await data.db.seasonParticipantProfileHistory.create({
      data: {
        participantId: target.participantId,
        seasonId,
        ...snapshot,
        intro: '',
        source: 'SEASON_REGISTRATION',
      },
    });
    await data.db.seasonMatchHistoryEntry.create({
      data: {
        seasonId,
        viewerParticipantId: other.participantId,
        counterpartParticipantId: target.participantId,
        pairKey: [target.participantId, other.participantId].sort().join(':'),
        entryType: 'MATCH',
        entryResult: 'MATCHED_SUCCESS',
        viewerRequested: true,
        counterpartNicknameSnapshot: nickname,
        finalizedAt: new Date(),
      },
    });
    return target;
  };
  /** The nickname in each copy of a season: the profile, the registration snapshot, the match history. */
  const copies = async ({ participantId }: Participation) => [
    (await data.db.seasonParticipantProfile.findUniqueOrThrow({ where: { participantId } }))
      .nicknameSnapshot,
    (await data.db.seasonParticipantProfileHistory.findFirstOrThrow({ where: { participantId } }))
      .nicknameSnapshot,
    (
      await data.db.seasonMatchHistoryEntry.findFirstOrThrow({
        where: { counterpartParticipantId: participantId },
      })
    ).counterpartNicknameSnapshot,
  ];
  const written = async (userId: string) => ({
    measures: await data.db.contentMeasure.count({ where: { targetUserId: userId } }),
    changes: await data.db.userDisplayIdentityNicknameChangeEvent.count({ where: { userId } }),
    accountChanges: await data.db.accountChangeEvent.count({ where: { userId } }),
    notices: await data.db.userNotification.count({ where: { recipientUserId: userId } }),
    audits: await data.db.adminAuditEvent.count({ where: { targetId: userId } }),
  });
  const NOTHING = { measures: 0, changes: 0, accountChanges: 0, notices: 0, audits: 0 };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_nickname_enforcement');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    unconfirmed = await inviteOperator(test, owner, 'second@backoffice.test');
    withoutRole = await inviteOperator(test, owner, 'third@backoffice.test');
    for (const { accountId } of [support, unconfirmed]) {
      await data.db.adminRoleAssignment.create({
        data: { id: randomUUID(), accountId, role: 'SUPPORT_OPERATOR' },
      });
    }
    await reauthenticate(test, support);
    await reauthenticate(test, withoutRole);
    await data.db.adminSession.updateMany({
      where: { accountId: unconfirmed.accountId },
      data: { reauthenticatedAt: null },
    });
    openSeason = await data.season();
    endedSeason = await data.season(-2);
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  it('needs the permission and a passkey, and writes nothing without them', async () => {
    const { userId, nickname } = await named();

    const refused = await send(userId, nickname, {}, unconfirmed);
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).toContain('reauthentication_required');
    await send(userId, nickname, {}, withoutRole).expect(403);

    expect(await nameOf(userId)).toBe(nickname);
    expect(await written(userId)).toEqual(NOTHING);
  });

  it('replaces the nickname everywhere it is shown, on the day the member changed it and in a season that runs', async () => {
    const { userId, nickname } = await named();
    const open = await inSeason(userId, openSeason, nickname);
    const ended = await inSeason(userId, endedSeason, nickname);
    const earlier = await inSeason(userId, await data.season(-300), 'EarlierName');
    const item = await data.db.nicknameReviewItem.create({
      data: { userId, detectedAt: new Date() },
    });

    const { temporaryNickname, contentMeasureId } = await enforce(userId, nickname);

    expect(temporaryNickname).toMatch(TEMPORARY);
    expect(
      await data.db.userDisplayIdentity.findUniqueOrThrow({ where: { userId } }),
    ).toMatchObject({ nickname: temporaryNickname, nicknameChangedAt: null });
    expect(await copies(open)).toEqual(Array(3).fill(temporaryNickname));
    expect(await copies(ended)).toEqual(Array(3).fill(temporaryNickname));
    // A season the member took part in under another nickname keeps it.
    expect(await copies(earlier)).toEqual(Array(3).fill('EarlierName'));

    const audit = await data.db.adminAuditEvent.findFirstOrThrow({ where: { targetId: userId } });
    expect(audit).toMatchObject({
      action: 'USER_NICKNAME_ENFORCE',
      targetType: 'USER_ACCOUNT',
      metadata: { reason: 'REPORT_REVIEW', category: 'HATE_OR_DISCRIMINATION' },
    });
    const change = await data.db.userDisplayIdentityNicknameChangeEvent.findFirstOrThrow({
      where: { userId },
    });
    expect(change).toMatchObject({
      source: 'POLICY_ENFORCEMENT',
      reason: 'REPORT_REVIEW',
      actorType: 'ADMIN',
      actorId: null,
      operatorAuditEventId: audit.id,
      contentMeasureId,
      previousNickname: nickname,
      nextNickname: temporaryNickname,
      seasonProfileSnapshotUpdated: true,
    });
    const measure = await data.db.contentMeasure.findUniqueOrThrow({
      where: { id: contentMeasureId },
    });
    expect(measure).toMatchObject({
      targetUserId: userId,
      targetType: 'NICKNAME',
      targetId: change.id,
      seasonId: openSeason,
      reportCaseId: null,
      reason: 'HATE_OR_DISCRIMINATION',
      status: 'HIDDEN',
      operatorAuditEventId: audit.id,
      deletionDueAt: new Date(measure.hiddenAt.getTime() + 30 * DAY_MS),
    });
    expect(
      await data.db.accountChangeEvent.findMany({ where: { userId }, select: { type: true } }),
    ).toEqual([{ type: 'NICKNAME_ENFORCED' }]);
    expect(
      await data.db.nicknameReviewItem.findUniqueOrThrow({ where: { id: item.id } }),
    ).toMatchObject({ status: 'ENFORCED', operatorAuditEventId: audit.id });

    const notices = await data.db.userNotification.findMany({
      where: { recipientUserId: userId },
      include: { mailOutboxEvent: true },
    });
    expect(notices).toMatchObject([
      {
        kind: 'NICKNAME_ENFORCED',
        targetId: `content-measure.${contentMeasureId}`,
        payload: { reason: 'HATE_OR_DISCRIMINATION' },
        mailOutboxEvent: null,
      },
    ]);
    expect(JSON.stringify([audit, notices])).not.toContain(nickname);
  });

  it('refuses a nickname that changed since, a temporary one and an account it cannot act on', async () => {
    const { userId, nickname } = await named();
    await send(userId, 'AnotherName').expect(409);
    expect(await written(userId)).toEqual(NOTHING);

    const { temporaryNickname } = await enforce(userId, nickname);
    const before = await written(userId);
    await send(userId, nickname).expect(409);
    await send(userId, temporaryNickname).expect(409);
    expect(await nameOf(userId)).toBe(temporaryNickname);
    expect(await written(userId)).toEqual(before);

    const gone = await named();
    await data.db.userAccount.update({
      where: { id: gone.userId },
      data: { deletedAt: new Date() },
    });
    await send(gone.userId, gone.nickname).expect(409);
    await send(randomUUID(), nickname).expect(404);
    expect(await written(gone.userId)).toEqual(NOTHING);
  });

  it('replaces it once when the same request comes twice at once', async () => {
    const { userId, nickname } = await named();

    const answers = await Promise.all([send(userId, nickname), send(userId, nickname)]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await written(userId)).toEqual({
      measures: 1,
      changes: 1,
      accountChanges: 1,
      notices: 1,
      audits: 1,
    });
  });

  it('puts the original back in every season and lets the member change it again', async () => {
    const { userId, nickname } = await named();
    const open = await inSeason(userId, openSeason, nickname);
    const { contentMeasureId } = await enforce(userId, nickname);

    const answer = await restore(contentMeasureId);

    expect(answer.nicknameRestore).toBe('RESTORED');
    expect(answer.measures.find(({ id }) => id === contentMeasureId)).toMatchObject({
      state: 'RESTORED',
    });
    expect(
      await data.db.userDisplayIdentity.findUniqueOrThrow({ where: { userId } }),
    ).toMatchObject({ nickname, nicknameChangedAt: null });
    expect(await copies(open)).toEqual(Array(3).fill(nickname));
    expect(await written(userId)).toMatchObject({ changes: 2, accountChanges: 2 });
    expect(
      await data.db.userNotification.findFirstOrThrow({
        where: { recipientUserId: userId, kind: 'NICKNAME_RESTORED' },
      }),
    ).toMatchObject({ payload: { nickname: 'RESTORED' } });
    await post(`/content-measures/${contentMeasureId}/restore`, { reason: WHY }).expect(409);

    // The restored nickname is one the operator may judge again.
    await enforce(userId, nickname);
  });

  it('keeps the nickname the member chose meanwhile, and puts the seasons back', async () => {
    const { userId, nickname } = await named();
    const open = await inSeason(userId, openSeason, nickname);
    const { contentMeasureId } = await enforce(userId, nickname);
    await rename(userId, 'ChosenSince');

    expect((await restore(contentMeasureId)).nicknameRestore).toBe('KEPT_MEMBER_CHOICE');

    expect(await nameOf(userId)).toBe('ChosenSince');
    expect(await copies(open)).toEqual(Array(3).fill(nickname));
    expect(await written(userId)).toMatchObject({ changes: 1, accountChanges: 1, notices: 2 });
  });

  it('keeps the temporary nickname while another member uses the original, but in an ended season', async () => {
    const { userId, nickname } = await named();
    const open = await inSeason(userId, openSeason, nickname);
    const ended = await inSeason(userId, endedSeason, nickname);
    const { contentMeasureId, temporaryNickname } = await enforce(userId, nickname);
    await named(nickname);

    expect((await restore(contentMeasureId)).nicknameRestore).toBe('KEPT_ORIGINAL_TAKEN');

    expect(await nameOf(userId)).toBe(temporaryNickname);
    expect(await copies(open)).toEqual(Array(3).fill(temporaryNickname));
    expect(await copies(ended)).toEqual(Array(3).fill(nickname));
  });

  it('leaves the copies of another member who had the nickname in the same ended season', async () => {
    const { userId, nickname } = await named();
    const target = await inSeason(userId, endedSeason, nickname);
    const former = await inSeason(await data.member(), endedSeason, nickname);
    const elsewhere = await inSeason(userId, await data.season(-300), nickname);

    const { contentMeasureId, temporaryNickname } = await enforce(userId, nickname);
    expect(await copies(target)).toEqual(Array(3).fill(temporaryNickname));
    expect(await copies(former)).toEqual(Array(3).fill(nickname));

    await named(nickname);
    expect((await restore(contentMeasureId)).nicknameRestore).toBe('KEPT_ORIGINAL_TAKEN');

    // Put back there, the season would show two members with one nickname.
    expect(await copies(target)).toEqual(Array(3).fill(temporaryNickname));
    expect(await copies(former)).toEqual(Array(3).fill(nickname));
    expect(await copies(elsewhere)).toEqual(Array(3).fill(nickname));
  });

  it('changes nothing when the notification cannot be written', async () => {
    const { userId, nickname } = await named();
    const open = await inSeason(userId, openSeason, nickname);
    const item = await data.db.nicknameReviewItem.create({
      data: { userId, detectedAt: new Date() },
    });
    await sandbox.admin.query(
      `CREATE FUNCTION ${sandbox.table('refuse_insert')}() RETURNS trigger LANGUAGE plpgsql
         AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
    );
    await sandbox.admin.query(
      `CREATE TRIGGER "refuse_insert" BEFORE INSERT ON ${sandbox.table('UserNotification')}
       FOR EACH ROW EXECUTE FUNCTION ${sandbox.table('refuse_insert')}()`,
    );
    try {
      await send(userId, nickname).expect(500);
    } finally {
      await sandbox.admin.query(`DROP FUNCTION ${sandbox.table('refuse_insert')}() CASCADE`);
    }

    expect(await nameOf(userId)).toBe(nickname);
    expect(await copies(open)).toEqual(Array(3).fill(nickname));
    expect(await written(userId)).toEqual(NOTHING);
    expect(
      await data.db.nicknameReviewItem.findUniqueOrThrow({ where: { id: item.id } }),
    ).toMatchObject({ status: 'OPEN' });
  });

  it('confirms it by itself when the appeal period ends, and changes no nickname', async () => {
    const { userId, nickname } = await named();
    const { contentMeasureId, temporaryNickname } = await enforce(userId, nickname);
    await data.db.contentMeasure.update({
      where: { id: contentMeasureId },
      data: {
        hiddenAt: new Date(Date.now() - 31 * DAY_MS),
        deletionDueAt: new Date(Date.now() - DAY_MS),
      },
    });

    await test.app.get(DueContentDeletions).runOnce();

    expect(
      await data.db.contentMeasure.findUniqueOrThrow({ where: { id: contentMeasureId } }),
    ).toMatchObject({ status: 'DELETED' });
    expect(await nameOf(userId)).toBe(temporaryNickname);
    await post(`/content-measures/${contentMeasureId}/restore`, { reason: WHY }).expect(409);
  });

  it('closes the measure of a member who has withdrawn since, and changes no nickname', async () => {
    const { userId, nickname } = await named();
    const { contentMeasureId, temporaryNickname } = await enforce(userId, nickname);
    await data.db.userAccount.update({ where: { id: userId }, data: { deletedAt: new Date() } });

    expect((await restore(contentMeasureId)).nicknameRestore).toBeNull();

    expect(await nameOf(userId)).toBe(temporaryNickname);
    expect(await written(userId)).toMatchObject({ changes: 1, notices: 1 });
    // The user API decides again how long it keeps the records of the member.
    const settlements = await data.db.safetyRetentionRequest.findMany({
      where: { targetUserId: userId },
      select: { kind: true },
    });
    expect(settlements.map(({ kind }) => kind).sort()).toEqual(['BLOCK_SETTLE', 'HOLD_RELEASE']);
  });
});
