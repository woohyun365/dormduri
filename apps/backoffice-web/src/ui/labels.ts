import {
  LEGAL_NOTICE_DAYS,
  type AccessRequest,
  type BackofficeNotice,
  type BackofficeRole,
  type LegalDraftStatus,
  type LegalPublicationRefusal,
  type LegalRequestKind,
  type LegalVersionState,
  type LegalWithdrawalRefusal,
  type NoticeStage,
  type OperationsReportRiskTier,
  type RetainedIdentityItem,
  type RetainedVaultObjectTarget,
  type RetentionAccessReason,
  type RetentionCaseReason,
  type RetentionHoldReason,
  type RetentionHoldReleaseReason,
  type RetentionLegalHoldReason,
  type RetentionRequestRejectReason,
} from '@repo/shared/backoffice';
import type { LegalDocumentKind, LegalNoticeClass } from '@repo/legal-contract';
import type {
  SupportAppealCategory,
  SupportFaqSurface,
  SupportMessageSenderType,
  SupportTicketCategory,
  SupportTicketStatus,
} from '@repo/shared/support';

export const ROLE_LABELS: Record<BackofficeRole, string> = {
  OWNER: '소유자(owner)',
  AUDITOR: '감사 열람(auditor)',
  LEGAL_EDITOR: '법적 문서 편집(legal-editor)',
  LEGAL_APPROVER: '법적 문서 승인(legal-approver)',
  CONTENT_EDITOR: '콘텐츠 운영(content-editor)',
  SUPPORT_OPERATOR: '사건 처리(support-operator)',
  RETENTION_OFFICER: '보존 정보 담당(retention-officer)',
};

/** Report risk tiers as the home's operations summary names them. */
export const OPERATIONS_RISK_TIER_LABELS: Record<OperationsReportRiskTier, string> = {
  HIGH: '고위험',
  MEDIUM: '중위험',
  LOW: '저위험',
};

export const REQUEST_KIND_LABELS: Record<AccessRequest['kind'], string> = {
  ROLE_GRANT: '역할 부여',
  ROLE_REVOKE: '역할 회수',
};

export const REQUEST_STATUS_LABELS: Record<AccessRequest['status'], string> = {
  PENDING: '대기',
  APPROVED: '승인',
  REJECTED: '거절',
  CANCELLED: '취소',
  EXPIRED: '만료',
};

