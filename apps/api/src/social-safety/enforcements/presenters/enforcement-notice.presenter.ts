import { Injectable } from '@nestjs/common';
import type {
  EnforcementActionType,
  EnforcementNotice,
  EnforcementNoticeDetailResponse,
  EnforcementNoticeListResponse,
} from '@repo/safety-contract';
import {
  RESTRICTING_SANCTION_KINDS,
  contentMeasureNoticeStatus,
  sanctionNoticeStatus,
  toEnforcementNoticeId,
  type SanctionKind,
} from '@repo/safety-util';
import { toMeasureAppeal, type MemberAppealRecord } from '../../queries/member-appeal.query.js';
import type { RecordSeason } from '../../queries/record-season.query.js';
import { encodeEnforcementNoticeListCursor } from '../queries/enforcement-notice-list.cursor.js';
import type { EnforcementNoticeRecord } from '../repositories/enforcement-notice.repository.js';

type SanctionRecord = Extract<EnforcementNoticeRecord, { type: 'sanction' }>;
type ContentMeasureRecord = Extract<EnforcementNoticeRecord, { type: 'content-measure' }>;

interface NoticeText {
  actionType: EnforcementActionType;
  scope: string;
  /** Whether the season name comes before the scope. */
  seasonal: boolean;
  basis: string;
}

const SUSPENSION_BASIS = '중대하거나 반복된 위반이 확인되면 이용을 정지할 수 있습니다.';
const CONTENT_MEASURE_BASIS = '신고된 글은 검토하는 동안 다른 회원에게 보이지 않습니다.';

const sanctionTexts: Record<SanctionRecord['kind'], NoticeText> = {
  FEEDBACK: {
    actionType: 'FEEDBACK',
    scope: '안내만 하며 이용 제한은 없습니다',
    seasonal: false,
    basis: '프로필이 실제와 다르다는 의견이 있을 때 먼저 안내합니다.',
  },
  WARNING: {
    actionType: 'WARNING',
    scope: '기록만 남으며 이용 제한은 없습니다',
    seasonal: false,
    basis: '서비스 이용 기준 위반이 확인되면 경고할 수 있습니다.',
  },
  CONTENT_RESTRICTION: {
    actionType: 'CONTENT_RESTRICTION',
    scope: '룸메 찾기·매칭',
    seasonal: true,
    basis: '위반이 확인된 콘텐츠나 프로필을 필요한 범위에서 제한합니다.',
  },
  SUSPENSION: {
    actionType: 'SUSPENSION',
    scope: '서비스 전체',
    seasonal: false,
    basis: SUSPENSION_BASIS,
  },
  PERMANENT_BAN: {
    actionType: 'PERMANENT_BAN',
    scope: '서비스 전체',
    seasonal: false,
    basis: SUSPENSION_BASIS,
  },
};

const contentMeasureTexts: Record<ContentMeasureRecord['targetType'], NoticeText> = {
  SEASON_PROFILE_INTRO: {
    actionType: 'CONTENT_HIDDEN',
    scope: '소개',
    seasonal: true,
    basis: CONTENT_MEASURE_BASIS,
  },
  MATCH_REQUEST_NOTE: {
    actionType: 'CONTENT_HIDDEN',
    scope: '매칭 요청 메시지',
    seasonal: true,
    basis: CONTENT_MEASURE_BASIS,
  },
  NICKNAME: {
    actionType: 'NICKNAME_REPLACED',
    scope: '닉네임',
    seasonal: false,
    basis: '이용 기준을 어긴 닉네임은 임시 닉네임으로 바꿀 수 있습니다.',
  },
};

@Injectable()
export class EnforcementNoticePresenter {
  toListResponse(input: {
    records: readonly EnforcementNoticeRecord[];
    seasons: readonly RecordSeason[];
    limit: number;
    now: Date;
  }): EnforcementNoticeListResponse {
    const pageRecords = input.records.slice(0, input.limit);
    const hasNextPage = input.records.length > input.limit;
    const lastRecord = pageRecords.at(-1);
    const seasons = new Map(input.seasons.map((season) => [season.id, season]));

    return {
      items: pageRecords.map((record) =>
        toNotice(record, (record.seasonId && seasons.get(record.seasonId)) || null, input.now),
      ),
      pageInfo: {
        hasNextPage,
        nextCursor:
          hasNextPage && lastRecord
            ? encodeEnforcementNoticeListCursor({
                record: { type: lastRecord.type, recordId: lastRecord.id },
                createdAt: lastRecord.createdAt,
              })
            : null,
      },
    };
  }

  toDetailResponse(input: {
    record: EnforcementNoticeRecord;
    season: RecordSeason | null;
    appeal: MemberAppealRecord | null;
    fromAppealDecision: boolean;
    now: Date;
  }): EnforcementNoticeDetailResponse {
    return {
      notice: {
        ...toNotice(input.record, input.season, input.now),
        appeal: toMeasureAppeal(input.appeal),
        ...(input.fromAppealDecision ? { fromAppealDecision: true } : {}),
      },
    };
  }
}

// The report behind a record, the operator's reasons and the audit id stay out of the notice
// (docs/policies/incident-enforcement.md notice to the reported member).
function toNotice(
  record: EnforcementNoticeRecord,
  season: RecordSeason | null,
  now: Date,
): EnforcementNotice {
  const text =
    record.type === 'sanction'
      ? sanctionTexts[record.kind]
      : contentMeasureTexts[record.targetType];
  const seasonLabel = season?.label ?? null;

  return {
    id: toEnforcementNoticeId({ type: record.type, recordId: record.id }),
    actionType: text.actionType,
    reasonCategory: record.reason,
    seasonLabel,
    scopeLabel: text.seasonal && seasonLabel ? `${seasonLabel} ${text.scope}` : text.scope,
    policyBasisSummary: text.basis,
    ...toPeriod(record, now),
    ...toClosure(record),
    createdAt: record.createdAt.toISOString(),
  };
}

// A restriction stops at its end or when it is revoked, whichever comes first. Feedback and a warning have no end.
function sanctionEnd({ kind, endsAt, revokedAt }: SanctionRecord): Date | null {
  if (!(RESTRICTING_SANCTION_KINDS as readonly SanctionKind[]).includes(kind)) return null;
  if (endsAt && revokedAt) return endsAt < revokedAt ? endsAt : revokedAt;
  return revokedAt ?? endsAt;
}

// Only a measure an operator took back has one: the member then reads why it ended before its time.
function toClosure(record: EnforcementNoticeRecord): Pick<EnforcementNotice, 'closure'> {
  if (record.type === 'content-measure') {
    return record.status === 'RESTORED' ? { closure: 'RESTORED' } : {};
  }
  if (record.revokedAt === null) return {};
  return { closure: record.replacedBySanctionId === null ? 'REVOKED' : 'REPLACED' };
}

function toPeriod(record: EnforcementNoticeRecord, now: Date) {
  if (record.type === 'sanction') {
    return {
      status: sanctionNoticeStatus(record, now),
      effectiveFrom: record.startsAt.toISOString(),
      effectiveUntil: sanctionEnd(record)?.toISOString() ?? null,
    };
  }
  return {
    status: contentMeasureNoticeStatus(record.status),
    effectiveFrom: record.hiddenAt.toISOString(),
    effectiveUntil: record.closedAt?.toISOString() ?? null,
  };
}
