import type {
  BackofficeReportDetailResponse,
  MemberMeasure,
  NewMeasure,
} from '@repo/shared/backoffice';
import type { Meaning } from '@/ui/status';

// Names of the measures an operator takes, as the report decision and a member's record both show them.

type Sanction = Extract<MemberMeasure, { record: 'SANCTION' }>;
type ContentMeasure = Extract<MemberMeasure, { record: 'CONTENT_MEASURE' }>;
export type Severity = NewMeasure['severity'];
export type StepKind = NewMeasure['kind'];
export type ReportReason = BackofficeReportDetailResponse['report']['reason'];
export type SuggestedSteps = Readonly<Record<Severity, StepKind>>;

export const REASON_LABELS: Record<ReportReason, string> = {
  SEXUAL_HARASSMENT: '성희롱·성적 불쾌감',
  THREAT: '협박·위협',
  PERSONAL_INFO_EXPOSURE: '개인정보 노출',
  GENDER_IMPERSONATION: '성별 사칭',
  FALSE_PROFILE: '허위 프로필',
  SPAM_OR_AD: '스팸·광고',
  HATE_OR_DISCRIMINATION: '혐오·차별 표현',
  OTHER: '기타',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  MINOR: '경미',
  MAJOR: '중대',
  CRITICAL: '심각',
};

export const STEP_LABELS: Record<StepKind, string> = {
  WARNING: '경고',
  CONTENT_RESTRICTION: '룸메 찾기·매칭 제한',
  SUSPENSION: '이용 정지',
  PERMANENT_BAN: '영구 정지',
};

export const SANCTION_LABELS: Record<Sanction['kind'], string> = {
  FEEDBACK: '프로필 확인 안내',
  ...STEP_LABELS,
};

export const TEXT_LABELS: Record<ContentMeasure['targetType'], string> = {
  SEASON_PROFILE_INTRO: '시즌 소개',
  MATCH_REQUEST_NOTE: '매칭 요청 메모',
  NICKNAME: '닉네임',
};

export const contentMeasureLabel = ({ targetType }: Pick<ContentMeasure, 'targetType'>) =>
  `${TEXT_LABELS[targetType]} ${targetType === 'NICKNAME' ? '변경' : '가림'}`;

const SANCTION_STATE: Record<Sanction['state'], { label: string; meaning: Meaning }> = {
  ACTIVE: { label: '적용 중', meaning: 'warning' },
  ENDED: { label: '끝남', meaning: 'pending' },
  REVOKED: { label: '취소됨', meaning: 'info' },
  REPLACED: { label: '변경됨', meaning: 'info' },
};

export function measureName(measure: MemberMeasure): string {
  return measure.record === 'SANCTION'
    ? SANCTION_LABELS[measure.kind]
    : contentMeasureLabel(measure);
}

/** A warning and a notice limit nothing, so one that stands is on record rather than in force. */
export function sanctionState({ kind, state }: Pick<Sanction, 'kind' | 'state'>) {
  return state === 'ACTIVE' && (kind === 'WARNING' || kind === 'FEEDBACK')
    ? ({ label: '기록됨', meaning: 'pending' } as const)
    : SANCTION_STATE[state];
}

const CONTENT_STATE: Record<ContentMeasure['state'], { label: string; meaning: Meaning }> = {
  HIDDEN: { label: '가림', meaning: 'warning' },
  DELETED: { label: '지움', meaning: 'pending' },
  RESTORED: { label: '되돌림', meaning: 'info' },
};

/** A replaced nickname hides and deletes nothing: it stands, and is final when the appeal period is over. */
export function contentState({ targetType, state }: Pick<ContentMeasure, 'targetType' | 'state'>) {
  if (targetType !== 'NICKNAME' || state === 'RESTORED') return CONTENT_STATE[state];
  return { ...CONTENT_STATE[state], label: state === 'HIDDEN' ? '바꿈' : '확정' };
}

export const HOLD_LABELS = {
  HIDE: '목록에서 숨김',
  DEACTIVATE: '이번 시즌 참여 멈춤',
} as const;

/** How long a suspension of each severity lasts (incident-enforcement.md 제재 사다리). */
export const SUSPENSION_LENGTH: Record<Severity, string> = {
  MINOR: '7일',
  MAJOR: '30일',
  CRITICAL: '끝을 정하지 않음',
};

/** What a step does to the member, in the words shown under the choice. */
export function stepEffect(kind: StepKind, severity: Severity): string {
  switch (kind) {
    case 'WARNING':
      return '알림과 기록만 남고 이용은 그대로입니다.';
    case 'CONTENT_RESTRICTION':
      return '이번 시즌의 룸메 찾기와 매칭에만 적용됩니다. 로그인은 할 수 있습니다.';
    case 'SUSPENSION':
      return severity === 'CRITICAL'
        ? '운영자가 취소하거나 바꿀 때까지 이용할 수 없습니다.'
        : `${SUSPENSION_LENGTH[severity]} 동안 이용할 수 없습니다.`;
    case 'PERMANENT_BAN':
      return '서비스를 더 이상 이용할 수 없습니다.';
  }
}

/** A suspension or a ban asks for a passkey first (operator-access.md OA-R4). */
export function stopsAccount(kind: Sanction['kind'] | undefined): boolean {
  return kind === 'SUSPENSION' || kind === 'PERMANENT_BAN';
}