// Audit codes the screen knows by name; an unknown code is shown as it is (responses.ts).
const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOGIN: '로그인',
  LOGOUT: '로그아웃',
  SESSION_EXPIRED: '접속 만료',
  ACCOUNT_LOCKED: '계정 잠금',
  REAUTHENTICATE: '재인증',
  PASSKEY_REGISTER: 'passkey 등록',
  TOTP_ENROLL: 'TOTP 등록',
  RECOVERY_CODES_ISSUE: '복구 코드 발급',
  INVITATION_CREATE: '초대 생성',
  INVITATION_REVOKE: '초대 취소',
  INVITATION_ACCEPT: '초대 등록',
  ACCESS_REQUEST_CREATE: '권한 요청',
  ACCESS_REQUEST_APPROVE: '권한 요청 승인',
  ACCESS_REQUEST_REJECT: '권한 요청 거절',
  ACCESS_REQUEST_CANCEL: '권한 요청 취소',
  ROLE_GRANT: '역할 부여',
  ROLE_REVOKE: '역할 회수',
  ACCOUNT_DEACTIVATE: '계정 비활성화',
  PASSWORD_CHANGE: '비밀번호 변경',
  PASSWORD_RESET_ISSUE: '비밀번호 재설정 코드 발급',
  PASSWORD_RESET_COMPLETE: '비밀번호 재설정',
  OWNER_REVOKE: '앱 밖 owner 회수',
  AUDIT_REVIEW: '월 점검 기록',
  BOOTSTRAP_OWNER: '첫 owner 발급',
  LEGAL_DRAFT_CREATE: '법적 문서 초안 만들기',
  LEGAL_DRAFT_UPDATE: '법적 문서 초안 저장',
  LEGAL_DRAFT_DISCARD: '법적 문서 초안 버림',
  LEGAL_PUBLISH_REQUEST: '게시 요청',
  LEGAL_PUBLISH_APPROVE: '게시 승인',
  LEGAL_PUBLISH_REJECT: '게시 거절',
  LEGAL_WITHDRAW_REQUEST: '철회 요청',
  LEGAL_WITHDRAW_APPROVE: '철회 승인',
  LEGAL_WITHDRAW_REJECT: '철회 거절',
  LEGAL_REQUEST_CANCEL: '법적 문서 요청 취소',
  NOTICE_DRAFT_CREATE: '공지 초안 만들기',
  NOTICE_DRAFT_UPDATE: '공지 초안 저장',
  NOTICE_DRAFT_DISCARD: '공지 초안 버림',
  NOTICE_PUBLISH: '공지 게시',
  NOTICE_SCHEDULE_CANCEL: '공지 예약 취소',
  NOTICE_PUBLISHED_UPDATE: '게시한 공지 수정',
  NOTICE_WITHDRAW: '공지 내림',
  TARGET_VIEW: '대상 열람',
  RETENTION_DISCLOSURE_REQUEST: '보존 정보 열람 요청',
  RETENTION_HOLD_REQUEST: '보존 걸기 요청',
  RETENTION_HOLD_RELEASE_REQUEST: '보존 해제 요청',
  RETENTION_REQUEST_APPROVE: '보존 요청 승인',
  RETENTION_REQUEST_REJECT: '보존 요청 거절',
  RETENTION_REQUEST_CANCEL: '보존 요청 취소',
  RETENTION_DISCLOSE: '보존 정보 열람',
  RETENTION_HOLD_PLACE: '보존 걸기',
  RETENTION_HOLD_RELEASE: '보존 해제',
  RETENTION_LOOKUP: '보존 대상 찾기',
  SUPPORT_TICKET_REPLY: '문의 답변',
  SUPPORT_TICKET_RESOLVE: '문의 해결',
  SUPPORT_TICKET_CLOSE: '문의 닫기',
  APPEAL_DECIDE: '이의 결정',
  APPEAL_RECORD: '메일 이의 적기',
  REPORT_REVIEW_START: '신고 검토 시작',
  REPORT_DECIDE: '신고 결정',
  FAQ_DRAFT_CREATE: 'FAQ 초안 만들기',
  FAQ_DRAFT_UPDATE: 'FAQ 초안 저장',
  FAQ_PUBLISH: 'FAQ 게시',
  FAQ_PUBLISHED_UPDATE: '게시한 FAQ 수정',
  FAQ_WITHDRAW: 'FAQ 내림',
  USER_SESSIONS_END: '회원 접속 모두 끝내기',
  MODERATION_TERM_CREATE: '금칙어 추가',
  MODERATION_TERM_UPDATE: '금칙어 수정',
  NICKNAME_RECHECK: '닉네임 다시 검사',
  NICKNAME_REVIEW_DISMISS: '닉네임 검토 문제 없음',
  PROMOTION_LINK_CREATE: '홍보 링크 만들기',
  PROMOTION_LINK_END: '홍보 링크 끝내기',
  USER_ACADEMIC_GRANT: '회원 정보 변경 기회 열기',
  SANCTION_IMPOSE: '신고 없이 조치',
  SANCTION_REVOKE: '조치 취소',
  SANCTION_REPLACE: '조치 바꾸기',
  CONTENT_MEASURE_RESTORE: '가린 글·닉네임 되돌리기',
  USER_NICKNAME_ENFORCE: '회원 닉네임 바꾸기',
  USER_WITHDRAWAL_REQUEST: '회원 탈퇴 실행',
  MEMBER_FEEDBACK_NOTE_DELETE: '회원 의견 글 지우기',
};

/** A LOGIN row whose session is a recovery session, by its second factor (audit-display.ts). */
export const RECOVERY_LOGIN_LABELS: Record<'totp' | 'recovery_code', string> = {
  totp: '복구 로그인(TOTP)',
  recovery_code: '복구 로그인(복구 코드)',
};

