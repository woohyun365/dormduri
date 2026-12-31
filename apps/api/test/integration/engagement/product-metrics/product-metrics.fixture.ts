import { vi } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import type {
  AuthSecurityEventType,
  Campus,
  LegalNoticeClass,
  UserAccountKind,
} from '@repo/database/enums';
import {
  addDays,
  PRODUCT_METRICS_POLICY_ROWS,
  PRODUCT_METRICS_POLICY_TABLE,
  type EntryChannel,
  type ProductMetricName,
} from '@repo/product-metrics-contract';
import { ProductMetricsCollection } from '#engagement/product-metrics/collection/product-metrics-collection.service.js';
import { toDateColumn } from '#platform/time/kst-date.js';
import type { IntegrationTestSuiteHandle } from '#api-test/integration/_support/integration-suite.js';

/** A time of a Korean day, such as `kst('2027-01-04', '09:00')`. */
export const kst = (day: string, time = '12:00') => new Date(`${day}T${time}:00.000+09:00`);

const DISCLOSED = Object.values(PRODUCT_METRICS_POLICY_ROWS);

/** A published privacy policy version. By default its retention table has both rows that let the service count. */
export async function seedPrivacyPolicy(
  admin: PrismaClient,
  input: { effectiveDate: string; rows?: readonly string[]; noticeClass?: LegalNoticeClass },
): Promise<void> {
  const { effectiveDate, rows = DISCLOSED, noticeClass = 'INITIAL' } = input;
  await admin.legalDocumentVersion.create({
    data: {
      id: `privacy-${effectiveDate}`,
      kind: 'PRIVACY_POLICY',
      version: effectiveDate,
      title: '개인정보 처리방침',
      summaryItems: [],
      sections: [
        {
          type: 'table',
          caption: PRODUCT_METRICS_POLICY_TABLE,
          headers: ['항목', '보유기간'],
          rows: ['회원 정보', ...rows].map((name) => [name, '보유기간']),
        },
      ],
      changeSummary: '변경 요약',
      noticeClass,
      effectiveDate: toDateColumn(effectiveDate),
      contentDigest: '0'.repeat(64),
      publishedAt: kst(addDays(effectiveDate, -10)),
    },
  });
}

/** The answer is kept for a minute, which is longer than a case. */
export function forgetCollectionAnswer(suite: IntegrationTestSuiteHandle): void {
  Object.assign(suite.app.get(ProductMetricsCollection, { strict: false }), { answer: null });
}

/** Makes the database clock the API reads show `now`, and forgets what it knew. */
export function setDatabaseClock(suite: IntegrationTestSuiteHandle, now: Date): void {
  vi.spyOn(suite.prisma, 'getDatabaseNow').mockResolvedValue(now);
  forgetCollectionAnswer(suite);
}

export interface SeedMemberInput {
  readonly signedUpAt: Date;
  readonly campus?: Campus | null;
  readonly channel?: EntryChannel;
  readonly linkId?: string;
  readonly kind?: UserAccountKind;
  readonly uncountedAt?: Date;
}

/** A member as the signup leaves one, with the time chosen here. Without a channel there is no signup source row. */
export async function seedSignedUpMember(
  admin: PrismaClient,
  id: string,
  { signedUpAt, campus = 'CHUNCHEON', channel, linkId, kind, uncountedAt }: SeedMemberInput,
): Promise<void> {
  await admin.userAccount.create({
    data: {
      id,
      email: `${id}@kangwon.ac.kr`,
      emailNormalized: `${id}@kangwon.ac.kr`,
      emailVerifiedAt: signedUpAt,
      createdAt: signedUpAt,
      ...(kind ? { kind } : {}),
      ...(uncountedAt ? { uncountedAt } : {}),
      ...(campus ? { profileBasics: { create: { gender: 'M', campus } } } : {}),
      ...(channel
        ? {
            signupAttribution: {
              create: {
                channel,
                entryPage: 'LANDING',
                createdAt: signedUpAt,
                ...(linkId ? { promotionLinkId: linkId } : {}),
              },
            },
          }
        : {}),
    },
  });
}

export async function seedSeen(
  admin: PrismaClient,
  userId: string,
  at: Date,
  type: AuthSecurityEventType = 'LOGIN_SUCCESS',
): Promise<void> {
  await admin.authSecurityEvent.create({ data: { type, targetUserId: userId, createdAt: at } });
}

/** What the withdrawal does to the rows the metrics read: the account stays, its campus and signup source go. */
export async function seedWithdrawal(admin: PrismaClient, userId: string, at: Date): Promise<void> {
  await admin.userAccount.update({ where: { id: userId }, data: { deletedAt: at } });
  await admin.userProfileBasics.deleteMany({ where: { userId } });
  await admin.signupAttribution.deleteMany({ where: { userId } });
}

export async function seedPromotionLink(
  admin: PrismaClient,
  id: string,
  input: { channel: EntryChannel; campaign: string; endedAt?: Date },
): Promise<void> {
  await admin.promotionLink.create({
    data: {
      id,
      name: input.campaign,
      channel: input.channel,
      page: 'LANDING',
      utmSource: 'dormitory',
      utmMedium: 'poster',
      utmCampaign: input.campaign,
      endedAt: input.endedAt ?? null,
    },
  });
}

/** The totals of a metric in a period, such as `{ 'ALL ALL': 3, 'CAMPUS CHUNCHEON': 2 }`. */
export async function countsOf(
  admin: PrismaClient,
  metric: ProductMetricName,
  startsOn?: string,
): Promise<Record<string, number>> {
  const rows = await admin.productMetricCount.findMany({
    where: { metric, ...(startsOn ? { startsOn: toDateColumn(startsOn) } : {}) },
  });
  return Object.fromEntries(rows.map(({ axis, value, count }) => [`${axis} ${value}`, count]));
}

export async function periodsOf(admin: PrismaClient, kind: string): Promise<string[]> {
  const rows = await admin.productMetricPeriod.findMany({
    where: { kind },
    orderBy: { startsOn: 'asc' },
  });
  return rows.map(({ startsOn }) => startsOn.toISOString().slice(0, 10));
}
