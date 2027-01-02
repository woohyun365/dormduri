import type {
  AuthEventAccount,
  AuthEventChartType,
  BackofficeAcademicGrantKind,
  BackofficeAcademicGrantReason,
  BackofficeCodeMailLookupResponse,
  BackofficeUserDetailResponse,
  BackofficeUserSessionEndReason,
  BackofficeViewPurpose,
  NicknameEnforceReason,
} from '@repo/shared/backoffice';
import type { Meaning } from '@/ui/status';

// Names of the member screens' codes. A code the screens do not know shows as it is, so a kind the API adds later
// does not break them.

type CodeMailRequest = BackofficeCodeMailLookupResponse['requests']['items'][number];
type Member = BackofficeUserDetailResponse['user'];

export const PURPOSE_LABELS: Record<BackofficeViewPurpose, string> = {
  SUPPORT_HANDLING: '문의 처리',
  REPORT_REVIEW: '신고 검토',
  APPEAL_REVIEW: '이의 검토',
  NICKNAME_REVIEW: '닉네임 검토',
};

export const SESSION_END_REASON_LABELS: Record<BackofficeUserSessionEndReason, string> = {
  MEMBER_REQUEST: '회원 요청',
  TAKEOVER_SUSPECTED: '계정 도용 의심',
  SECURITY_RESPONSE: '보안 사고 대응',
};

export const ACADEMIC_GRANT_KIND_LABELS: Record<BackofficeAcademicGrantKind, string> = {
  COLLEGE: '단과대',
  BIRTH_YEAR: '출생 연도',
  CAMPUS: '캠퍼스',
  GENDER: '성별',
};

/** The kind as the object of a sentence. */
export const ACADEMIC_GRANT_KIND_OBJECTS: Record<BackofficeAcademicGrantKind, string> = {
  COLLEGE: '단과대를',
  BIRTH_YEAR: '출생 연도를',
  CAMPUS: '캠퍼스를',
  GENDER: '성별을',
};

export const ACADEMIC_GRANT_REASON_LABELS: Record<BackofficeAcademicGrantReason, string> = {
  MEMBER_REQUEST: '회원 요청',
  REVIEW_FINDING: '신고·불일치 검토',
};

export const NICKNAME_ENFORCE_REASON_LABELS: Record<NicknameEnforceReason, string> = {
  RESERVED_OR_BLOCKED_TERM: '금칙어·예약어',
  REPORT_REVIEW: '신고 검토',
  SAFETY_INCIDENT: '안전 사고',
};

export const MEMBER_STATUS: Record<Member['status'], { label: string; meaning: Meaning }> = {
  ACTIVE: { label: '이용 중', meaning: 'success' },
  SUSPENDED: { label: '이용 정지', meaning: 'warning' },
  BANNED: { label: '영구 정지', meaning: 'danger' },
};

export const EVENT_ACCOUNT_LABELS: Record<AuthEventAccount, string> = {
  MEMBER: '일반 회원',
  SYNTHETIC: '점검 계정',
  NONE: '계정 없음',
};

export const CHART_TYPE_LABELS: Record<AuthEventChartType, string> = {
  LOGIN_FAILURE: '로그인 실패',
  LOGIN_LOCKOUT: '로그인 잠금',
  VERIFICATION_CODE_REQUESTED: '인증 코드 요청',
  MAIL_SEND_FAILURE: '메일 보내기 실패',
};

const EVENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  ...CHART_TYPE_LABELS,
  ACCOUNT_SIGNUP_SUCCEEDED: '가입',
  LOGIN_SUCCESS: '로그인',
  VERIFICATION_CODE_VERIFY_SUCCESS: '인증 코드 확인',
  VERIFICATION_CODE_VERIFY_FAILURE: '인증 코드 틀림',
  PASSWORD_RESET_SUCCEEDED: '비밀번호 재설정',
  CHANGE_PASSWORD_SUCCEEDED: '비밀번호 변경',
  SESSION_REFRESH_SUCCESS: '접속 연장',
  SESSION_REVOKED: '접속 끝남',
  SESSION_REVOKE_ALL: '모든 접속 끝남',
  SESSION_TOKEN_REUSE_DETECTED: '접속 token 재사용 감지',
  OPAQUE_TRANSPORT_REJECTED: '로그인 요청 형식 거절',
  MAIL_SEND_SUCCESS: '메일 보냄',
};
/** The event types the list filter offers. */
export const EVENT_TYPES = Object.keys(EVENT_TYPE_LABELS);