const AUDIT_RESULT_LABELS: Record<string, string> = {
  SUCCEEDED: '성공',
  DENIED: '거부',
  FAILED: '실패',
};

const AUDIT_ACTOR_LABELS: Record<string, string> = {
  ADMIN: '운영자',
  SYSTEM: 'system',
  ANONYMOUS: '익명',
};

export function auditActionLabel(code: string): string {
  return AUDIT_ACTION_LABELS[code] ?? code;
}

export function auditResultLabel(code: string): string {
  return AUDIT_RESULT_LABELS[code] ?? code;
}

export function auditActorLabel(code: string): string {
  return AUDIT_ACTOR_LABELS[code] ?? code;
}

// Short names of the target kinds the API writes (backoffice-api `targetType`) for the audit table; the detail keeps the
// code.
const AUDIT_TARGET_LABELS: Record<string, string> = {
  ADMIN_ACCOUNT: '계정',
  ADMIN_APPROVAL_REQUEST: '권한 요청',
  ADMIN_INVITATION: '초대',
  ADMIN_PASSKEY_CREDENTIAL: 'passkey',
  ADMIN_ROLE_ASSIGNMENT: '역할 배정',
  ADMIN_SESSION: '접속',
  GLOBAL_NOTICE: '공지',
  LEGAL_DOCUMENT_DRAFT: '법적 문서 초안',
  LEGAL_DOCUMENT_VERSION: '법적 문서 판',
  MODERATION_TERM: '금칙어',
  PROMOTION_LINK: '홍보 링크',
  SUPPORT_TICKET: '문의',
  SUPPORT_FAQ_ARTICLE: 'FAQ',
  REPORT_CASE: '신고',
  SANCTION: '조치',
  CONTENT_MEASURE: '가린 글',
  RETAINED_IDENTITY: '보존 식별 정보',
  RETAINED_VAULT_OBJECT: '보관 객체',
  RETENTION_CASE: '보존 case',
  USER_ACCOUNT: '회원',
};

/** An audit row's target kind in a short Korean name; an unknown kind shows its code. */
export function auditTargetLabel(code: string): string {
  return AUDIT_TARGET_LABELS[code] ?? code;
}

/** Notice importance in the words the member screens use (notification-inbox.md NI-R7). */
export const NOTICE_SEVERITY_LABELS: Record<BackofficeNotice['severity'], string> = {
  INFO: '공지',
  WARNING: '확인 필요',
  MAINTENANCE: '점검',
  CRITICAL: '중요',
};

/** Where a notice stands now: its stored status read with its publication times. */
export const NOTICE_STAGE_LABELS: Record<NoticeStage, string> = {
  draft: '초안',
  scheduled: '예약',
  live: '게시 중',
  ended: '게시 끝',
  withdrawn: '내림',
};

// Member inquiries (support-communication.md SC-R1). The kinds use the words members choose from; a status says who is next.
export const SUPPORT_CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  ACCOUNT: '계정',
  SEASON: '시즌',
  MATCHING: '매칭',
  REPORT_OR_BLOCK: '신고·차단',
  APPEAL: '이의 신청',
  PRIVACY_REQUEST: '개인정보 요청',
  BUG: '오류 신고',
  OTHER: '기타',
};

export const SUPPORT_APPEAL_LABELS: Record<SupportAppealCategory, string> = {
  SANCTION: '이용 제한 조치',
  TEMPORARY_RESTRICTION: '임시 제한',
  REPORT_RESULT: '신고 처리 결과',
  CONTENT_ACTION: '게시물·대화 조치',
};

export const SUPPORT_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  OPEN: '새 문의',
  WAITING_OPERATOR: '답변 필요',
  WAITING_USER: '회원 답 기다림',
  RESOLVED: '해결',
  CLOSED: '닫힘',
};

/** An FAQ article is read by members or not; one taken down is a draft again. */
export type FaqState = 'draft' | 'published';

