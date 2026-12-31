// The retention catalogue rows for every Prisma model. Pure data: every module may read it (retention contract).
import {
  AUTH_EXPIRED_SESSION_RETENTION_DAYS,
  AUTH_LOGIN_ATTEMPT_RETENTION_DAYS,
  AUTH_SECURITY_EVENT_RETENTION_DAYS,
  AUTH_VERIFICATION_CODE_RETENTION_DAYS,
  AUTH_VERIFICATION_MAIL_RETENTION_DAYS,
  AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS,
  CHAT_REALTIME_REPLAY_WINDOW_DAYS,
  ONE_YEAR_DAYS,
  RETENTION_ACCESS_LOG_RETENTION_DAYS,
  SAFETY_RECORD_RETENTION_DAYS,
  SUPPORT_INCIDENT_TICKET_RETENTION_DAYS,
  SUPPORT_TICKET_RETENTION_DAYS,
  THREE_YEARS_DAYS,
} from './retention-periods.js';
import type {
  RetentionModelEntry,
  RetentionModelName,
  RetentionPrivilege,
  RetentionRule,
  RetentionWorkIssue,
} from './retention-catalogue.types.js';

const WORKER = 'retention_worker';

function withParent(parent: RetentionModelName, scope = '모든 행'): RetentionRule {
  return {
    scope,
    basis: { kind: 'parent', parent },
    period: { kind: 'with-parent' },
    action: 'cascade',
    execution: { kind: 'cascade', parent },
  };
}

function atWithdrawal(
  action: 'delete' | 'deidentify',
  privileges: readonly RetentionPrivilege[],
  scope = '탈퇴한 회원의 행',
): RetentionRule {
  return {
    scope,
    basis: { kind: 'event', event: 'account-withdrawal' },
    period: { kind: 'immediate' },
    action,
    execution: { kind: 'withdrawal', role: WORKER, privileges },
  };
}

function noneYet(
  issue: RetentionWorkIssue,
  firstDeadline: string,
  privileges: readonly RetentionPrivilege[] = ['DELETE'],
) {
  return { kind: 'none-yet', issue, firstDeadline, role: WORKER, privileges } as const;
}

function backoffice(
  step: string,
  sqlFile: string | null,
  privileges: readonly RetentionPrivilege[],
  role: 'backoffice_retention' | 'backoffice_runtime' = 'backoffice_retention',
): RetentionRule {
  return {
    scope: '백오피스 API 설정의 기한이 지난 행',
    basis: { kind: 'condition', description: '백오피스 API 정리 단계의 조건' },
    period: { kind: 'app-setting', owner: 'apps/backoffice-api' },
    action: privileges.includes('DELETE') ? 'delete' : 'deidentify',
    execution: { kind: 'backoffice', step, sqlFile, role, privileges },
  };
}

function reference(group: 'G24'): RetentionModelEntry {
  return {
    group,
    personalData: false,
    policyRows: [],
    privacyPolicyRows: [],
    rules: [],
    noRuleReason: '운영 기준 자료라 회원 개인정보가 없다',
  };
}

