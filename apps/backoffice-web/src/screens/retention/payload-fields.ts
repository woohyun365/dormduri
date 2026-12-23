import type { RetainedVaultObjectTarget } from '@repo/shared/backoffice';
import { formatKstDetail } from '@/ui/format';

// The opened payload of a vault object as labelled lines. The shapes are the ones the retention library parser returns
// (packages/retention/data-access payloads.ts); a field without a name here shows under its own key, so nothing opened
// is left out.

export type PayloadField = { readonly label: string; readonly value: string };
export type PayloadGroup = {
  readonly title: string | null;
  readonly fields: readonly PayloadField[];
};

/** Field names in the order they read; the rest follow in the payload's order. */
const FIELD_LABELS: Record<RetainedVaultObjectTarget, Readonly<Record<string, string>>> = {
  CHAT_MESSAGE_BODY: {
    sentAt: '보낸 시각',
    body: '메시지',
    senderParticipantId: '보낸 참가자 id',
    threadId: '대화 id',
    messageId: '메시지 id',
    retainedAt: '보관 시각',
    tombstoneReason: '보관 사유',
    bodyVersionAtRetention: '본문 판',
    identityLinkReviewedAt: '식별 연결 검토 시각',
  },
  CHAT_MESSAGE_SEGMENT: {},
  SEASON_PROFILE_HISTORY: {
    nicknameSnapshot: '닉네임',
    nicknameNormalizedSnapshot: '닉네임(정규화)',
    collegeCode: '단과대',
    grade: '학년',
    birthYear: '출생 연도',
    mbti: 'MBTI',
    intro: '자기소개',
    bedtime: '취침 시간',
    wakeTime: '기상 시간',
    sleepHabit: '잠버릇',
    sleepEnvironment: '수면 환경',
    screenUsage: '화면 사용',
    noiseSensitivity: '소음 민감도',
    smokingBehavior: '흡연',
    indoorEating: '실내 취식',
    phoneBehavior: '통화',
    earphoneUsage: '이어폰 사용',
    cleanLevel: '청소',
    drinkingFrequency: '음주',
    relationshipStyle: '관계',
    temperatureSensitivity: '온도 민감도',
    smokingTolerance: '원하는 룸메이트: 흡연',
    phoneTolerance: '원하는 룸메이트: 통화',
    earphoneExpectation: '원하는 룸메이트: 이어폰',
    sleepEnvPreference: '원하는 룸메이트: 수면 환경',
    screenTolerance: '원하는 룸메이트: 화면 사용',
    indoorEatingTolerance: '원하는 룸메이트: 실내 취식',
    cleanExpectation: '원하는 룸메이트: 청소',
    drinkingTolerance: '원하는 룸메이트: 음주',
    registeredAtSnapshot: '등록 시각',
    createdAt: '기록 시각',
    source: '기록 계기',
    seasonId: '시즌 id',
    participantId: '참가자 id',
    id: '기록 id',
  },
  MATCH_HISTORY_ENTRY: {
    subjectRole: '이 기록에서 탈퇴 회원',
    entryType: '기록 종류',
    entryResult: '결과',
    counterpartNicknameSnapshot: '상대 닉네임',
    matchScore: '궁합 점수',
    viewerRequested: '기록 주인이 요청함',
    matchedAt: '매칭 시각',
    unmatchedAt: '매칭 해제 시각',
    finalizedAt: '끝난 시각',
    requestTerminalReason: '요청이 끝난 까닭',
    systemCancellationCause: '자동 취소 까닭',
    activeMatchEndReason: '매칭이 끝난 까닭',
    viewerDormitoryIdSnapshot: '생활관 id',
    createdAt: '기록 시각',
    seasonId: '시즌 id',
    viewerParticipantId: '기록 주인 참가자 id',
    counterpartParticipantId: '상대 참가자 id',
    'viewerParticipant.userId': '기록 주인 회원 id',
    'counterpartParticipant.userId': '상대 회원 id',
    id: '기록 id',
  },
  NICKNAME_AUDIT_EVENT: {
    previousNickname: '바꾸기 전 닉네임',
    nextNickname: '바꾼 닉네임',
    changedAt: '바꾼 시각',
    changedBySubject: '본인이 바꿈',
    eventId: '기록 id',
    id: '기록 id',
    createdAt: '기록 시각',
  },
  ACADEMIC_IDENTITY_AUDIT_EVENT: {
    previousCollegeCode: '바꾸기 전 단과대',
    nextCollegeCode: '바꾼 단과대',
    previousBirthYear: '바꾸기 전 출생 연도',
    nextBirthYear: '바꾼 출생 연도',
    changedAt: '바꾼 시각',
    changedBySubject: '본인이 바꿈',
    eventId: '기록 id',
    id: '기록 id',
    createdAt: '기록 시각',
  },
  AUTH_SECURITY_RECORD: {
    deviceName: '기기',
    type: '종류',
    createdAt: '시각',
    expiresAt: '만료 시각',
    revokedAt: '끝낸 시각',
    sessionId: '접속 id',
    emailHash: 'email 해시',
    requestIpHash: 'IP 해시',
    id: '기록 id',
  },
};

