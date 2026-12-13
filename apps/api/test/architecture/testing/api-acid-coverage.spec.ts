import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const apiRoot = process.cwd();
const sourceRoot = join(apiRoot, 'src');

const allowedCoverageClasses = [
  'transaction-atomicity',
  'concurrency-race',
  'stale-state-recheck',
  'side-effect-rollback',
  'retention-archive',
  'wrapper-contract',
  'transaction-infrastructure',
] as const;

type CoverageClass = (typeof allowedCoverageClasses)[number];

interface AcidCoverageEntry {
  path: string;
  owner: string;
  coverageClass: CoverageClass;
  coverageRefs: readonly string[];
  rationale: string;
}

const acidCoverageInventory: readonly AcidCoverageEntry[] = [
  entry({
    path: 'src/auth/credentials/change-password.command.ts',
    owner: 'auth/credentials',
    coverageClass: 'stale-state-recheck',
    coverageRefs: [
      'src/auth/credentials/change-password.command.spec.ts',
      'test/integration/auth/auth-lifecycle.integration.spec.ts',
    ],
    rationale: '비밀번호 변경은 현재 credential 상태를 transaction 내부에서 재확인해야 한다.',
  }),
  entry({
    path: 'src/auth/credentials/reset-password.command.ts',
    owner: 'auth/credentials',
    coverageClass: 'transaction-atomicity',
    coverageRefs: [
      'src/auth/credentials/reset-password.command.spec.ts',
      'test/integration/auth/auth-lifecycle.integration.spec.ts',
    ],
    rationale: 'reset token consume과 credential update가 부분 적용 없이 함께 완료되어야 한다.',
  }),
  entry({
    path: 'src/account-lifecycle/registration/signup.command.ts',
    owner: 'account-lifecycle/registration',
    coverageClass: 'transaction-atomicity',
    coverageRefs: [
      'src/account-lifecycle/registration/signup.command.spec.ts',
      'test/integration/auth/auth-lifecycle.integration.spec.ts',
    ],
    rationale: 'signup user/profile 초기 row는 동일 transaction에서 생성되어야 한다.',
  }),
  entry({
    path: 'src/auth/sessions/auth-session.repository.ts',
    owner: 'auth/sessions',
    coverageClass: 'wrapper-contract',
    coverageRefs: [
      'src/auth/sessions/auth-session.service.spec.ts',
      'test/integration/auth/auth-lifecycle.integration.spec.ts',
      'test/integration/auth/reconsent-gate-concurrency.integration.spec.ts',
    ],
    rationale:
      'session repository는 Prisma transaction wrapper를 session command에 전달하고, 확인 시각이 지난 재동의 표시 재판정을 한 transaction에서 판정·쓴다.',
  }),
  entry({
    path: 'src/auth/sessions/issue-session.command.ts',
    owner: 'auth/sessions',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/auth/sessions/auth-session.service.spec.ts',
      'test/integration/auth/reconsent-gate-concurrency.integration.spec.ts',
    ],
    rationale:
      '로그인 session 발급은 재동의 판정과 session insert를 한 transaction에 둬, 사이에 commit한 동의가 지운 표시를 다시 쓰지 않는다.',
  }),
  entry({
    path: 'src/auth/sessions/renew-session.command.ts',
    owner: 'auth/sessions',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/auth/sessions/auth-session.service.spec.ts',
      'test/integration/auth/auth-lifecycle.integration.spec.ts',
    ],
    rationale:
      'session renewal rotation/reuse detection은 동시 renewal이 deterministic하게 닫혀야 한다.',
  }),
  entry({
    path: 'src/auth/verification/challenge/auth-verification-challenge.repository.ts',
    owner: 'auth/verification/challenge',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/auth/verification/challenge/auth-verification-challenge.repository.spec.ts',
      'test/integration/auth/verification/verification-lifecycle.integration.spec.ts',
    ],
    rationale:
      'verification challenge의 verified+grant issue와 attempt consume은 repository transaction에서 동시 race를 닫는다.',
  }),
  entry({
    path: 'src/auth/verification/request/auth-verification-request.repository.ts',
    owner: 'auth/verification/request',
    coverageClass: 'concurrency-race',
    coverageRefs: ['test/integration/auth/verification/verification-lifecycle.integration.spec.ts'],
    rationale:
      'verification request는 purpose별 advisory lock 안에서 rate limit 확인, request log, security event, code와 mail outbox append를 원자적으로 완료한다.',
  }),
  entry({
    path: 'src/auth/mail/auth-mail-outbox.repository.ts',
    owner: 'auth/mail',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/auth/mail/auth-mail-outbox.repository.spec.ts',
      'test/integration/auth/verification/verification-lifecycle.integration.spec.ts',
    ],
    rationale:
      'mail outbox claim과 delivery terminal transition은 worker race에서도 outbox와 verification code 상태를 함께 일관되게 닫아야 한다.',
  }),
  entry({
    path: 'src/chat/application/chat.service.ts',
    owner: 'chat/application',
    coverageClass: 'wrapper-contract',
    coverageRefs: [
      'src/chat/application/chat.service.spec.ts',
      'test/integration/chat/chat-lifecycle.integration.spec.ts',
    ],
    rationale: 'ChatService는 command dependency에 transaction wrapper를 주입하는 facade 경계다.',
  }),
  entry({
    path: 'src/chat/commands/chat-command.types.ts',
    owner: 'chat/commands',
    coverageClass: 'wrapper-contract',
    coverageRefs: [
      'src/chat/commands/send-message.command.spec.ts',
      'src/chat/application/chat.service.spec.ts',
    ],
    rationale: 'command dependency contract가 transaction callback shape를 고정한다.',
  }),
  entry({
    path: 'src/chat/commands/leave-thread.command.ts',
    owner: 'chat/commands',
    coverageClass: 'stale-state-recheck',
    coverageRefs: [
      'src/chat/commands/leave-thread.command.spec.ts',
      'test/integration/chat/chat-lifecycle.integration.spec.ts',
    ],
    rationale: 'thread leave는 권한과 thread 상태를 mutation 직전에 다시 확인해야 한다.',
  }),
  entry({
    path: 'src/chat/commands/send-message.command.ts',
    owner: 'chat/commands',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/chat/commands/send-message.command.spec.ts',
      'test/integration/chat/chat-lifecycle.integration.spec.ts',
    ],
    rationale:
      'message insert와 realtime/outbox side effect가 ghost row 없이 함께 처리되어야 한다.',
  }),
  entry({
    path: 'src/chat/commands/update-read-marker.command.ts',
    owner: 'chat/commands',
    coverageClass: 'stale-state-recheck',
    coverageRefs: [
      'src/chat/commands/update-read-marker.command.spec.ts',
      'test/integration/chat/chat-lifecycle.integration.spec.ts',
    ],
    rationale:
      'read marker update는 thread membership과 message visibility를 transaction 경계에서 확인한다.',
  }),
  entry({
    path: 'src/chat/lifecycle/chat-season-lifecycle.service.ts',
    owner: 'chat/lifecycle',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/chat/lifecycle/chat-season-lifecycle.service.spec.ts',
      'test/integration/seasons/season-transition.integration.spec.ts',
    ],
    rationale: 'season close/open lifecycle은 thread state transition을 중복 없이 적용해야 한다.',
  }),
  entry({
    path: 'src/chat/retention/chat-retention-targets.ts',
    owner: 'chat/retention',
    coverageClass: 'retention-archive',
    coverageRefs: [
      'src/chat/retention/chat-retention-targets.spec.ts',
      'test/integration/retention/retention-lifecycle.integration.spec.ts',
    ],
    rationale:
      'chat identity link review job은 claimed work item별 retained body review를 transaction 단위로 처리한다.',
  }),
  entry({
    path: 'src/chat/retention/thread-retention-archive.handler.ts',
    owner: 'chat/retention',
    coverageClass: 'retention-archive',
    coverageRefs: ['test/integration/retention/retention-lifecycle.integration.spec.ts'],
    rationale:
      'thread retention archive는 retained vault write와 source redaction을 같은 archive transaction에 묶는다.',
  }),
  entry({
    path: 'src/legal/commands/legal-reconsent.command.ts',
    owner: 'legal',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/legal/contracts/legal-public-reading.spec.ts',
      'test/integration/legal/legal-reconsent.integration.spec.ts',
    ],
    rationale:
      '재동의는 대기 판 확인과 AGREE 기록이 함께 완료되어야 하고, 같은 회원의 동시 제출은 하나만 기록된다.',
  }),
  entry({
    path: 'src/legal/commands/legal-revision-notice.command.ts',
    owner: 'legal',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/lifecycle/adapters/lifecycle-sweep-tasks.adapter.spec.ts',
      'test/integration/legal/legal-revision-notice.integration.spec.ts',
    ],
    rationale:
      '개정 안내는 판마다 회원 메일 outbox 행과 안내 기록 한 행이 함께 완료되어야 하고, 동시 sweep도 한 판에 한 번만 대기열에 넣는다.',
  }),
  entry({
    path: 'src/matches/active/commands/cancel-unmatch-request.command.ts',
    owner: 'matches/active',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/matches/active/commands/unmatch-command-flow.spec.ts',
      'test/integration/matches/unmatch.integration.spec.ts',
    ],
    rationale:
      'unmatch cancel은 pending request 상태를 transaction 안에서 deterministic하게 해소한다.',
  }),
  entry({
    path: 'src/matches/active/commands/request-unmatch.command.ts',
    owner: 'matches/active',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/matches/active/commands/unmatch-command-flow.spec.ts',
      'test/integration/matches/unmatch.integration.spec.ts',
    ],
    rationale: 'unmatch request는 중복 요청과 active match 상태 race를 닫아야 한다.',
  }),
  entry({
    path: 'src/matches/active/lifecycle/active-match-lifecycle-sweep.service.ts',
    owner: 'matches/active-lifecycle',
    coverageClass: 'retention-archive',
    coverageRefs: [
      'src/matches/active/lifecycle/active-match-lifecycle-sweep.service.spec.ts',
      'test/integration/matches/unmatch.integration.spec.ts',
    ],
    rationale:
      'active match lifecycle sweep는 terminal transition과 history side effect를 중복 없이 적용한다.',
  }),
  entry({
    path: 'src/matches/history/application/match-history-materialization.service.ts',
    owner: 'matches/history',
    coverageClass: 'transaction-atomicity',
    coverageRefs: [
      'src/matches/history/application/match-history-materialization.service.spec.ts',
      'test/integration/matches/match-history.integration.spec.ts',
    ],
    rationale:
      'match history rebuild/materialization은 source read와 snapshot write가 같은 transaction에 묶여야 한다.',
  }),
  entry({
    path: 'src/matches/history/retention/match-history-archive.handler.ts',
    owner: 'matches/history-retention',
    coverageClass: 'retention-archive',
    coverageRefs: [
      'src/matches/history/application/match-history-materialization.service.spec.ts',
      'test/integration/retention/retention-lifecycle.integration.spec.ts',
    ],
    rationale:
      'match history retention archive는 retained vault write와 redaction을 atomic하게 보존한다.',
  }),
  entry({
    path: 'src/matches/overview/match-overview.query.ts',
    owner: 'matches/overview',
    coverageClass: 'transaction-atomicity',
    coverageRefs: ['src/matches/overview/match-overview.query.spec.ts'],
    rationale:
      'current request expiry와 ACTIVE relation projection은 같은 serializable snapshot으로 읽어야 한다.',
  }),
  entry({
    path: 'src/matches/requests/commands/accept-match-request.command.ts',
    owner: 'matches/requests',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/matches/requests/commands/match-request-command-flow.spec.ts',
      'test/integration/matches/matches.integration.spec.ts',
      'test/integration/matches/match-request-block.integration.spec.ts',
    ],
    rationale:
      'request accept는 competing accept/terminal transition race를 transaction 안에서 닫고, lock 뒤 두 참가자 사이 활성 차단을 다시 확인한다.',
  }),
  entry({
    path: 'src/matches/requests/commands/create-match-request.command.ts',
    owner: 'matches/requests',
    coverageClass: 'stale-state-recheck',
    coverageRefs: [
      'src/matches/requests/commands/match-request-command-flow.spec.ts',
      'test/integration/matches/matches.integration.spec.ts',
      'test/integration/matches/match-request-block.integration.spec.ts',
    ],
    rationale:
      'request create는 participant visibility/eligibility와 두 사용자 사이 활성 차단을 mutation 직전에 다시 확인한다.',
  }),
  entry({
    path: 'src/matches/requests/commands/resolve-terminal-match-request.command.ts',
    owner: 'matches/requests',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/matches/requests/commands/match-request-command-flow.spec.ts',
      'test/integration/matches/matches.integration.spec.ts',
    ],
    rationale: 'terminal request resolution은 duplicate terminal writes와 status race를 닫는다.',
  }),
  entry({
    path: 'src/notifications/campaigns/notification-campaign-fanout.service.ts',
    owner: 'notifications/campaigns',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/notifications/campaigns/notification-campaign-bounds.spec.ts',
      'test/integration/notifications/notifications.integration.spec.ts',
    ],
    rationale:
      'campaign fanout은 notification/outbox materialization이 bounded batch 단위로 원자 처리되어야 한다.',
  }),
  entry({
    path: 'src/notifications/commands/materialize-profile-mismatch-feedback.command.ts',
    owner: 'notifications/commands',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/notifications/commands/create-notification.command.spec.ts',
      'test/integration/notifications/notifications.integration.spec.ts',
    ],
    rationale:
      'profile mismatch feedback notification은 report candidate consumption과 notification write를 함께 처리한다.',
  }),
  entry({
    path: 'src/platform/database/prisma.service.ts',
    owner: 'platform/database',
    coverageClass: 'transaction-infrastructure',
    coverageRefs: [
      'src/platform/database/prisma.service.spec.ts',
      'test/integration/platform/serializable-transaction-retry.integration.spec.ts',
      'test/integration/platform/time-boundary.integration.spec.ts',
    ],
    rationale:
      'PrismaService가 Serializable isolation과 충돌 재시도·재시도 소진 contract의 source of truth다.',
  }),
  entry({
    path: 'src/retention/retained-identities/retained-identity.service.ts',
    owner: 'retention/retained-identities',
    coverageClass: 'wrapper-contract',
    coverageRefs: [
      'src/retention/retained-identities/retained-identity-disposal.service.spec.ts',
      'test/integration/account-lifecycle/account-deletion.integration.spec.ts',
    ],
    rationale:
      'retained identity owner는 snapshot creation transaction을 account deletion flow에 제공한다.',
  }),
  entry({
    path: 'src/season-participants/deregistration/deregister-season-participant.command.ts',
    owner: 'season-participants/deregistration',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/season-participants/deregistration/deregister-season-participant.command.spec.ts',
      'test/integration/season-participants/season-registration-lifecycle.integration.spec.ts',
    ],
    rationale:
      'deregistration은 participant close와 match/chat side effects를 ghost row 없이 처리해야 한다.',
  }),
  entry({
    path: 'src/season-participants/dormitory-selection/update-dormitory-selection.command.ts',
    owner: 'season-participants/dormitory-selection',
    coverageClass: 'stale-state-recheck',
    coverageRefs: [
      'src/season-participants/dormitory-selection/dormitory-selection.use-case.spec.ts',
      'test/integration/season-participants/season-registration-lifecycle.integration.spec.ts',
    ],
    rationale:
      'dormitory selection update는 current participant 상태를 transaction 내부에서 fail-closed로 확인한다.',
  }),
  entry({
    path: 'src/season-participants/lifecycle/backfill-current-season-participants.command.ts',
    owner: 'season-participants/lifecycle',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/season-participants/lifecycle/backfill-current-season-participants.command.spec.ts',
      'test/integration/season-participants/season-registration-lifecycle.integration.spec.ts',
    ],
    rationale:
      'current season participant backfill은 중복 container 생성 없이 current participation을 복구한다.',
  }),
  entry({
    path: 'src/season-participants/profile-draft/upsert-season-profile-draft.command.ts',
    owner: 'season-participants/profile-draft',
    coverageClass: 'stale-state-recheck',
    coverageRefs: [
      'src/season-participants/profile-draft/upsert-season-profile-draft.command.spec.ts',
      'test/integration/season-participants/season-registration-lifecycle.integration.spec.ts',
    ],
    rationale:
      'profile draft upsert는 participant eligibility와 draft completeness를 mutation 직전에 확인한다.',
  }),
  entry({
    path: 'src/season-participants/registration/finalize-season-registration.command.ts',
    owner: 'season-participants/registration',
    coverageClass: 'concurrency-race',
    coverageRefs: [
      'src/season-participants/registration/finalize-season-registration.command.spec.ts',
      'test/integration/season-participants/season-registration-lifecycle.integration.spec.ts',
    ],
    rationale:
      'registration finalize는 동일 user/season 중복 등록과 readiness race를 Serializable transaction으로 닫는다.',
  }),
  entry({
    path: 'src/season-participants/retention/season-profile-history-archive.handler.ts',
    owner: 'season-participants/retention',
    coverageClass: 'retention-archive',
    coverageRefs: ['test/integration/retention/retention-lifecycle.integration.spec.ts'],
    rationale:
      'season profile history archive는 source history redaction과 retained vault payload를 atomic하게 묶는다.',
  }),
  entry({
    path: 'src/social-safety/blocks/commands/create-block.command.ts',
    owner: 'social-safety/blocks',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/social-safety/blocks/commands/create-block.command.spec.ts',
      'test/integration/social-safety/social-safety-block.integration.spec.ts',
    ],
    rationale:
      'block create는 block row와 chat/match side effects를 partial write 없이 처리해야 한다.',
  }),
  entry({
    path: 'src/social-safety/blocks/commands/delete-block.command.ts',
    owner: 'social-safety/blocks',
    coverageClass: 'transaction-atomicity',
    coverageRefs: [
      'src/social-safety/blocks/commands/create-block.command.spec.ts',
      'test/integration/social-safety/social-safety-block.integration.spec.ts',
    ],
    rationale: 'block delete는 active block 상태와 event append를 동일 transaction에서 해소한다.',
  }),
  entry({
    path: 'src/social-safety/bookmarks/commands/create-bookmark.command.ts',
    owner: 'social-safety/bookmarks',
    coverageClass: 'stale-state-recheck',
    coverageRefs: [
      'src/social-safety/bookmarks/commands/create-bookmark.command.spec.ts',
      'test/integration/social-safety/social-safety-bookmark.integration.spec.ts',
    ],
    rationale:
      'bookmark create는 target visibility/season eligibility를 mutation 직전에 fail-closed로 확인한다.',
  }),
  entry({
    path: 'src/social-safety/bookmarks/commands/delete-bookmark.command.ts',
    owner: 'social-safety/bookmarks',
    coverageClass: 'transaction-atomicity',
    coverageRefs: [
      'src/social-safety/bookmarks/commands/delete-bookmark.command.spec.ts',
      'test/integration/social-safety/social-safety-bookmark.integration.spec.ts',
    ],
    rationale:
      'bookmark delete는 active bookmark 상태와 deletedAt transition을 atomic하게 처리한다.',
  }),
  entry({
    path: 'src/social-safety/reports/commands/create-report.command.ts',
    owner: 'social-safety/reports',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/social-safety/reports/resolvers/report-target-context.resolver.spec.ts',
      'test/integration/social-safety/social-safety-report.integration.spec.ts',
    ],
    rationale:
      'report intake는 case/event/notification/retention reference write를 ghost row 없이 처리해야 한다.',
  }),
  entry({
    path: 'src/support/commands/append-support-ticket-message.command.ts',
    owner: 'support/commands',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/support/commands/append-support-ticket-message.command.spec.ts',
      'test/integration/support/support.integration.spec.ts',
    ],
    rationale:
      'support message append는 ticket status validation과 notification side effect를 함께 처리한다.',
  }),
  entry({
    path: 'src/support/commands/create-support-ticket.command.ts',
    owner: 'support/commands',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/support/commands/create-support-ticket.command.spec.ts',
      'test/integration/support/support.integration.spec.ts',
    ],
    rationale:
      'support ticket creation은 ticket/message/notification 초기 row를 partial write 없이 생성한다.',
  }),
  entry({
    path: 'src/support/commands/reply-support-ticket.command.ts',
    owner: 'support/commands',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/support/commands/reply-support-ticket.command.spec.ts',
      'test/integration/support/support.integration.spec.ts',
    ],
    rationale:
      'operator reply는 ticket transition과 notification write를 동일 transaction에서 처리한다.',
  }),
  entry({
    path: 'src/support/commands/resolve-support-ticket.command.ts',
    owner: 'support/commands',
    coverageClass: 'transaction-atomicity',
    coverageRefs: [
      'src/support/commands/resolve-support-ticket.command.spec.ts',
      'test/integration/support/support.integration.spec.ts',
    ],
    rationale: 'support resolve는 terminal status와 resolution metadata를 atomic하게 반영한다.',
  }),
  entry({
    path: 'src/account-lifecycle/account-deletion/request-account-deletion.command.ts',
    owner: 'account-lifecycle/account-deletion',
    coverageClass: 'side-effect-rollback',
    coverageRefs: [
      'src/account-lifecycle/account-deletion/request-account-deletion.command.spec.ts',
      'test/integration/account-lifecycle/account-deletion.integration.spec.ts',
    ],
    rationale:
      'account deletion은 retained identity snapshot과 user state transition을 ghost 없이 처리한다.',
  }),
  entry({
    path: 'src/account-lifecycle/synthetic-accounts/synthetic-account.commands.ts',
    owner: 'account-lifecycle/synthetic-accounts',
    coverageClass: 'transaction-atomicity',
    coverageRefs: [
      'src/account-lifecycle/synthetic-accounts/synthetic-account.commands.spec.ts',
      'test/integration/account-lifecycle/synthetic-account.integration.spec.ts',
    ],
    rationale:
      '합성 계정 생성은 계정·credential·기본 정보·identity·변경 기록을, 비밀번호 재설정은 credential·session 폐기·변경 기록을 한 transaction에서 함께 남긴다.',
  }),
  entry({
    path: 'src/profiles/current-user/user-update-owner.ts',
    owner: 'profiles/current-user',
    coverageClass: 'wrapper-contract',
    coverageRefs: [
      'src/profiles/current-user/user-update-owner.spec.ts',
      'test/integration/profiles/current-user.integration.spec.ts',
    ],
    rationale:
      'user update owner는 display/academic identity command에 transaction owner contract를 제공한다.',
  }),
  entry({
    path: 'src/account-lifecycle/retention/auth-security-record-archive.handler.ts',
    owner: 'account-lifecycle/retention',
    coverageClass: 'retention-archive',
    coverageRefs: ['test/integration/retention/withdrawn-member-auth-records.integration.spec.ts'],
    rationale:
      '탈퇴 회원의 보안 사건 묶음·session 이동은 vault 보관과 원천 행 삭제, job의 이메일 HMAC 제거를 묶음마다 atomic하게 한다.',
  }),
  entry({
    path: 'src/profiles/identity/retention/academic-identity-audit-archive.handler.ts',
    owner: 'profiles/identity-retention',
    coverageClass: 'retention-archive',
    coverageRefs: [
      'src/profiles/identity/retention/identity-retention-targets.spec.ts',
      'test/integration/retention/retention-lifecycle.integration.spec.ts',
    ],
    rationale:
      'academic identity audit archive는 audit rows redaction과 retained vault write를 atomic하게 묶는다.',
  }),
  entry({
    path: 'src/profiles/identity/retention/nickname-audit-archive.handler.ts',
    owner: 'profiles/identity-retention',
    coverageClass: 'retention-archive',
    coverageRefs: ['test/integration/retention/retention-lifecycle.integration.spec.ts'],
    rationale:
      'nickname audit archive는 audit rows redaction과 retained vault write를 atomic하게 묶는다.',
  }),
];