export function faqState({ published }: { readonly published: boolean }): FaqState {
  return published ? 'published' : 'draft';
}

export const FAQ_STATE_LABELS: Record<FaqState, string> = { draft: '초안', published: '게시 중' };

/** Where members meet an FAQ article (support-communication.md FAQ policy). */
export const FAQ_SURFACE_LABELS: Record<SupportFaqSurface, string> = {
  SUPPORT_CENTER: '고객센터',
  LANDING: '랜딩',
};

export const SUPPORT_SENDER_LABELS: Record<SupportMessageSenderType, string> = {
  USER: '회원',
  OPERATOR: '운영자',
  SYSTEM: 'system',
};

// Retained personal data (operator-access OA-R11, backoffice-api README §12).
export const RETENTION_REASON_LABELS: Record<RetentionAccessReason, string> = {
  LAW_ENFORCEMENT_REQUEST: '수사기관 요청',
  REPORT_REVIEW: '신고 검토',
  DISPUTE_RESPONSE: '분쟁 대응',
  ENFORCEMENT_REVIEW: '제재 검토',
  SECURITY_AUDIT: '보안 점검',
  RETENTION_EXPIRY_REVIEW: '보존 기한 검토',
};

/** Which document the number of a request names, by its reason. */
export const RETENTION_EVIDENCE_HINTS: Record<RetentionAccessReason, string> = {
  LAW_ENFORCEMENT_REQUEST: '영장이나 협조 공문의 문서 번호',
  REPORT_REVIEW: '검토하는 신고의 번호',
  DISPUTE_RESPONSE: '분쟁 조정이나 소송의 사건 번호',
  ENFORCEMENT_REVIEW: '검토하는 제재의 번호',
  SECURITY_AUDIT: '보안 점검 문서 번호',
  RETENTION_EXPIRY_REVIEW: '보존 기한 검토 문서 번호',
};

export const RETAINED_VAULT_TARGET_LABELS: Record<RetainedVaultObjectTarget, string> = {
  CHAT_MESSAGE_BODY: '채팅 메시지',
  CHAT_MESSAGE_SEGMENT: '채팅 대화 묶음',
  SEASON_PROFILE_HISTORY: '시즌 프로필 기록',
  MATCH_HISTORY_ENTRY: '매칭 기록',
  NICKNAME_AUDIT_EVENT: '닉네임 변경 기록',
  ACADEMIC_IDENTITY_AUDIT_EVENT: '단과대·출생 연도 변경 기록',
  AUTH_SECURITY_RECORD: '로그인·보안 기록',
};

export const RETAINED_IDENTITY_ITEM_LABELS: Record<RetainedIdentityItem, string> = {
  EMAIL: '이메일',
  ORIGINAL_USER_ID: '회원 id',
};

/** Why data is kept (the unreleased holds of a target). */
export const RETENTION_CASE_REASON_LABELS: Record<RetentionCaseReason, string> = {
  ACCOUNT_DELETION: '탈퇴',
  REPORT_REVIEW: '신고 검토',
  ENFORCEMENT_RECORD: '제재 기록',
  DISPUTE_RESPONSE: '분쟁 대응',
  LEGAL_HOLD: '법적 보존',
  CHAT_THREAD_ARCHIVE: '채팅 보관',
};

export const RETENTION_HOLD_REASON_LABELS: Record<RetentionHoldReason, string> = {
  LEGAL_HOLD: '법적 보존',
  DISPUTE_RESPONSE: '분쟁 대응',
  REPORT_REVIEW: '신고 검토',
  ENFORCEMENT_RECORD: '제재 기록',
};

export const RETENTION_LEGAL_HOLD_LABELS: Record<RetentionLegalHoldReason, string> = {
  LAW_ENFORCEMENT_REQUEST: '수사기관 요청',
  INTERNAL_DISPUTE_REVIEW: '내부 분쟁 검토',
  SAFETY_INCIDENT: '안전 사고',
  ADMIN_LEGAL_REVIEW: '법무 검토',
};

