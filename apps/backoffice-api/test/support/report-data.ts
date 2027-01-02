import { randomUUID } from 'node:crypto';
import type { Prisma } from '@repo/database/client';
import { BackofficePrismaClient } from '#platform/database/backoffice-prisma.js';
import { adminDatabaseUrl, type IntegrationSandbox } from './integration-database.js';

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;

export interface Participation {
  readonly userId: string;
  readonly participantId: string;
}

/** Members, their season and what they wrote, in one suite schema. The schema owner writes and reads them. */
export function reportData(sandbox: IntegrationSandbox) {
  const url = new URL(adminDatabaseUrl());
  url.searchParams.set('schema', sandbox.schema);
  const db = new BackofficePrismaClient({
    url: url.toString(),
    poolMax: 2,
    applicationName: 'backoffice-report-fixtures',
  });
  const firstYear = 2000;
  let year = firstYear;

  const pair = (first: string, second: string) => {
    const [min, max] = [first, second].sort() as [string, string];
    return { pairKey: `${min}:${max}`, min, max };
  };

  return {
    db,
    hoursAgo: (hours: number) => new Date(Date.now() - hours * HOUR_MS),
    /** A season whose last day is `endsInDays` from today. */
    async season(endsInDays = 60): Promise<string> {
      year += 1;
      await db.campusMaster.upsert({
        where: { code: 'CHUNCHEON' },
        create: { code: 'CHUNCHEON', nameKo: '춘천캠퍼스', isOperated: true },
        update: {},
      });
      const day = (days: number) => new Date(new Date().setUTCHours(0, 0, 0, 0) + days * DAY_MS);
      const { id } = await db.season.create({
        data: {
          id: randomUUID(),
          academicYear: year,
          semester: 1,
          name: `${year}-1`,
          // A campus starts preparing one season a day.
          preparationStartDate: day(-120 - (year - firstYear)),
          matchingStartDate: day(-90),
          seasonEndDate: day(endsInDays),
        },
      });
      return id;
    },
    async member(data: Partial<Prisma.UserAccountUncheckedCreateInput> = {}): Promise<string> {
      const id = randomUUID();
      const email = `${id}@school.test`;
      await db.userAccount.create({ data: { id, email, emailNormalized: email, ...data } });
      return id;
    },
    async participant(userId: string, seasonId: string, intro = ''): Promise<Participation> {
      const participantId = randomUUID();
      await db.seasonParticipant.create({
        data: {
          id: participantId,
          seasonId,
          userId,
          participantStatus: 'ACTIVE',
          campusCodeSnapshot: 'CHUNCHEON',
          genderSnapshot: 'M',
          profile: {
            create: {
              nicknameSnapshot: '신고대상',
              nicknameNormalizedSnapshot: participantId,
              intro,
            },
          },
        },
      });
      return { userId, participantId };
    },
    async introCopy(participantId: string, seasonId: string, intro: string): Promise<string> {
      const { id } = await db.seasonParticipantProfileHistory.create({
        data: {
          participantId,
          seasonId,
          nicknameSnapshot: '신고대상',
          nicknameNormalizedSnapshot: participantId,
          intro,
          source: 'SEASON_REGISTRATION',
        },
      });
      return id;
    },
    /** The restricted store's copy of a registration snapshot, without its content. */
    vaultObject(historyId: string) {
      return db.retainedVaultObject.create({
        data: {
          target: 'SEASON_PROFILE_HISTORY',
          sourceTable: 'SeasonParticipantProfileHistory',
          sourceId: historyId,
          subjectRole: 'PARTICIPANT',
          payloadSchemaVersion: 1,
          keyPurpose: 'SEASON_PROFILE_HISTORY',
          aad: historyId,
        },
        select: { id: true },
      });
    },
    async matchRequest(
      seasonId: string,
      requester: Participation,
      receiver: Participation,
      note: string,
    ): Promise<string> {
      const { pairKey, min, max } = pair(requester.participantId, receiver.participantId);
      const { id } = await db.matchRequest.create({
        data: {
          seasonId,
          pairKey,
          pairMinParticipantId: min,
          pairMaxParticipantId: max,
          requesterParticipantId: requester.participantId,
          receiverParticipantId: receiver.participantId,
          note,
          expiresAt: new Date(Date.now() + DAY_MS),
        },
      });
      return id;
    },
    /** A conversation with `count` messages a minute apart, the two members in turn; `text 0` is the oldest. */
    async thread(
      seasonId: string,
      first: Participation,
      second: Participation,
      count: number,
      lastSentAt: Date,
      text = 'text',
    ): Promise<{ threadId: string; messageIds: string[] }> {
      const { pairKey, min, max } = pair(first.participantId, second.participantId);
      const { id: threadId } = await db.conversationThread.create({
        data: {
          seasonId,
          pairKey: `${pairKey}:${randomUUID()}`,
          participantAId: min,
          participantBId: max,
          openedByParticipantId: first.participantId,
          threadKind: 'DIRECT',
        },
      });
      const messageIds = Array.from({ length: count }, () => randomUUID());
      await db.conversationMessage.createMany({
        data: messageIds.map((id, index) => ({
          id,
          threadId,
          senderParticipantId: (index % 2 === 0 ? first : second).participantId,
          body: `${text} ${index}`,
          sentAt: new Date(lastSentAt.getTime() - (count - 1 - index) * 60_000),
        })),
      });
      return { threadId, messageIds };
    },
    async report(
      data: Partial<Prisma.ReportCaseUncheckedCreateInput> & { reporterUserId: string },
    ): Promise<string> {
      const id = data.id ?? randomUUID();
      const receivedAt = (data.receivedAt as Date | undefined) ?? new Date();
      await db.reportCase.create({
        data: {
          targetType: 'PROFILE',
          targetId: data.targetUserId ?? randomUUID(),
          reason: 'OTHER',
          riskTier: 'LOW',
          falseReportDisclaimerAcceptedAt: receivedAt,
          targetSnapshot: {},
          createdAt: receivedAt,
          ...data,
          id,
          receivedAt,
        },
      });
      return id;
    },
    /** A report on the season profile of a member, as intake writes it. */
    profileReport(
      reporterUserId: string,
      target: Participation,
      seasonId: string,
      data: Partial<Prisma.ReportCaseUncheckedCreateInput> = {},
    ): Promise<string> {
      return this.report({
        reporterUserId,
        targetId: target.userId,
        targetUserId: target.userId,
        targetParticipantId: target.participantId,
        seasonId,
        targetSnapshot: { targetKind: 'PROFILE', targetDisplayName: '신고대상' },
        ...data,
      });
    },
    async sanction(
      targetUserId: string,
      data: Partial<Prisma.SanctionUncheckedCreateInput> = {},
    ): Promise<string> {
      const createdAt = (data.createdAt as Date | undefined) ?? new Date();
      const { id } = await db.sanction.create({
        data: {
          targetUserId,
          kind: 'WARNING',
          severity: 'MINOR',
          reason: 'OTHER',
          startsAt: createdAt,
          operatorAuditEventId: randomUUID(),
          ...data,
          createdAt,
        },
      });
      return id;
    },
    close: () => db.close(),
  };
}

export type ReportData = ReturnType<typeof reportData>;