function entry(input: AcidCoverageEntry): AcidCoverageEntry {
  return input;
}

function readSource(path: string) {
  return readFileSync(path, 'utf8');
}

function sorted(values: readonly string[]) {
  return [...values].sort();
}

function walkFiles(root: string): string[] {
  if (!existsSync(root)) {
    return [];
  }

  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);

    if (entry.isDirectory()) {
      return walkFiles(path);
    }

    return entry.isFile() ? [path] : [];
  });
}

function relativeApiPath(path: string) {
  return relative(apiRoot, path).split(sep).join('/');
}

function isProductionSourceFile(path: string) {
  const relativePath = relativeApiPath(path);

  return (
    path.endsWith('.ts') &&
    !path.endsWith('.spec.ts') &&
    !relativePath.includes('/test-support/') &&
    !relativePath.includes('/generated/') &&
    relativePath !== 'test/architecture/testing/api-acid-coverage.spec.ts'
  );
}

function findTransactionOwnerFiles() {
  return walkFiles(sourceRoot)
    .filter(isProductionSourceFile)
    .filter((path) => readSource(path).includes('runSerializableTransaction'))
    .map(relativeApiPath)
    .sort();
}

function duplicateValues(values: readonly string[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const value of values) {
    if (seen.has(value)) {
      duplicates.add(value);
      continue;
    }
    seen.add(value);
  }

  return sorted([...duplicates]);
}

