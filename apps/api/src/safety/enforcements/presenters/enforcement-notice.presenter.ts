import { Injectable } from '@nestjs/common';
import type {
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

// The notice sends codes; the member's Web writes the words (docs/architecture/decisions/fe.md, fe.ds.copy-authority).
type NoticeCodes = Pick<EnforcementNotice, 'actionType' | 'scope' | 'policyBasis'>;

const sanctionCodes: Record<SanctionRecord['kind'], NoticeCodes> = {
  FEEDBACK: {
    actionType: 'FEEDBACK',
    scope: 'NOTICE_ONLY',
    policyBasis: 'PROFILE_MISMATCH_REPORTED',
  },
  WARNING: {
    actionType: 'WARNING',
    scope: 'RECORD_ONLY',
    policyBasis: 'SERVICE_RULE_VIOLATION',
  },
  CONTENT_RESTRICTION: {
    actionType: 'CONTENT_RESTRICTION',
    scope: 'SEASON_MATCHING',
    policyBasis: 'VIOLATING_CONTENT',
  },
  SUSPENSION: {
    actionType: 'SUSPENSION',
    scope: 'SERVICE',
    policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
  },
  PERMANENT_BAN: {
    actionType: 'PERMANENT_BAN',
    scope: 'SERVICE',
    policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
  },
};

const contentMeasureCodes: Record<ContentMeasureRecord['targetType'], NoticeCodes> = {
  SEASON_PROFILE_INTRO: {
    actionType: 'CONTENT_HIDDEN',
    scope: 'SEASON_PROFILE_INTRO',
    policyBasis: 'REPORTED_CONTENT_UNDER_REVIEW',
  },
  MATCH_REQUEST_NOTE: {
    actionType: 'CONTENT_HIDDEN',
    scope: 'MATCH_REQUEST_NOTE',
    policyBasis: 'REPORTED_CONTENT_UNDER_REVIEW',
  },
  NICKNAME: {
    actionType: 'NICKNAME_REPLACED',
    scope: 'NICKNAME',
    policyBasis: 'NICKNAME_RULE_VIOLATION',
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
  return {
    id: toEnforcementNoticeId({ type: record.type, recordId: record.id }),
    ...(record.type === 'sanction'
      ? sanctionCodes[record.kind]
      : contentMeasureCodes[record.targetType]),
    reasonCategory: record.reason,
    seasonLabel: season?.label ?? null,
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
