import { describe, expect, it } from 'vitest';
import { CORE_LIFESTYLE_FIELDS, ROOMMATE_CONDITION_FIELDS } from '@repo/profile-contract';
import { matchRequestSummarySchema } from '@repo/shared/match/contract';
import {
  seasonProfileDraftResponseSchema,
  seasonProfileHistoryFullSchema,
} from '@repo/shared/season/participation';

const MEASURE = {
  hiddenAt: '2026-12-22T00:00:00.000Z',
  enforcementNoticeId: 'content-measure.measure-1',
};

const PROFILE_DRAFT = {
  participantId: 'participant-1',
  seasonId: 'season-1',
  state: 'REGISTRATION_FINALIZED',
  lifestyle: Object.fromEntries(
    [...CORE_LIFESTYLE_FIELDS, ...ROOMMATE_CONDITION_FIELDS].map((field) => [field, null]),
  ),
  intro: '숨겨진 소개 원문',
  additional: { grade: null, mbti: null },
  completion: {
    profileCompletionRequired: false,
    dormitorySelectionRequired: false,
    registrationUnavailable: false,
    registrationUnavailableReasons: [],
  },
  draftWritable: false,
};

const PREVIOUS_PROFILE = {
  ...PROFILE_DRAFT,
  detailState: 'FULL',
  seasonName: '2026년 1학기',
  dormitoryId: null,
  dormitoryName: null,
  registeredAt: null,
  profileSnapshotAt: '2026-03-29T00:00:00.000Z',
};

const MATCH_REQUEST = {
  id: 'request-1',
  seasonId: 'season-1',
  direction: 'SENT',
  counterpartUserId: 'user-2',
  counterpartParticipantId: 'participant-2',
  counterpartSummary: {
    id: 'user-2',
    sourceProfile: 'SEASON_PARTICIPANT_PROFILE',
    relation: { type: 'GENERAL' },
    exposure: {
      listSummaryVisible: true,
      canViewFull: false,
      detailViewable: false,
      scoreVisible: false,
    },
    actions: {
      canBookmark: false,
      canRequestMatch: false,
      canStartChat: false,
      unavailableReasons: ['MATCH_REQUEST_ALREADY_PENDING'],
    },
    resultRead: { resultReadable: false, context: 'NONE' },
    profileSummary: {
      nickname: '테스터',
      intro: '',
      smokingBehavior: null,
      sleepHabit: null,
      relationshipStyle: null,
    },
  },
  status: 'PENDING',
  note: '숨겨진 메모 원문',
  createdAt: '2026-12-20T00:00:00.000Z',
  expiresAt: '2026-12-25T00:00:00.000Z',
  terminalAt: null,
  acceptedAt: null,
  terminalReason: null,
};

describe.each([
  ['시즌 프로필 초안', seasonProfileDraftResponseSchema, PROFILE_DRAFT, 'introMeasure'],
  ['지난 시즌 프로필', seasonProfileHistoryFullSchema, PREVIOUS_PROFILE, 'introMeasure'],
  ['매칭 요청', matchRequestSummarySchema, MATCH_REQUEST, 'noteMeasure'],
] as const)('%s 응답의 임시조치 안내', (_name, schema, response, field) => {
  it('안내 칸이 없는 지금 응답은 그대로 읽는다', () => {
    expect(schema.parse(response)).toEqual(response);
  });

  it('숨긴 시각과 조치 고지 id를 원문과 함께 읽는다', () => {
    expect(schema.parse({ ...response, [field]: MEASURE })).toEqual({
      ...response,
      [field]: MEASURE,
    });
  });

  it('신고와 운영 판단을 가리키는 칸, 임시조치가 아닌 id, 시각이 아닌 값은 거절한다', () => {
    for (const measure of [
      null,
      {},
      { hiddenAt: MEASURE.hiddenAt },
      { enforcementNoticeId: MEASURE.enforcementNoticeId },
      { ...MEASURE, hiddenAt: '2026-12-22' },
      { ...MEASURE, enforcementNoticeId: 'content-measure.' },
      { ...MEASURE, enforcementNoticeId: 'content-measure. ' },
      { ...MEASURE, enforcementNoticeId: `content-measure.${'a'.repeat(145)}` },
      { ...MEASURE, enforcementNoticeId: 'content-measure:measure-1' },
      { ...MEASURE, enforcementNoticeId: 'sanction.sanction-1' },
      { ...MEASURE, enforcementNoticeId: 'report-1' },
      { ...MEASURE, reportId: 'report-1' },
      { ...MEASURE, reporterUserId: 'user-3' },
      { ...MEASURE, riskTier: 'HIGH' },
      { ...MEASURE, operatorNote: '운영 메모' },
    ]) {
      expect([measure, schema.safeParse({ ...response, [field]: measure }).success]).toEqual([
        measure,
        false,
      ]);
    }
  });
});