function missingPaths(actual: readonly string[], expected: readonly string[]) {
  const expectedSet = new Set(expected);
  return actual.filter((path) => !expectedSet.has(path));
}

function stalePaths(actual: readonly string[], expected: readonly string[]) {
  const actualSet = new Set(actual);
  return expected.filter((path) => !actualSet.has(path));
}

describe('API ACID coverage inventory boundary', () => {
  it('keeps production Serializable transaction owners registered with coverage metadata', () => {
    const actualPaths = findTransactionOwnerFiles();
    const registryPaths = sorted(acidCoverageInventory.map((entry) => entry.path));

    expect(duplicateValues(registryPaths)).toEqual([]);
    expect({
      missingInRegistry: missingPaths(actualPaths, registryPaths),
      staleRegistryEntries: stalePaths(actualPaths, registryPaths),
    }).toEqual({
      missingInRegistry: [],
      staleRegistryEntries: [],
    });
  });

  it('keeps each registered transaction owner linked to an existing coverage reference', () => {
    const allowedCoverageClassSet = new Set<string>(allowedCoverageClasses);

    for (const entry of acidCoverageInventory) {
      expect(entry.owner, `${entry.path} owner`).not.toHaveLength(0);
      expect(entry.rationale, `${entry.path} rationale`).not.toHaveLength(0);
      expect(allowedCoverageClassSet.has(entry.coverageClass), `${entry.path} coverageClass`).toBe(
        true,
      );
      expect(entry.coverageRefs, `${entry.path} coverageRefs`).not.toHaveLength(0);

      for (const coverageRef of entry.coverageRefs) {
        expect(existsSync(join(apiRoot, coverageRef)), `${entry.path} -> ${coverageRef}`).toBe(
          true,
        );
      }
    }
  });
});