const VALUE_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  subjectRole: { VIEWER: '기록 주인', COUNTERPART: '상대' },
  tombstoneReason: {
    ACCOUNT_DELETION_RETENTION: '회원 탈퇴',
    USER_MESSAGE_DELETED: '보낸 회원이 지움',
    MODERATION_POLICY_VIOLATION: '운영 정책 위반',
    ADMIN_ACTION: '운영자 조치',
    RETENTION_DISPOSED: '보존 기한 지남',
  },
};

/** Wrappers of one row, and the version the parser already read. */
const WRAPPERS: ReadonlySet<string> = new Set(['event', 'history', 'entry']);
const LISTS: Readonly<Record<string, string>> = { sessions: '접속', events: '보안 기록' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? '예' : '아니요';
  if (typeof value === 'string') {
    // Only a field named as a time is read as one; a message that looks like a date stays as written.
    if (/(?:At|AtSnapshot)$/u.test(key) && !Number.isNaN(Date.parse(value))) {
      return formatKstDetail(value);
    }
    return VALUE_LABELS[key]?.[value] ?? value;
  }
  return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

function flatten(record: Record<string, unknown>, path = ''): [string, string][] {
  return Object.entries(record).flatMap(([key, value]): [string, string][] => {
    if (!path && key === 'schemaVersion') return [];
    if (isRecord(value)) return flatten(value, WRAPPERS.has(key) ? path : `${path}${key}.`);
    return [[`${path}${key}`, text(key, value)]];
  });
}

function fieldsOf(
  target: RetainedVaultObjectTarget,
  record: Record<string, unknown>,
): readonly PayloadField[] {
  const labels = FIELD_LABELS[target];
  const order = Object.keys(labels);
  const rank = (key: string) => (key in labels ? order.indexOf(key) : order.length);
  return flatten(record)
    .sort(([first], [second]) => rank(first) - rank(second))
    .map(([key, value]) => ({ label: labels[key] ?? key, value }));
}

/** One group of fields, or one per row for a payload that holds a list (sign-ins, security events), then the rest. */
export function payloadGroups(
  target: RetainedVaultObjectTarget,
  payload: Record<string, unknown>,
): readonly PayloadGroup[] {
  const rest = { ...payload };
  const lists = Object.entries(LISTS).flatMap(([key, title]) => {
    const rows = payload[key];
    if (!Array.isArray(rows)) return [];
    delete rest[key];
    return [
      rows.map((row: unknown, index) => ({
        title: `${title} ${index + 1}`,
        fields: fieldsOf(target, isRecord(row) ? row : { value: row }),
      })),
    ];
  });
  const fields = fieldsOf(target, rest);
  if (!lists.length) return [{ title: null, fields }];
  return [...lists.flat(), ...(fields.length ? [{ title: '그 밖의 값', fields }] : [])];
}