function productMetricTotals(): RetentionModelEntry {
  return {
    group: 'G26',
    personalData: false,
    policyRows: ['DR-R29'],
    privacyPolicyRows: [USAGE_STATISTICS],
    rules: [
      {
        scope: '센 하루나 한 주의 첫날부터 3년이 지난 합계',
        basis: { kind: 'column', column: 'startsOn', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'product-metrics',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  };
}

const ACCOUNT_ACTIVE = '계정·프로필 활성 정보';
const USAGE_STATISTICS = '서비스 이용 통계';
const SIGNUP_SOURCE = '가입 경로';
const RECOVERY_EMAIL = '복구 이메일(선택)';
const WITHDRAWAL_IDENTITY = '정상 탈퇴 식별 정보';
const AUTH_RECORDS = '로그인·인증·보안 기록';
const RETAINED_ACCOUNT_RECORDS = '신고·분쟁·제재 기록이 있는 탈퇴 계정의 이메일과 로그인·보안 기록';
const CONSENT_AND_NOTICE_MAIL =
  '약관 동의 기록과 안내 메일(비밀번호 변경, 약관·처리방침 개정) 발송 기록';
const WITHDRAWN_ACCOUNT = '탈퇴한 계정의 비식별 기록';
const VERIFICATION_MAIL = '인증 코드 메일 발송 기록';
const SAFETY_RECORDS = '매칭·신고 기록과 제재 등 운영 조치 기록';
const BLOCKS = '차단 기록';
const CHAT = '채팅 데이터';
const SYSTEM_ACCESS = '개인정보처리시스템 접속 기록';
const SUPPORT = '지원·문의 기록';
const INBOX = '알림함';
const NICKNAME_REVIEW = '닉네임 검토 기록';
const SEASON_DATA = '시즌 데이터';
const PAST_SEASON = '지난 시즌 프로필';
const REJOIN_RECORDS = '다시 가입한 계정에 이을 기록';
const WITHDRAWAL_REASONS = '탈퇴 이유(선택)';
const WITHDRAWAL_NOTES = '탈퇴할 때 직접 쓴 글(선택)';

export const RETENTION_MODEL_CATALOGUE = {
  // G01 계정 행·기본 정보·표시 identity
  UserAccount: {
    group: 'G01',
    personalData: true,
    policyRows: ['#1', '#5', 'DR-R15'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, WITHDRAWN_ACCOUNT],
    rules: [
      atWithdrawal('deidentify', ['UPDATE'], '탈퇴한 계정의 이메일'),
      {
        scope: '탈퇴 뒤 비식별 계정 행',
        basis: { kind: 'column', column: 'deletedAt', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'user-account',
          role: WORKER,
          privileges: ['DELETE'],
        },
        exceptions: ['open-report', 'legal-hold', 'linked-records'],
      },
    ],
  },
  UserProfileBasics: {
    group: 'G01',
    personalData: true,
    policyRows: ['#1', '#5'],
    privacyPolicyRows: [ACCOUNT_ACTIVE],
    rules: [atWithdrawal('delete', ['DELETE'], '탈퇴한 회원의 성별·캠퍼스')],
  },
  UserDisplayIdentity: {
    group: 'G01',
    personalData: true,
    policyRows: ['#1', '#5', 'DR-R15'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, WITHDRAWN_ACCOUNT],
    rules: [
      atWithdrawal('deidentify', ['UPDATE'], '탈퇴한 회원의 닉네임'),
      withParent('UserAccount'),
    ],
  },

  // G02 탈퇴 transaction이 지우는 자격 증명·학적
  UserPasswordCredential: {
    group: 'G02',
    personalData: true,
    policyRows: ['#1', '#5'],
    privacyPolicyRows: [ACCOUNT_ACTIVE],
    rules: [atWithdrawal('delete', ['DELETE'])],
  },
  UserAcademicIdentity: {
    group: 'G02',
    personalData: true,
    policyRows: ['#1', '#5'],
    privacyPolicyRows: [ACCOUNT_ACTIVE],
    rules: [atWithdrawal('delete', ['DELETE'])],
  },
  UserAcademicIdentityChangeAllowance: {
    group: 'G02',
    personalData: true,
    policyRows: ['#1', '#5'],
    privacyPolicyRows: [ACCOUNT_ACTIVE],
    rules: [atWithdrawal('delete', ['DELETE'])],
  },
  // The member's own deletion removes the row in its request as well (authentication AU-R159).
  UserRecoveryEmail: {
    group: 'G02',
    personalData: true,
    policyRows: ['DR-R25'],
    privacyPolicyRows: [RECOVERY_EMAIL],
    rules: [atWithdrawal('delete', ['DELETE'])],
  },
  NicknameReviewItem: {
    group: 'G02',
    personalData: true,
    policyRows: ['#5'],
    privacyPolicyRows: [NICKNAME_REVIEW],
    rules: [atWithdrawal('delete', ['DELETE'], '탈퇴한 회원의 닉네임 검토 기록')],
  },

  // G03 계정 변경 기록
  AccountChangeEvent: {
    group: 'G03',
    personalData: true,
    policyRows: ['DR-R10', 'DR-R15'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, WITHDRAWN_ACCOUNT],
    rules: [withParent('UserAccount')],
  },

  // G04 약관 동의 기록
  LegalAcceptanceRecord: {
    group: 'G04',
    personalData: true,
    policyRows: ['DR-R13', 'DR-R15'],
    privacyPolicyRows: [CONSENT_AND_NOTICE_MAIL, WITHDRAWN_ACCOUNT],
    rules: [withParent('UserAccount')],
  },

  // G05 닫은 첫 안내
  UserDismissedNotice: {
    group: 'G05',
    personalData: true,
    policyRows: ['DR-R21'],
    privacyPolicyRows: [ACCOUNT_ACTIVE],
    rules: [atWithdrawal('delete', ['DELETE'], '탈퇴한 회원이 닫은 안내')],
  },
  NoticeDismissal: {
    group: 'G05',
    personalData: true,
    policyRows: ['DR-R21'],
    privacyPolicyRows: [ACCOUNT_ACTIVE],
    rules: [atWithdrawal('delete', ['DELETE'], '탈퇴한 회원이 닫은 공지')],
  },

  // G06 닉네임·학적 변경 기록
  UserDisplayIdentityNicknameChangeEvent: {
    group: 'G06',
    personalData: true,
    policyRows: ['DR-R15'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, WITHDRAWN_ACCOUNT],
    rules: [
      {
        scope: '탈퇴한 회원의 이전·다음 닉네임',
        basis: { kind: 'event', event: 'account-withdrawal' },
        period: { kind: 'immediate' },
        action: 'vault',
        execution: {
          kind: 'archive-job',
          target: 'NICKNAME_AUDIT',
          role: WORKER,
          privileges: ['UPDATE'],
        },
      },
      withParent('UserAccount'),
    ],
  },
  UserAcademicIdentityChangeEvent: {
    group: 'G06',
    personalData: true,
    policyRows: ['DR-R15'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, WITHDRAWN_ACCOUNT],
    rules: [
      {
        scope: '탈퇴한 회원의 학적 변경 값',
        basis: { kind: 'event', event: 'account-withdrawal' },
        period: { kind: 'immediate' },
        action: 'vault',
        execution: {
          kind: 'archive-job',
          target: 'ACADEMIC_IDENTITY_AUDIT',
          role: WORKER,
          privileges: ['UPDATE'],
        },
      },
      withParent('UserAccount'),
    ],
  },

  // G07 탈퇴 식별 anchor
  RetainedIdentity: {
    group: 'G07',
    personalData: true,
    policyRows: ['#1', 'DR-R7', 'DR-R24'],
    privacyPolicyRows: [WITHDRAWAL_IDENTITY, RETAINED_ACCOUNT_RECORDS],
    rules: [
      {
        scope: '풀리지 않은 hold가 끝난 anchor',
        basis: { kind: 'column', column: 'disposeAfter', index: 'leading' },
        period: { kind: 'hold' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'retained-identity-anchor',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  RetainedIdentityHold: {
    group: 'G07',
    personalData: true,
    policyRows: ['DR-R7'],
    privacyPolicyRows: [WITHDRAWAL_IDENTITY],
    rules: [withParent('RetainedIdentity')],
  },

  // G08 제한 보관소
  RetainedVaultObject: {
    group: 'G08',
    personalData: true,
    policyRows: ['DR-R18', 'DR-R7', 'DR-R12', 'DR-R24'],
    privacyPolicyRows: [RETAINED_ACCOUNT_RECORDS, CHAT],
    rules: [
      {
        scope: '풀리지 않은 hold가 끝난 보관 객체',
        basis: { kind: 'column', column: 'disposeAfter', index: 'leading' },
        period: { kind: 'hold' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'retained-vault-object',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  RetainedVaultObjectHold: {
    group: 'G08',
    personalData: true,
    policyRows: ['DR-R7'],
    privacyPolicyRows: [RETAINED_ACCOUNT_RECORDS],
    rules: [withParent('RetainedVaultObject')],
  },
  RetentionCase: {
    group: 'G08',
    personalData: true,
    policyRows: ['DR-R7'],
    privacyPolicyRows: [RETAINED_ACCOUNT_RECORDS],
    rules: [
      {
        scope: '가리키는 hold도 신고도 없는 보존 case',
        basis: { kind: 'condition', description: '가리키는 hold·신고 없음' },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'retention-case',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },

  // G09 archive 작업·열람 기록·파기 기록
  ArchiveJob: {
    group: 'G09',
    personalData: true,
    policyRows: ['DR-R7'],
    privacyPolicyRows: [WITHDRAWAL_IDENTITY],
    rules: [
      {
        scope: '성공한 탈퇴 archive job',
        basis: { kind: 'condition', description: 'anchor와 함께' },
        period: { kind: 'hold' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'retained-identity-anchor',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      {
        scope: 'anchor가 지워진 뒤 성공한 탈퇴 archive job(끝나지 않은 job은 끝날 때까지 남음)',
        basis: { kind: 'condition', description: 'anchor 연결 없이 성공함' },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'detached-archive-job',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  RetentionAccessLog: {
    group: 'G09',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [
      {
        scope: '열람·거부 기록',
        basis: { kind: 'column', column: 'logRetentionHoldUntil', index: 'leading' },
        period: { kind: 'days', days: RETENTION_ACCESS_LOG_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'retention-access-log',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  DataDisposalRecord: {
    group: 'G09',
    personalData: false,
    policyRows: ['DR-R23'],
    privacyPolicyRows: [],
    rules: [
      {
        scope: '작업·날짜별 파기 기록',
        basis: { kind: 'column', column: 'disposalDate', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'data-disposal-record',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },

  // G10 로그인·인증·보안 기록
  LoginAttempt: {
    group: 'G10',
    personalData: true,
    policyRows: ['DR-R11'],
    privacyPolicyRows: [AUTH_RECORDS],
    rules: [
      {
        scope: '마지막 실패와 잠금이 지난 기록',
        basis: { kind: 'column', column: 'lastFailedAt', index: 'leading' },
        period: { kind: 'days', days: AUTH_LOGIN_ATTEMPT_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'auth-login-attempt',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      atWithdrawal('delete', ['DELETE'], '탈퇴한 이메일 주소의 기록'),
    ],
  },
  VerificationCode: {
    group: 'G10',
    personalData: true,
    policyRows: ['DR-R11'],
    privacyPolicyRows: [AUTH_RECORDS],
    rules: [
      {
        scope: '쓰이거나 만료된 code',
        basis: { kind: 'column', column: 'codeExpiresAt', index: 'leading' },
        period: { kind: 'days', days: AUTH_VERIFICATION_CODE_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'auth-verification-code',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      atWithdrawal('delete', ['DELETE'], '탈퇴한 이메일 주소의 code'),
    ],
  },
  VerificationCodeRequestLog: {
    group: 'G10',
    personalData: true,
    policyRows: ['DR-R11'],
    privacyPolicyRows: [AUTH_RECORDS],
    rules: [
      {
        scope: 'code 요청 기록',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'auth-verification-request-log',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      atWithdrawal('delete', ['DELETE'], '탈퇴한 이메일 주소의 요청 기록'),
    ],
  },
  AuthSession: {
    group: 'G10',
    personalData: true,
    policyRows: ['DR-R12'],
    privacyPolicyRows: [AUTH_RECORDS, RETAINED_ACCOUNT_RECORDS],
    rules: [
      {
        scope: '만료·종료된 세션',
        basis: { kind: 'column', column: 'expiresAt', index: 'leading' },
        period: { kind: 'days', days: AUTH_EXPIRED_SESSION_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'auth-expired-session',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      {
        scope: '탈퇴한 계정의 세션',
        basis: { kind: 'event', event: 'account-withdrawal' },
        period: { kind: 'immediate' },
        action: 'vault',
        execution: {
          kind: 'archive-job',
          target: 'AUTH_SECURITY_RECORD',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  AuthSecurityEvent: {
    group: 'G10',
    personalData: true,
    policyRows: ['DR-R12'],
    privacyPolicyRows: [AUTH_RECORDS, RETAINED_ACCOUNT_RECORDS],
    rules: [
      {
        scope: '보안 사건',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: AUTH_SECURITY_EVENT_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'auth-security-event',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      {
        scope: '탈퇴한 계정의 보안 사건',
        basis: { kind: 'event', event: 'account-withdrawal' },
        period: { kind: 'immediate' },
        action: 'vault',
        execution: {
          kind: 'archive-job',
          target: 'AUTH_SECURITY_RECORD',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },

  AuthRealtimeTicket: {
    group: 'G10',
    personalData: true,
    policyRows: ['DR-R12'],
    privacyPolicyRows: [AUTH_RECORDS],
    rules: [
      {
        // A used ticket is deleted when the socket handshake consumes it; only unused tickets reach this rule.
        scope: '쓰지 않고 만료된 실시간 연결 ticket',
        basis: { kind: 'column', column: 'expiresAt', index: 'leading' },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'auth-realtime-ticket',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      withParent('AuthSession', '지워진 세션의 ticket'),
      withParent('UserAccount', '지워진 계정의 ticket'),
    ],
  },

  // G11 인증·안내 메일 발송 기록
  AuthMailOutboxEvent: {
    group: 'G11',
    personalData: true,
    policyRows: ['DR-R13', 'DR-R15', 'DR-R19'],
    privacyPolicyRows: [CONSENT_AND_NOTICE_MAIL, VERIFICATION_MAIL, WITHDRAWN_ACCOUNT],
    rules: [
      {
        scope: '발송이 끝난 메일의 받는 주소 암호문',
        basis: { kind: 'event', event: 'mail-sent' },
        period: { kind: 'immediate' },
        action: 'deidentify',
        execution: {
          kind: 'dispatcher',
          owner: 'auth mail dispatcher',
          role: WORKER,
          privileges: ['UPDATE'],
        },
      },
      {
        scope: '인증 code 메일 행',
        basis: { kind: 'column', column: 'completedAt', index: 'leading' },
        period: { kind: 'days', days: AUTH_VERIFICATION_MAIL_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'auth-verification-mail',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      {
        scope: '안내 메일 행',
        basis: { kind: 'parent', parent: 'UserAccount' },
        period: { kind: 'with-parent' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'user-account',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },

  // G12 시즌 참여
  SeasonParticipant: {
    group: 'G12',
    personalData: true,
    policyRows: ['#2', '#5', 'DR-R17'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, SEASON_DATA, PAST_SEASON],
    rules: [
      {
        scope: '지난 시즌 참여',
        basis: { kind: 'column', column: 'seasonId', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: noneYet(1219, '첫 시즌 종료 뒤 3년'),
        exceptions: ['linked-records'],
      },
    ],
  },
  SeasonParticipantProfile: {
    group: 'G12',
    personalData: true,
    policyRows: ['#5', 'DR-R17'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, PAST_SEASON],
    rules: [
      atWithdrawal('deidentify', ['UPDATE'], '탈퇴한 회원의 현재 시즌 프로필'),
      withParent('SeasonParticipant'),
    ],
  },
  SeasonParticipantProfileHistory: {
    group: 'G12',
    personalData: true,
    policyRows: ['#5', 'DR-R17'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, PAST_SEASON],
    rules: [
      {
        scope: '탈퇴한 회원의 프로필 이력',
        basis: { kind: 'event', event: 'account-withdrawal' },
        period: { kind: 'immediate' },
        action: 'vault',
        execution: {
          kind: 'archive-job',
          target: 'SEASON_PROFILE_HISTORY',
          role: WORKER,
          privileges: ['UPDATE'],
        },
      },
      {
        scope: '지난 시즌 참여의 프로필 이력',
        basis: { kind: 'column', column: 'participantId', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: noneYet(1219, '첫 시즌 종료 뒤 3년'),
      },
    ],
  },
  SeasonParticipantLifecycleEvent: {
    group: 'G12',
    personalData: true,
    policyRows: ['#5', 'DR-R17'],
    privacyPolicyRows: [ACCOUNT_ACTIVE, PAST_SEASON],
    rules: [withParent('SeasonParticipant')],
  },

  // G13 매칭 요청·매칭·이력
  MatchRequest: {
    group: 'G13',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '만든 지 3년이 지난 요청',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: noneYet(1219, '첫 매칭 요청 뒤 3년'),
        exceptions: ['open-report', 'legal-hold'],
      },
    ],
  },
  ActiveMatch: {
    group: 'G13',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '만든 지 3년이 지난 매칭',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: noneYet(1219, '첫 매칭 뒤 3년'),
      },
    ],
  },
  ActiveMatchUnmatchRequest: {
    group: 'G13',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [withParent('ActiveMatch')],
  },
  ActiveMatchLifecycleEvent: {
    group: 'G13',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [withParent('ActiveMatch')],
  },
  SeasonMatchHistoryEntry: {
    group: 'G13',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '탈퇴한 회원이 든 이력',
        basis: { kind: 'event', event: 'account-withdrawal' },
        period: { kind: 'immediate' },
        action: 'vault',
        execution: {
          kind: 'archive-job',
          target: 'MATCH_HISTORY',
          role: WORKER,
          privileges: ['UPDATE'],
        },
      },
      {
        scope: '만든 지 3년이 지난 이력',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: noneYet(1219, '첫 이력 뒤 3년'),
      },
    ],
  },
  SeasonMatchHistoryEntryRetentionLink: {
    group: 'G13',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [withParent('SeasonMatchHistoryEntry')],
  },

  // G14 차단
  UserBlock: {
    group: 'G14',
    personalData: true,
    policyRows: ['DR-R16'],
    privacyPolicyRows: [BLOCKS],
    rules: [
      {
        scope: '풀었거나 한 명이 탈퇴한 차단',
        basis: { kind: 'column', column: 'unblockedAt', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'user-block',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  UserBlockEvent: {
    group: 'G14',
    personalData: true,
    policyRows: ['DR-R16'],
    privacyPolicyRows: [BLOCKS],
    rules: [withParent('UserBlock')],
  },

  // G15 신고·제재
  ReportCase: {
    group: 'G15',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '끝나고 만든 지 3년이 지난 신고',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: SAFETY_RECORD_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'report-case',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
        exceptions: ['open-report', 'legal-hold'],
      },
    ],
  },
  ReportCaseEvent: {
    group: 'G15',
    personalData: true,
    policyRows: ['#6'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [withParent('ReportCase')],
  },
  Sanction: {
    group: 'G15',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '끝났고 만든 지 3년이 지난 제재',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: SAFETY_RECORD_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'sanction',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
        exceptions: ['active-sanction'],
      },
    ],
  },
  SafetyRetentionRequest: {
    group: 'G15',
    personalData: true,
    policyRows: ['DR-R7'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '정리 작업이 처리한 보존 요청',
        basis: {
          kind: 'condition',
          description:
            '요청한 일(보존 hold 걸기·풀기, 재가입 제한 다시 정하기)을 마쳤거나 대상 식별 anchor가 없음',
        },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'dispatcher',
          owner: 'social-safety',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  },
  RegistrationBlock: {
    group: 'G15',
    personalData: true,
    policyRows: ['DR-R26'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '끝난 재가입 제한',
        basis: { kind: 'column', column: 'blockedUntil', index: 'leading' },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'registration-block',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  },
  AccountCarryover: {
    group: 'G15',
    personalData: true,
    policyRows: ['DR-R27'],
    privacyPolicyRows: [REJOIN_RECORDS],
    rules: [
      {
        scope: '탈퇴 후 3년이 지난 이은 계정 연결 값',
        basis: { kind: 'column', column: 'keepUntil', index: 'leading' },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'account-carryover',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
      {
        scope: '이을 기록이 남지 않은 이은 계정 연결 값',
        basis: {
          kind: 'condition',
          description: '세는 조치·열린 신고·유효한 차단·끝나지 않은 시즌의 철회가 없음',
        },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'account-carryover',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  },
  ParticipantVisibilityHold: {
    group: 'G15',
    personalData: true,
    policyRows: ['DR-R5', 'DR-R17'],
    privacyPolicyRows: [SAFETY_RECORDS, PAST_SEASON],
    rules: [
      withParent('SeasonParticipant', '지워지는 시즌 참여의 숨김'),
      withParent('Sanction', '지워지는 제재의 숨김'),
    ],
  },
  ContentMeasure: {
    group: 'G15',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '만든 지 3년이 지난 임시조치',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: SAFETY_RECORD_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'content-measure',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  },

  // G16 북마크
  UserBookmark: {
    group: 'G16',
    personalData: true,
    policyRows: ['#2'],
    privacyPolicyRows: [SEASON_DATA],
    rules: [
      {
        scope: '시즌이 끝난 북마크',
        basis: { kind: 'column', column: 'seasonId', index: 'leading' },
        period: { kind: 'season-end' },
        action: 'delete',
        execution: noneYet(1219, '첫 북마크의 시즌 종료일'),
      },
    ],
  },

  // G17 대화
  ConversationThread: {
    group: 'G17',
    personalData: true,
    policyRows: ['DR-R18'],
    privacyPolicyRows: [CHAT],
    rules: [
      {
        scope: '보관으로 바뀐 지 3년이 지난 대화',
        basis: { kind: 'column', column: 'archivedAt', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: noneYet(1219, '첫 보관 전환 뒤 3년'),
        exceptions: ['open-report', 'legal-hold'],
      },
    ],
  },
  ConversationThreadMember: {
    group: 'G17',
    personalData: true,
    policyRows: ['DR-R18'],
    privacyPolicyRows: [CHAT],
    rules: [withParent('ConversationThread')],
  },
  ConversationThreadLifecycleEvent: {
    group: 'G17',
    personalData: true,
    policyRows: ['DR-R18'],
    privacyPolicyRows: [CHAT],
    rules: [withParent('ConversationThread')],
  },
  ConversationMessage: {
    group: 'G17',
    personalData: true,
    policyRows: ['DR-R18'],
    privacyPolicyRows: [CHAT],
    rules: [
      {
        scope: '보관으로 바뀐 대화의 원문',
        basis: { kind: 'condition', description: '보관 전환 뒤 원문을 옮기지 않은 대화' },
        period: { kind: 'immediate' },
        action: 'vault',
        execution: noneYet(1219, '첫 보관 전환 즉시', ['UPDATE']),
      },
      withParent('ConversationThread'),
    ],
  },

  // G18 채팅 실시간 전달 기록. 채팅과 매칭이 닫힌 동안에는 아래 dispatcher를 등록하지 않고 새 행도 생기지 않는다.
  // 둘 가운데 하나를 여는 변경이 이 기록을 지울 작업을 함께 등록한다(DR-R22).
  ChatRealtimeOutboxEvent: {
    group: 'G18',
    personalData: true,
    policyRows: ['DR-R22'],
    privacyPolicyRows: [CHAT],
    rules: [
      {
        scope: '재전송 창이 지난 사건',
        basis: {
          kind: 'column',
          column: 'occurredAt',
          index: { exception: '재전송 창 7일 분량만 남는 table이라 순차 조회로 지운다' },
        },
        period: { kind: 'days', days: CHAT_REALTIME_REPLAY_WINDOW_DAYS },
        action: 'delete',
        execution: {
          kind: 'dispatcher',
          owner: 'chat realtime dispatcher',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  ChatRealtimeEventRecipient: {
    group: 'G18',
    personalData: true,
    policyRows: ['DR-R22'],
    privacyPolicyRows: [CHAT],
    rules: [withParent('ChatRealtimeOutboxEvent')],
  },

  // G19 문의
  SupportTicket: {
    group: 'G19',
    personalData: true,
    policyRows: ['#8'],
    privacyPolicyRows: [SUPPORT],
    rules: [
      {
        scope: '종결 뒤 1년이 지난 일반 문의(신고·차단·이의 신청 분류 제외)',
        basis: { kind: 'column', column: 'closedAt', index: 'leading' },
        period: { kind: 'days', days: SUPPORT_TICKET_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'support-ticket',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
      {
        scope: '종결 뒤 3년이 지난 신고·차단·이의 신청 문의',
        basis: { kind: 'column', column: 'closedAt', index: 'leading' },
        period: { kind: 'days', days: SUPPORT_INCIDENT_TICKET_RETENTION_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'support-incident-ticket',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  SupportTicketMessage: {
    group: 'G19',
    personalData: true,
    policyRows: ['#8'],
    privacyPolicyRows: [SUPPORT],
    rules: [withParent('SupportTicket')],
  },

  // G20 알림함
  UserNotification: {
    group: 'G20',
    personalData: true,
    policyRows: ['#9'],
    privacyPolicyRows: [INBOX],
    rules: [
      {
        scope: '만들거나 읽은 지 1년이 지난 알림',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: ONE_YEAR_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'user-notification',
          role: WORKER,
          privileges: ['DELETE'],
        },
      },
    ],
  },
  NotificationOutboxEvent: {
    group: 'G20',
    personalData: true,
    policyRows: ['DR-R22'],
    privacyPolicyRows: [INBOX],
    rules: [
      {
        scope: '발행이 끝난 알림의 발행 대기열 행',
        basis: { kind: 'event', event: 'notification-published' },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'dispatcher',
          owner: 'notification outbox dispatcher',
          role: 'app_runtime',
          privileges: ['DELETE'],
        },
      },
      withParent('UserNotification'),
    ],
  },
  NotificationMailOutboxEvent: {
    group: 'G20',
    personalData: true,
    policyRows: ['DR-R22'],
    privacyPolicyRows: [INBOX],
    rules: [
      {
        scope: '보냈거나 보내지 않기로 한 알림 메일의 대기열 행',
        basis: { kind: 'event', event: 'mail-sent' },
        period: { kind: 'immediate' },
        action: 'delete',
        execution: {
          kind: 'dispatcher',
          owner: 'notification mail dispatcher',
          role: 'app_runtime',
          privileges: ['DELETE'],
        },
      },
      withParent('UserNotification'),
    ],
  },
  SocketIoAttachment: {
    group: 'G20',
    personalData: true,
    policyRows: ['DR-R22'],
    privacyPolicyRows: [INBOX],
    rules: [
      {
        scope: '30초가 지난 Socket.IO adapter 첨부',
        basis: {
          kind: 'column',
          column: 'created_at',
          index: { exception: '길어야 약 1분 분량만 남는 table이라 순차 조회로 지운다' },
        },
        period: { kind: 'app-setting', owner: 'Socket.IO Postgres adapter cleanupInterval' },
        action: 'delete',
        execution: {
          kind: 'dispatcher',
          owner: 'Socket.IO Postgres adapter',
          role: 'app_runtime',
          privileges: ['DELETE'],
        },
      },
    ],
  },

  // G22 시즌 운영 감사
  SeasonOperationAuditEvent: {
    group: 'G22',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SAFETY_RECORDS],
    rules: [
      {
        scope: '만든 지 3년이 지난 감사 기록',
        basis: {
          kind: 'column',
          column: 'createdAt',
          index: { exception: '시즌 운영자 조치만 쌓이는 작은 table이라 순차 조회로 지운다' },
        },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: noneYet(1219, '첫 운영 조치 뒤 3년'),
      },
    ],
  },

  // G23 관리자 계정·감사(백오피스 API가 지움, 기간은 그 앱 설정)
  AdminAccount: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [
      backoffice('account_anonymization', 'anonymizeDeactivatedAdminAccounts.sql', ['UPDATE']),
    ],
  },
  AdminPasswordCredential: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('account deactivation', null, ['DELETE'], 'backoffice_runtime')],
  },
  AdminPasskeyCredential: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('account deactivation', null, ['DELETE'], 'backoffice_runtime')],
  },
  AdminTotpCredential: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('account deactivation', null, ['DELETE'], 'backoffice_runtime')],
  },
  AdminRecoveryCode: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('account deactivation', null, ['DELETE'], 'backoffice_runtime')],
  },
  AdminInvitation: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('invitations', 'pruneEndedAdminInvitations.sql', ['DELETE'])],
  },
  AdminPasswordReset: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('password_resets', 'pruneEndedAdminPasswordResets.sql', ['DELETE'])],
  },
  AdminSession: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('sessions', 'pruneEndedAdminSessions.sql', ['DELETE'])],
  },
  AdminWebAuthnChallenge: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R6'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('webauthn_challenges', 'pruneEndedAdminWebAuthnChallenges.sql', ['DELETE'])],
  },
  AdminRoleAssignment: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('role_assignments', 'purgeRevokedAdminRoleAssignments.sql', ['DELETE'])],
  },
  AdminApprovalRequest: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('approval_requests', 'purgeClosedAdminApprovalRequests.sql', ['DELETE'])],
  },
  AdminAuditEvent: {
    group: 'G23',
    personalData: true,
    policyRows: ['DR-R5'],
    privacyPolicyRows: [SYSTEM_ACCESS],
    rules: [backoffice('audit_events', 'purgeExpiredAdminAuditEvents.sql', ['DELETE'])],
  },

  // G24 운영 기준 자료
  CampusMaster: reference('G24'),
  CollegeMaster: reference('G24'),
  Dormitory: reference('G24'),
  Season: reference('G24'),
  SeasonDormitoryOperation: reference('G24'),
  SupportFaqArticle: reference('G24'),
  SupportFaqPlacement: reference('G24'),
  LegalDocumentVersion: reference('G24'),
  LegalRevisionNotice: reference('G24'),
  LegalDocumentDraft: reference('G24'),
  GlobalNotice: reference('G24'),
  ModerationTerm: reference('G24'),
  PromotionLink: reference('G24'),

  // G25 회원 의견 건수와 글
  MemberFeedbackPeriod: {
    group: 'G25',
    personalData: false,
    policyRows: ['DR-R28'],
    privacyPolicyRows: [WITHDRAWAL_REASONS],
    rules: [
      {
        scope: '끝난 회원 의견 기간',
        basis: { kind: 'column', column: 'endsOn', index: 'leading' },
        period: { kind: 'days', days: THREE_YEARS_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'member-feedback',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  },
  MemberFeedbackCount: {
    group: 'G25',
    personalData: false,
    policyRows: ['DR-R28'],
    privacyPolicyRows: [WITHDRAWAL_REASONS],
    rules: [withParent('MemberFeedbackPeriod')],
  },
  MemberFeedbackNote: {
    group: 'G25',
    personalData: true,
    policyRows: ['DR-R31'],
    privacyPolicyRows: [WITHDRAWAL_NOTES],
    rules: [
      {
        scope: '끝난 회원 의견 기간의 글',
        basis: { kind: 'parent', parent: 'MemberFeedbackPeriod' },
        period: { kind: 'days', days: ONE_YEAR_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'member-feedback-note',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  },

  // G26 서비스 이용 통계와 가입 경로
  ProductMetricCount: productMetricTotals(),
  ProductMetricCohort: productMetricTotals(),
  ProductMetricPeriod: productMetricTotals(),
  SignupAttribution: {
    group: 'G26',
    personalData: true,
    policyRows: ['DR-R30'],
    privacyPolicyRows: [SIGNUP_SOURCE],
    rules: [
      atWithdrawal('delete', ['SELECT', 'DELETE']),
      {
        scope: '가입한 지 1년이 지난 가입 경로와, 탈퇴한 뒤에도 남은 가입 경로',
        basis: { kind: 'column', column: 'createdAt', index: 'leading' },
        period: { kind: 'days', days: ONE_YEAR_DAYS },
        action: 'delete',
        execution: {
          kind: 'sweep-task',
          task: 'signup-attributions',
          role: WORKER,
          privileges: ['SELECT', 'DELETE'],
        },
      },
    ],
  },
} as const satisfies Readonly<Record<RetentionModelName, RetentionModelEntry>>;