export const RETENTION_RELEASE_REASON_LABELS: Record<RetentionHoldReleaseReason, string> = {
  LEGAL_HOLD_LIFTED: '법적 보존이 끝남',
  DISPUTE_RESOLVED: '분쟁이 끝남',
  REPORT_CLOSED: '신고 처리가 끝남',
  REVIEW_ENDED: '검토 결과 더 보존하지 않음',
};

export const RETENTION_REJECT_REASON_LABELS: Record<RetentionRequestRejectReason, string> = {
  EVIDENCE_NOT_CONFIRMED: '근거 문서를 확인하지 못함',
  REASON_TARGET_MISMATCH: '사유와 대상이 맞지 않음',
  TARGET_TOO_BROAD: '대상이 너무 넓음',
  WRONG_TARGET: '대상이 잘못됨',
  DUPLICATE_REQUEST: '같은 요청이 있음',
};

// Public legal documents (backoffice-api README §8). The words follow the public screens and legal-basis LB-R6·LB-R10.
export const LEGAL_KIND_LABELS: Record<LegalDocumentKind, string> = {
  TERMS_OF_SERVICE: '이용약관',
  PRIVACY_POLICY: '개인정보 처리방침',
  PERSONAL_DATA_COLLECTION_USE_CONSENT: '개인정보 수집·이용 동의',
  AGE_14_OR_ABOVE_NOTICE: '만 14세 이상 확인',
};

export const LEGAL_NOTICE_CLASS_LABELS: Record<LegalNoticeClass, string> = {
  HISTORICAL: '이전 판 기록',
  INITIAL: '첫 게시',
  GENERAL: '일반',
  SIGNIFICANT: '중대',
};

export const LEGAL_DRAFT_STATUS_LABELS: Record<LegalDraftStatus, string> = {
  EDITING: '편집 중',
  PENDING_APPROVAL: '승인 대기',
  PUBLISHED: '게시됨',
  DISCARDED: '버림',
};

export const LEGAL_VERSION_STATE_LABELS: Record<LegalVersionState, string> = {
  scheduled: '시행 예정',
  current: '시행 중',
  previous: '이전 판',
  withdrawn: '철회',
};

export const LEGAL_REQUEST_KIND_LABELS: Record<LegalRequestKind, string> = {
  LEGAL_PUBLISH: '게시 요청',
  LEGAL_WITHDRAW: '철회 요청',
};

/** Why the decision checks refuse a request as of now (backoffice-api `legal-publication-policy.ts`). */
export const LEGAL_REFUSAL_LABELS: Record<
  LegalPublicationRefusal | LegalWithdrawalRefusal,
  string
> = {
  first_publication_exists:
    '이 문서는 이미 첫 게시가 있어 이전 판 기록이나 두 번째 첫 게시를 받지 않습니다.',
  first_publication_required: '첫 게시 전에는 일반·중대 판을 게시할 수 없습니다.',
  historical_not_before_approval: '이전 판 기록의 적용 끝은 승인일(KST) 전이어야 합니다.',
  historical_overlap: '다른 이전 판 기록과 적용기간이 겹칩니다.',
  initial_after_approval: '첫 게시의 시행일은 승인일(KST)과 같거나 앞이어야 합니다.',
  initial_not_after_history:
    '첫 게시의 시행일은 마지막 이전 판 기록의 적용 끝 다음 날이어야 합니다.',
  notice_too_short: `시행일이 너무 이릅니다. 일반은 승인일 + ${LEGAL_NOTICE_DAYS.GENERAL}일, 중대는 승인일 + ${LEGAL_NOTICE_DAYS.SIGNIFICANT}일부터입니다.`,
  scheduled_version_exists: '이 문서에 시행 예정 판이 이미 있습니다. 먼저 그 판을 철회하세요.',
  effective_date_taken: '같은 시행일의 판이 이미 있습니다.',
  not_withdrawable: '이전 판 기록과 첫 게시는 철회할 수 없습니다.',
  already_withdrawn: '이미 철회한 판입니다.',
  already_in_effect: '시행이 시작된 판은 철회할 수 없습니다.',
};
