# Retention API module architecture

이 문서는 `apps/api/src/compliance/retention`의 server-side RRPD retention boundary map이다. Retention은 삭제·비식별화 이후에도 제한된 목적과 기간 안에서 보존해야 하는 payload의 봉인 보관, archive job과 기한이 지난 행을 지우는 retention sweep의 실행을 다룬다. 사용자 API는 공개키로 봉인만 하고 열지 못한다. 봉투 열기와 열람 기록은 백오피스가 맡는다(`docs/policies/data-retention.md` data-retention.md DR-R24).

## Public boundary

일반 product/lifecycle caller는 exported module/port surface를 사용한다. Source archive handler와 계정 삭제 등은
아래에 명시한 함수/registry로 협업한다. 이 협업을 임의 vault 접근 권한으로 확대하지 않는다.

- `RetentionModule`: retention sweep/observability provider wiring의 module surface다. 현재 Nest export는 아래 port, 처리기 registry와 계정 식별자 원천 registry다.
- `RETENTION_SWEEP_PORT`: lifecycle module이 조립하는 retention sweep이 archive job과 파기 작업을 실행할 때 사용하는 narrow surface다. 이 port 뒤의 `application/retention-sweep.service.ts`가 탈퇴 transaction 밖에서 `retention_worker` 연결을 쥐는 유일한 자리이고, 파기 작업에는 batch transaction만 넘긴다. Archive job gauge·alert snapshot도 이 port(`emitSweepSnapshot`)로 내고 observability provider는 export하지 않는다.
- 보존 목록 contract(`catalogue/`): model마다와 DB 밖 자리마다 개인정보 여부, 정책 행(`docs/policies/data-retention.md`), 처리방침 보유기간 표의 행 이름, 기준 열과 기간, 행동(비식별·삭제·보관소 이동·부모와 함께 삭제), 실행 작업과 DB role, 예외를 담은 보존 목록과 기간 상수·기간 계산(`retention-periods.ts`)이다. `src/`의 다른 파일을 import하지 않는 순수 data와 계산이라 platform 위 모든 module이 import하고, 정리 설정 기본값과 파기 작업은 기간을 여기서 읽는다. 아직 지우는 code가 없는 규칙은 그 code를 맡은 작업 이슈 번호와 첫 기한 사건을 적는다.
- 파기 작업 contract(`disposal/retention-disposal-task.ts`): 보존 목록의 실행 작업 가운데 `sweep-task`의 모양이다. 행을 소유한 module이 작업 이름, 기한이 지난 행을 `limit`까지 지우는 batch, 지우는 조건과 같은 조건의 가장 오래된 기한 조회를 구현하고, 받은 transaction(`tx`)과 DB 시각(`now`)만 쓴다. Prisma type만 import하는 순수 type이라 보존 목록 contract와 함께 보존 contract로 platform 위 모든 module이 import한다.
- `RetentionTargetHandlerRegistry`(`composition/retention-target-handler.registry.ts`): 원천 owner module이 자기 archive 처리기를 bootstrap 때 등록하는 DI provider다. Archive dispatch(`archive-jobs/targets/archive-target-handlers.ts`)는 등록된 처리기로 넘기기만 하고, retention은 기능 module을 import하지 않는다.
- `AccountIdentifierSourceRegistry`(`retained-identities/account-identifier-source.port.ts`): 탈퇴 snapshot이 봉인할 계정 식별자를 읽는 원천 port다. retention이 정하고, 구현은 `accounts`의 읽기 함수이며 `account-lifecycle`이 등록한다. snapshot은 부른 쪽의 transaction client를 넘겨 읽는다. 등록이 없으면 API가 시작을 멈춘다(`platform/composition`).
- 보존 참여 port: 보존 archive에 넘기는 module(`chat`·`matches`·`season-participants`, user 안 `profiles`·`account-lifecycle`)만 retention에서 archive job 형식·전이 정책·payload(`archive-jobs/archive-job.types.ts`·`archive-job-transition.policy.ts`·`archive-job.payload.ts`), vault(`vault/retained-vault.service.ts`), 봉인 key(`config/retention-keys.ts`), 보존 case(`vault/retention-case.repository.ts`), hold 조회(`retained-identities/retained-identity-hold.query.ts`), 처리기 registry와 `retention.module.ts`를 import한다. 봉투 만들기·HMAC·payload 형식은 `@repo/retention-data-access`에서 import한다. 그 밖의 module은 retention에서 보존 contract(`catalogue/`·`disposal/`·`requests/`·`registration-blocks/`·`account-carryovers/`)만 import하고, retention 아래 층인 platform은 retention을 import하지 않는다. 탈퇴의 보존 사본·보존 작업 생성 함수(`retained-identities/create-retained-identity-snapshot.command.ts`·`archive-jobs/create-deletion-archive-jobs.command.ts`)는 `account-lifecycle`만 import한다([API README 모듈 경계](../../../README.md#9-모듈-경계)). Domain-owned archive handler는 이 함수들에 caller transaction을 전달한다.
- 계정 삭제는 retained identity snapshot과 archive-job 생성 함수를 worker transaction에서 호출한다. Report reference append의 제한은 [데이터 소유권 계약](../../../../../docs/architecture/backend/domain-data-ownership.md)을 따른다.
- 사용자 API에는 봉투 열기·열람 함수가 없다. 봉투 열기·개인키 해석은 `@repo/retention-data-access`에 있고 사용자 API source는 import하지 않는다(`apps/api/test/architecture/domains/compliance/retention-envelope-boundary.spec.ts`).
- `RetentionWorkerPrismaService`: DB credential boundary다. 일반 API runtime credential은 RRPD raw payload/identifier payload를 직접 읽거나 쓰는 owner가 아니다.

## Directory responsibilities

- `catalogue/`: 보존 목록, 기간 상수와 기간 계산(보존 목록 contract). Nest provider·Prisma 실행 code를 두지 않는다.
- `disposal/`: 파기 작업 contract. 작업 구현은 행을 소유한 module에 두고 여기는 type만 둔다.
- `requests/`: 다른 module이 행으로 남긴 보존 요청의 작업 contract(`retention-request-task.ts`)와, 탈퇴한 회원의 anchor·보관 객체에 신고 보류를 걸고(`hold-withdrawn-member-records.command.ts`) 푸는(`release-withdrawn-member-report-holds.command.ts`) 함수. 풀기는 부르는 쪽이 보존할 다른 이유가 없다고 확인한 뒤에만 부른다. 신고·분쟁 대응·제재 기록 때문에 걸린 보류만 풀고 백오피스 승인으로 건 보류와 법적 보존은 건드리지 않으며, 탈퇴 때 만든 case의 보류는 일반 탈퇴 보존 기한으로 다시 건다. 요청 하나는 Serializable transaction 하나로 처리하고, 작업이 `prepare`를 두면 그 앞에서 다른 연결의 일을 마친 뒤 결과를 넘긴다. 준비가 실패하면 그 요청만 남아 다음 실행이 다시 한다. 이 판이 모르는 종류의 요청은 지우지 않고 남긴다. archive job도 Serializable이고 anchor의 보류를 새 보관 객체에 옮겨 적으므로, 둘이 겹쳐도 보류가 빠진 객체가 남지 않는다.
- `registration-blocks/`: 재가입 제한 대조 값(`RegistrationBlock`, DR-R26)을 쓰고, 신고가 끝나거나 조치가 취소된 뒤 다시 맞추고, 대조하는 함수. 이메일은 식별 HMAC으로만 남긴다.
- `account-carryovers/`: 다시 가입한 계정에 이을 기록(`AccountCarryover`, DR-R27)을 만들고, 가입할 때 새 계정을 잇고, 이을 것이 끝난 행을 지우는 함수와, 이 기록과 탈퇴 이유 건수를 시작하는 시각(`withdrawal-records-effective-at.ts`, 처리방침 다섯째 개정의 시행일과 같게 둠). 이메일은 식별 HMAC으로만 남긴다. 이을 기록이 무엇인지는 `account-lifecycle`의 port 구현이 탈퇴할 때 답하고, 있는 행은 `disposeEndedAccountCarryovers.sql`이 같은 조건으로 판정한다.
- `application/`: lifecycle/backoffice/domain composition이 사용하는 public use-case service와 port definition, 파기 작업의 batch 반복·시간 상한·statement timeout을 맡는 `retention-disposal-runner.ts`, 보존 요청을 하나씩 처리하는 `retention-request-runner.ts`, 보존 core 자신의 파기 작업(`retention-core-disposal.tasks.ts`: 보관 객체·anchor·보존 case·열람 기록·끝난 재가입 제한·이을 것이 끝난 재가입 기록·파기 기록). Product read/write API facade bucket을 두지 않는다.
- `archive-jobs/`: `ArchiveJob` queue claim, retry, manual-review transition, 등록된 처리기로 넘기는 dispatch. Target별 source row semantics는 handler owner domain에 둔다.
- `retained-identities/`: 삭제 계정 identifier anchor decision, snapshot(식별자 HMAC·봉인), metadata validation. User-facing display identity owner가 아니다.
- `vault/`: `RetentionCase`, `RetainedVaultObject` 봉인 보관(payload retain). 보관 객체를 저장하는 함수(`retainVaultPayloadTx`)는 이어진 anchor에 탈퇴 판정 말고 더해진 보존(신고·운영자 승인)이 있으면 같은 case·사유·기한으로 그 객체에도 건다. hold와 `disposeAfter` 계산·봉투·payload 형식은 `@repo/retention-data-access`가 소유한다.
- `config/`: 보존 env schema(`retention.env.ts`), key env 이름·local 기본값·key version 형식(`retention-key-names.ts`), 공개키·key version·식별 HMAC key 읽기(`retention-keys.ts`). 개인키 env는 없다. env schema와 key 이름 module은 보존 library를 import하지 않는다. env manifest 검사가 library build(생성한 DB client가 필요) 없이 이 schema를 읽기 때문이다.
- `observability/`: Prometheus definition, archive job backlog snapshot, sweep emission mapping, 파기 작업별 metric recorder와 alert candidate signal을 함께 소유한다. Retained payload 원문을 로그/metric에 넣지 않는다.
- `composition/`: RetentionModule provider/export/token과 처리기 registry의 source of truth. Module decorator에서 긴 provider list를 직접 소유하지 않는다.
- Retention unit/integration specs는 owning slice 옆에 둔다. Cross-domain layout/import fitness는 `apps/api/test/architecture/`가 소유한다.

## Domain-owned archive handlers

Retention core는 queue/case/vault boundary를 소유한다. Source row의 의미와 redaction/tombstone/minimization 규칙은 원래 domain handler가 소유하고, 각 owner module의 등록 provider가 `RetentionTargetHandlerRegistry`에 등록한다.

- profiles identity: `user/profiles/identity/retention/nickname-audit-archive.handler.ts`, `user/profiles/identity/retention/academic-identity-audit-archive.handler.ts`, 등록 `user/profiles/identity/retention/identity-retention-targets.ts`.
- season-participants: `matching/season-participants/retention/season-profile-history-archive.handler.ts`, 등록 `matching/season-participants/retention/season-participant-retention-targets.ts`.
- matches: `matching/matches/history/retention/match-history-archive.handler.ts`, 등록 `matching/matches/history/retention/match-retention-targets.ts`.
- chat: `matching/chat/retention/thread-retention-archive.handler.ts`, `matching/chat/retention/conversation-retained-body.service.ts`, archive 등록 `matching/chat/retention/chat-retention-targets.ts`.
- account-lifecycle: 탈퇴한 회원의 세션·보안 기록 `user/account-lifecycle/retention/auth-security-record-archive.handler.ts`, 등록 `user/account-lifecycle/retention/account-lifecycle-retention-targets.ts`.

이 구분은 같은 용어가 domain마다 다른 bounded context를 가질 수 있기 때문이다. Retention root가 chat/matches/profiles/season-participants/account-lifecycle의 policy와 write semantics를 흡수하지 않는다.

## Observability and operations runbook

Retention observability는 파기 작업의 실행 결과와 archive job backlog를 count/status/error-code 중심의 metric과 alert candidate signal로 변환한다. 작업별 성공 시각과 실패 수는 lifecycle의 background job metric(`retention_sweep` job)이 맡는다. 이 layer는 retained payload 원문, identifier payload, key 값을 로그나 metric에 포함하지 않는다. Backlog gauge(`api_retention_backlog_total`)는 `target` `identity_key_version`·`vault_key_version`에 key version 이름(`state`)별로 payload가 남은 행 수를 내고, 앞 sweep에 있다가 사라진 version은 0으로 쓴다. API를 다시 시작하면 그 기억이 없어 0이 된 version의 series가 다시 나오지 않는다. 1년 검토 기한이 지난 보존 case 수는 `target` `hold_review`, `state` `overdue`로 낸다(Prometheus `RetentionHoldReviewOverdue`). 기한이 시작되지 않은 행을 세는 파기 작업(문의 둘과 신고)은 그 작업 이름을 `target`, `clock_not_started`를 `state`로 그 수를 낸다.

### Metric/alert ownership

- Prometheus definition owner: `observability/retention-metric.definitions.ts`.
- Sweep metric emission builder: `observability/retention-metrics.ts`.
- Backlog snapshot owner: `observability/retention-backlog-snapshot.query.ts`.
- Alert candidate owner: `observability/retention-alerts.ts`.
- Prometheus recorder와 structured log emission owner: `observability/retention-observability.service.ts`. 파기 작업마다 지운 행 수(`api_retention_task_disposed_total{task}`)와 가장 오래된 기한이 지난 초(`api_retention_task_overdue_seconds{task}`)를 남긴다.
- Module 안에서만 `application/retention-sweep.service.ts`가 주입받는다. Lifecycle은 `RETENTION_SWEEP_PORT`로만 부른다.

### Alert triage

- `RETENTION_ARCHIVE_MANUAL_REVIEW`: `ArchiveJob`이 manual-review 상태로 이동했다. target handler owner domain의 source row transformation, retry history, last error code를 확인한다. 멈춘 작업을 다시 돌리는 순서는 [열람·보존 runbook](../../../../../docs/runbooks/rrpd-disclosure.md#6-실패한-보관-확인manual-review)에 있다.
- `RETENTION_RETRY_EXHAUSTED`: archive retry budget이 소진됐다. 같은 target의 반복 실패 원인, worker crash loop, TypedSQL claim lease, source handler idempotency를 확인한다.
- `RETENTION_KEY_UNAVAILABLE`: 보관할 용도의 공개키를 찾지 못했다. 용도별 공개키·key version env(secret 묶음), key rotation history를 확인한다.
- 기한이 시작되지 않은 행이 오래 남음(Prometheus `RetentionClockNotStarted`): 만든 지 1년이 넘도록 닫히지 않은 문의가 있다. 파기 작업은 닫힌 문의만 지우므로, 경보의 `target` label(문의 파기 작업)을 보고 백오피스에서 그 문의를 처리해 닫는다. 신고는 `RetentionReportNeverClosed`가 본다: 만든 지 3년이 넘도록 끝나지 않은 신고가 있으니 백오피스에서 결정해 끝낸다.
- 파기 작업이 기한을 넘김(Prometheus `RetentionTaskOverdue`·`RetentionWithdrawalAnchorOverdue`): `api_retention_task_overdue_seconds`의 `task` label로 작업을 찾고, 같은 작업의 실패 수(`api_background_job_task_failures_total`), 꺼 둔 작업 목록(`LIFECYCLE_SWEEP_DISABLED_TASKS`), batch가 120초 run 상한에서 밀렸는지 확인한다. 작업 실패는 `<sweep> task <작업 이름> failed` error log 한 줄로 남는다. anchor나 보관 객체가 밀렸는데 파기 작업의 실패가 없으면 보존 요청 작업 둘(`safety-retention-request`·`safety-hold-release-request`)을 본다. 보류 걸기 요청이 남은 회원의 anchor와 보관 객체, 재가입 제한 요청이 남은 회원의 anchor는 파기가 건너뛰고, 보류 풀기 요청이 밀리면 보류가 그대로 남는다. 운영자가 요청한 탈퇴는 `account-deletion-request`가 처리한다. 실패한 요청은 `Retention request failed: <작업 이름> <요청 id>` error log로 찾는다. 파기 작업은 retained payload를 읽지 않고 기한·key 열로만 지운다.

### Worker count and RDS signals

예약 retention sweep은 [작업 잠금](../../platform/background-jobs/README.md#작업-잠금)을 쥔 API 하나만 시작하므로 instance를 늘려도 worker concurrency는 하나다. 처리가 밀리면 아래 지표를 기준으로 batch size와 worker 분리를 정한다.

- Queue/backlog: due archive count, manual review count, retry exhausted count, 파기 작업별 기한 초과 초.
- Runtime: sweep duration, 작업별 지운 행 수·실패 수, retry/manual-review ratio, claim lease expiry frequency.
- RDS: connection count, pool saturation, CPU, ReadIOPS/WriteIOPS, DiskQueueDepth, slow query/query latency.
- Cost signal: worker 수 증가로 write amplification과 IOPS가 증가하면 batch size/interval 조정 또는 worker replica 분리를 우선 검토한다.

### Follow-up boundaries

- External alert delivery adapter는 #240 범위다. 현재 layer는 alert candidate를 생성하고 structured log로 남긴다.
- 용도별 공개키와 key version은 배포 secret 묶음에서 읽고 key를 바꾸는 code는 여기에 없다. 회전·분실·옛 key 지우기 절차는 [열람·보존 runbook](../../../../../docs/runbooks/rrpd-disclosure.md#5-key-관리)이 소유한다.
- Production EXPLAIN/IOPS/load-test baseline은 운영 관측 issue에서 다룬다.

## Queue claim and disposal hardening

- `ArchiveJob` due processing은 `packages/database/prisma/sql/claimRetentionArchiveJobs.sql`의 TypedSQL `FOR UPDATE SKIP LOCKED` query로 bounded claim한다.
  - 기본 batch size는 `50`, 최대값은 `100`이다.
  - claim lease 기본값은 `5분`이며, claim 시 `nextRunAt`을 lease 만료 시각으로 이동해 다른 worker의 즉시 중복 처리를 막는다.
  - owner code는 `archive-jobs/archive-job.repository.ts`와 `archive-jobs/archive-job-runner.service.ts`다.
- 보존 core 파기 문장(`disposeDueRetainedVaultObjects.sql`·`disposeDueRetainedIdentities.sql`·`disposeDetachedRetainedIdentityArchiveJobs.sql`·`disposeOrphanRetentionCases.sql`·`disposeDueRetentionAccessLogs.sql`·`disposeEndedRegistrationBlocks.sql`·`disposeEndedAccountCarryovers.sql`·`disposeOldDataDisposalRecords.sql`)은 기한이 지난 행을 `FOR UPDATE SKIP LOCKED`로 batch만큼 골라(case는 아래처럼 앞 문장이 골라 잠그고, 고치는 일이 없는 열람 기록, 재가입 제한과 재가입 기록은 잠그지 않는다) 지우고, 같은 문장이 작업·날짜(KST)별 `DataDisposalRecord` 행에 지운 건수·batch 수·가장 오래된 기준 시각을 더한다. 둘 중 하나만 남지 않는다.
  - anchor·보관 객체는 `disposeAfter`가 지난 행을 지운다. 그 회원의 보류 걸기 요청(`SafetyRetentionRequest`의 `HOLD_PLACE`)이 남아 있으면 둘 다, 재가입 제한 요청(`BLOCK_SETTLE`)이 남아 있으면 anchor를 건너뛰지만, 기한이 지난 나이에는 센다. hold는 대상과 함께 cascade로 지워지고, anchor 파기는 성공한 `ArchiveJob`을 함께 지운다. 끝나지 않은 job은 남아 anchor 연결만 빠지고, 그 job이 뒤에 성공하면 anchor 없는 job 작업(`detached-archive-job`)이 성공한 순간을 기한으로 다음 실행에 지운다. 수동 검토로 멈춘 job은 남아 경보가 부른다.
  - `disposeAfter`는 풀리지 않은 hold의 `holdUntil` 가운데 가장 늦은 때다. 끝없는 hold가 하나라도 있으면 null(지우지 않음)이고, 남은 hold가 없으면 지금이다. hold를 쓰는 code는 `@repo/retention-data-access`의 `placeRetentionHoldTx` 하나이고, 대상 행을 `FOR NO KEY UPDATE`로 잠근 뒤 같은 transaction에서 값을 다시 계산한다. 파기 문장은 잠긴 행을 건너뛰고, 파기가 먼저 가져간 행은 잠금 조회가 비어 hold 쓰기가 실패한다.
  - 보존 case는 가리키는 hold도 신고도 없으면 지운다. 기존 case에 hold를 더하는 code는 그 case를 먼저 잠그고(`lockRetentionCaseRow.sql`), 이미 지워졌으면 새 case를 연다. case 작업은 고르는 문장(`lockOrphanRetentionCases.sql`)이 batch를 먼저 잠그고, 같은 transaction의 파기 문장이 잠근 case를 새 snapshot으로 다시 확인해 지운다. 잠금만으로는 고르는 문장이 그 사이 commit된 hold를 다시 읽지 않으므로, 이 두 단계가 막 생긴 hold를 case와 함께 지우지 않게 한다.
  - `RetentionAccessLog`는 만들 때 3년 뒤 파기 기한(`logRetentionHoldUntil`)을 적고, 기한이 지나면 행을 지운다. 파기 문장은 retained payload를 읽지 않고 기한·key 열로만 지운다. 열람 기록은 쓴 뒤 고치지 않고 `retention_worker`에 UPDATE 권한이 없어(행 잠금에 필요) batch를 잠그지 않으며, 두 실행이 겹치지 않는 것은 sweep 실행 gate와 작업 잠금이 맡는다.
  - `DataDisposalRecord`는 KST 날짜로 3년이 지나면 같은 방식으로 지운다.
- 파기 작업(`disposal/` contract)은 `application/retention-disposal-runner.ts`가 batch마다 `retention_worker` transaction을 열어 실행한다.
  - batch는 `500`행, batch transaction 안에서만 statement timeout `10초`(`packages/database/prisma/sql/setTransactionStatementTimeout.sql`)를 건다.
  - 한 작업은 지울 행이 없어지거나 `10초`가 지나거나 run 상한(`120초`)에 닿을 때까지 batch를 되풀이한다.

## Hard rules

- Product/user-facing read path는 `RetainedVaultObject` 원문 payload를 복원하지 않는다.
- Realtime event, cache, search/detail API, profile/match/chat response mapper는 retained vault payload를 source로 사용하지 않는다.
- 일반 API runtime credential은 RRPD raw payload와 retained identity identifier payload를 직접 SELECT/WRITE하지 않는다.
- 사용자 API는 `RetentionAccessLog`를 쓰지 않는다. 열람 근거·기록은 백오피스 열람이 남긴다.
- 운영 metric/log/alert는 structured count/status/errorCode 중심으로 남기며 retained payload 원문, identifier payload, decrypt 결과를 포함하지 않는다.
- `ArchiveJob`은 domain payload transformation job이다. `RetainedIdentity` 자체를 archive target으로 되돌리지 않는다.
- 새 shared retention contract가 필요하면 `packages/shared/src/retention/**` nested-only layout을 사용한다. `packages/shared/src/retention-contract.ts`나 `packages/shared/src/compat/retention-contract.ts`를 만들지 않는다.
- 새 `forwardRef()`로 retention/domain/lifecycle boundary를 봉합하지 않는다.
- BackOffice 열람 API/UI, SELECT-level DB audit, external alert delivery adapter는 retention core port/adapter boundary 뒤에 붙인다.

## Architecture guard

- Root production file은 module surface 중심으로 유지한다. Command/query/policy/repository/adapter/spec은 owning slice 내부에 둔다.
- RetentionModule provider/export wiring은 `composition/retention.providers.ts`, `composition/retention.exports.ts`가 소유한다.
- Cross-domain import guard는 `apps/api/context-manifest.json`과 context graph test(보존 참여 port·보존 contract(`catalogue/`·`disposal/`·`requests/`·`registration-blocks/`·`account-carryovers/`) 밖 import와 retention → 기능 import 금지), layout guard는 `apps/api/test/architecture/**`가 소유한다.
- 보존 목록 대조는 `apps/api/test/architecture/domains/compliance/retention-catalogue.spec.ts`가 소유한다: schema model 전수와 cascade 관계, 실행 role의 grant, 기준 열로 시작하는 index(예외는 이유), 정책 행 양방향, 처리방침 행 이름, 지우는 code가 아직 없는 규칙과 작업 이슈, contract의 순수성. 새 table·열을 더하면 같은 변경에서 목록 행을 더한다.
- Product domain은 보존 참여 port와 보존 contract 밖을 import하지 않는다. 보존 사본과 보존 작업을 만드는 함수 둘(`createRetainedIdentitySnapshotTx`·`createDeletionArchiveJobsTx`)은 탈퇴를 처리하는 `account-lifecycle`만 부른다.
- Lifecycle은 retention observability provider를 주입받지 않고 `RetentionModule`의 `RETENTION_SWEEP_PORT`만 주입받는다.
- Retention sweep의 archive job과 파기 작업 실행은 retention sweep port로 수렴한다. `RetentionWorkerPrismaService`를 주입받는 production code는 DB 연결 owner(`platform/database/`), `application/retention-sweep.service.ts`, 계정 삭제의 service·command뿐이다.
- Retention root production file은 `retention.module.ts`만 둔다. Observability, archive/vault 책임은 각 owning slice 내부에 둔다.

## Where to change retention behavior

- Archive job claim/retry/manual-review transition: `archive-jobs/archive-job-runner.service.ts`, `archive-jobs/archive-job.repository.ts`, `archive-jobs/archive-job-transition.policy.ts`.
- Archive job claim SQL: `packages/database/prisma/sql/claimRetentionArchiveJobs.sql`.
- Archive job creation and payload shape: `archive-jobs/create-deletion-archive-jobs.command.ts`, `archive-jobs/archive-job.payload.ts`.
- Archive target dispatch only: `archive-jobs/targets/archive-target-handlers.ts`; 처리기 등록 registry: `composition/retention-target-handler.registry.ts`. Source row transformation은 각 owner domain handler에서 수정한다.
- 보존 기간·대상·실행 작업·예외: `catalogue/`(기간 상수와 계산은 `catalogue/retention-periods.ts`).
- Retained identity decision/hold priority: `retained-identities/retained-identity-decision.policy.ts`.
- Retained identity snapshot transaction: `retained-identities/create-retained-identity-snapshot.command.ts`.
- 탈퇴 snapshot의 계정 식별자 원천: port `retained-identities/account-identifier-source.port.ts`, 읽기 `user/accounts/records/account-records.reader.ts`, 등록 `user/account-lifecycle/retention/account-identifier-source.registration.ts`.
- Retained identity metadata validation: `retained-identities/retained-identity-metadata.validator.ts`.
- Retained identity 봉인 key·식별 HMAC key 읽기: `config/retention-keys.ts`.
- Retention case updates: `vault/retention-case.repository.ts`, hold와 `disposeAfter`는 `@repo/retention-data-access`(`holds.ts`).
- 용도별 공개키 env(`RETENTION_VAULT_<용도>_PUBLIC_KEY_BASE64`·`_KEY_VERSION`)와 식별 key(`RETENTION_IDENTITY_PUBLIC_KEY_BASE64`·`RETENTION_IDENTITY_KEY_VERSION`·`RETENTION_IDENTITY_HMAC_KEY_BASE64`·`RETENTION_IDENTITY_HMAC_KEY_VERSION`)는 `config/retention.env.ts`가 선언하고 production 필수다(key version은 `local-` 이름을 받지 않음). 코드가 쓰는 용도와 env schema·배포 계약의 일치는 `apps/api/test/operations/platform/retention-vault-key-contract.spec.ts`가 본다. key는 `scripts/ops/retention-keys/generate.mjs`로 만든다.
- 봉투 형식(schema version 2, 옛 대칭 version 1은 열기만)과 대상별 payload parser: `packages/retention/data-access`.
- Retained vault retain behavior: `vault/retained-vault.service.ts`.
- 보존 core 파기 작업과 문장: `application/retention-core-disposal.tasks.ts`, `packages/database/prisma/sql/`의 `disposeDueRetainedVaultObjects.sql`·`disposeDueRetainedIdentities.sql`·`disposeDetachedRetainedIdentityArchiveJobs.sql`·`lockOrphanRetentionCases.sql`·`disposeOrphanRetentionCases.sql`·`findOldestOrphanRetentionCase.sql`·`disposeDueRetentionAccessLogs.sql`·`disposeOldDataDisposalRecords.sql`.
- Chat retained body tombstone·봉인: `apps/api/src/matching/chat/retention/conversation-retained-body.service.ts`.
- Archive target source row transformations: profiles identity, season-participants, matches, chat, account-lifecycle `retention/` handlers listed above.
- Retention sweep facade used by lifecycle: `application/`.
- Backlog snapshot, metric, alert candidate signal: `observability/`.
- 봉인 key 읽기: `config/retention-keys.ts`. 봉투·HMAC·hold: `packages/retention/data-access`.
- DB credential provider ownership: `apps/api/src/platform/database`.
- Lifecycle cron/sweep trigger ownership: `apps/api/src/app/lifecycle`.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/domains/compliance/retention-boundary.spec.ts \
  test/architecture/platform/module-boundary.spec.ts \
  src/compliance/retention
pnpm api:typecheck
pnpm exec prettier --check \
  apps/api/src/compliance/retention/README.md \
  docs/policies/data-retention.md \
  docs/policies/service-boundary.md
git diff --check
```