export const SEVERITY: Record<
  'INFO' | 'WARNING' | 'CRITICAL',
  { label: string; meaning: Meaning }
> = {
  INFO: { label: '정보', meaning: 'pending' },
  WARNING: { label: '주의', meaning: 'warning' },
  CRITICAL: { label: '위험', meaning: 'danger' },
};

const ACCOUNT_CHANGE_LABELS: Readonly<Record<string, string>> = {
  ACCOUNT_CREATED: '가입',
  PASSWORD_CHANGED: '비밀번호 변경',
  PASSWORD_RESET: '비밀번호 재설정',
  DELETION_REQUESTED: '탈퇴 요청',
  SYNTHETIC_ACCOUNT_CREATED: '점검 계정 만듦',
  SYNTHETIC_PASSWORD_RESET: '점검 계정 비밀번호 재설정',
  SESSIONS_ENDED_BY_OPERATOR: '운영자가 접속을 모두 끝냄',
  ACADEMIC_CHANGE_GRANTED: '운영자가 정보 변경 기회를 엶',
  ACCOUNT_SUSPENDED: '이용 정지',
  ACCOUNT_BANNED: '영구 정지',
  SUSPENSION_ENDED: '이용 제한 끝',
  NICKNAME_ENFORCED: '운영자가 임시 닉네임으로 바꿈',
  NICKNAME_RESTORED: '운영자가 닉네임을 되돌림',
  CAMPUS_CORRECTED: '캠퍼스 정정',
  GENDER_CORRECTED: '성별 정정',
};

const ACTOR_LABELS: Readonly<Record<string, string>> = {
  USER: '회원',
  ADMIN: '운영자',
  SYSTEM: 'system',
};

const NICKNAME_REASON_LABELS: Readonly<Record<string, string>> = {
  USER_REQUEST: '회원이 바꿈',
  ...NICKNAME_ENFORCE_REASON_LABELS,
  ENFORCEMENT_ACTION: '제재',
  ENFORCEMENT_LIFTED: '조치를 되돌림',
  ACCOUNT_DELETION: '탈퇴',
};

const ACADEMIC_SOURCE_LABELS: Readonly<Record<string, string>> = {
  USER_SELF: '회원이 바꿈',
};

export const CODE_MAIL_PURPOSE_LABELS: Record<CodeMailRequest['purpose'], string> = {
  SIGNUP: '가입',
  RESET_PASSWORD: '비밀번호 재설정',
  CHANGE_PASSWORD: '비밀번호 변경',
  RECOVERY_EMAIL: '복구 이메일 확인',
  FIND_EMAIL: '이메일 찾기',
};

export const CODE_MAIL_STATUS: Record<
  NonNullable<CodeMailRequest['mail']>['status'],
  { label: string; meaning: Meaning }
> = {
  PENDING: { label: '보내기 전', meaning: 'pending' },
  PROCESSING: { label: '보내는 중', meaning: 'info' },
  ACCEPTED: { label: '보냄', meaning: 'success' },
  FAILED: { label: '실패', meaning: 'danger' },
  UNKNOWN: { label: '결과 모름', meaning: 'warning' },
  SUPERSEDED: { label: '새 코드로 바뀜', meaning: 'pending' },
};

const named = (labels: Readonly<Record<string, string>>) => (code: string) => labels[code] ?? code;
export const eventTypeLabel = named(EVENT_TYPE_LABELS);
export const accountChangeLabel = named(ACCOUNT_CHANGE_LABELS);
export const actorLabel = named(ACTOR_LABELS);
export const nicknameReasonLabel = named(NICKNAME_REASON_LABELS);
export const academicSourceLabel = named(ACADEMIC_SOURCE_LABELS);
