# DB 결정 기록

**상태**: owner-confirmed
**확인일**: 2027-01-03
**확인 근거**: [#862의 DB 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/862#issuecomment-6708394110)(migration-seed-compatibility의 `db.migration.change-strategy`·`db.migration.rollback-path`, integrity-retention-lifecycle의 `db.integrity.role-separation`·`db.integrity.retention-execution`과 pack 밖 결정의 Owner 확인 날짜), [#862의 사람 조회 `RetentionCase.id` 결정 댓글](https://github.com/woohyun365/dormduri/issues/862#issuecomment-6715462160)(`db.integrity.role-separation`, 2026-11-08), [#886의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/886#issuecomment-6769539474)(`db.integrity.role-separation`의 pool 처분·readiness 열, `db.integrity.recovery-target`의 RPO 10분, 2026-11-09·10), [#949의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/949#issuecomment-7059715410)(`db.integrity.role-separation`의 `backoffice_retention`, `db.integrity.retention-execution`의 관리자 기록 정리 위치, `db.integrity.audit-tables`의 관리자 감사와 FK `Restrict`, 2026-11-21), [#996의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/996#issuecomment-7155467337)(schema-modeling의 `db.schema.history-model/legal`, 2026-11-17), [#1000의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1000#issuecomment-7164201580)(integrity-retention-lifecycle의 `db.integrity.role-separation`: 재동의 필요 판의 회원 수 검사, 2026-11-25), [#1194의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1194#issuecomment-7618712465)(schema-modeling의 `db.schema.history-model/account`, 2026-12-06), [#1639의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1639#issuecomment-8254370941)(schema-modeling의 `db.schema.product-metrics`, integrity-retention-lifecycle의 `db.integrity.role-separation`: 제품 분석 합계와 홍보 링크, 2026-12-31), [#1709의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/1709#issuecomment-8306601966)(integrity-retention-lifecycle의 `db.integrity.role-separation`: 캠퍼스·성별의 남은 기회 수, 2027-01-02)
**근거**: [Database operator scripts](../../../infra/database/README.md), [RDS setup and backup checklist](../../../infra/aws/rds-setup-checklist.md), [Backup and restore drill runbook](../../../infra/database/runbooks/backup-restore.md), [Data retention](../../policies/data-retention.md#rrpd-db-접근-통제와-운영-관측), [Domain/SWE/Web/DB pack](../../development/agent-workflows/domain/swe-web/db.md)

`Domain/SWE/Web/DB` pack layer의 결정 기록입니다. 형식과 상태 어휘는 [Decision records](./README.md)입니다.

## schema-modeling

#### db.schema.package-location

- 판정: Ask
- 상태: validated
- 고른 선택지: 공유 DB package `packages/database`(`@repo/database`)가 `schema.prisma`, `migrations/`, typed SQL, role grant
  자산, Prisma config, generated client를 소유한다. 사용자 API 개발·test seed와 `PrismaService`·driver adapter·pool 설정은
  `apps/api`에 남는다. Schema는 `public` 하나다
- 근거: 사용자 API와 백오피스 API가 같은 schema·client를 쓰므로 한 곳에서 생성한다. 경계는 table별 grant와 미분류 0 검사가
  맡아 schema를 나눌 필요가 없다. 옮긴 PR은 동작을 바꾸지 않았다
- 기각한 대안: 이동과 role pipeline을 한 PR로(diff가 커서 리뷰·되돌림이 어려움), app마다 client 생성(generator output이 겹침),
  관리자·감사 table만 admin schema(Prisma multi-schema 설정·migration·typed SQL schema 한정이 늘어남)
- 재검토 조건: 백오피스 table이 늘어 schema 단위 기본 권한이 table별 grant보다 단순해질 때
- 출처: #849, Owner 확인 2026-11-04
- pack 결정: 없음

#### db.schema.history-model/legal

- 판정: Ask
- 상태: validated
- 고른 선택지: 별도 이력·snapshot table([Repo binding의 고른 값](../../development/agent-workflows/domain/knu-binding.md#고른-값)).
  공개 법적 문서는 편집 중 초안(`LegalDocumentDraft`)과 내용이 바뀌지 않는 게시 판(`LegalDocumentVersion`) 행으로 나누고, 판
  하나가 행 하나다. 게시 판의 내용 열은 어느 runtime role도 UPDATE·DELETE하지 못하고(`backoffice_runtime`은 철회 시각과
  `updatedAt`만), grant 표와 smoke가 막는다. 판의 공개 key는 시행일(`effectiveDate`, 한국 시간 날짜)이고 철회되지 않은 판끼리
  (kind, 시행일)이 겹치지 않으며 kind의 첫 게시는 하나다(부분 unique). 시행 예정·시행 중·이전은 상태 열 없이 DB 시각과 시행
  시각(시행일 00:00 한국 시간)으로 계산하고, 이전 판 기록만 적용 끝 날짜를 갖는다. 판 행은 승인 요청을 FK로 가리키지 않고
  게시를 요청한 계정·승인자·자기 승인 여부를 그 요청에서 자기 열에 복사하며(자기 승인은 요청자와 승인자가 같은 승인,
  [operator-access.md](../../policies/operator-access.md) `OA-R9`), 내용 digest(본문 형식 version을 포함한 고정 순서 JSON의
  sha256)를 둔다. 본문(`summaryItems`·`sections`)은 형식 version 열(`contentSchemaVersion`)을 갖는다. section schema를 호환되지
  않게 바꾸면 행을 고치지 않고 새 version과, 옛 version을 지금 모양으로 읽는 reader를 함께 더한다(DB CHECK는 reader가 있는
  version만 받는다). 철회 시각은 공지 기간이 있는 판에만, 시행 시각 전 값으로만 쓴다(DB CHECK). 한 번만 쓰고 지우지 않는 것은
  백오피스 철회 승인의 조건부 UPDATE(철회 시각이 비어 있는 행만)가 지킨다. 규칙은 [legal-basis.md](../../policies/legal-basis.md)
  `LB-R6`
- 근거: 게시한 문안은 공개 기록이라 고치지 못해야 하고, 이전 판과 적용기간을 계속 보여줘야 한다(`LB-R6`). 시각 계산은 시행일에
  상태를 바꾸는 job이 없어 job 실패로 시행이 밀리지 않는다. 승인 요청 행은 3년 뒤 정리되므로 판 행이 그 행에 기대지 않는다.
  table을 다시 나누는 비용은 크지만 사용자 release 전이라 forward migration으로 고친다
- 기각한 대안: 한 table과 상태 열(시행일에 상태를 바꾸는 job·trigger가 늘어남), 변경 event 기록(공개 열람 query가 복잡해짐),
  판 행이 승인 요청을 FK로 가리킴(승인 요청 정리를 막음), 예약 job이 상태 열을 바꿈, 서버 시계로 상태 계산(DB 시각과 어긋남),
  본문 형식 version 없이 호환되는 schema 변경만 허용(호환되지 않는 변경 때 옛 판을 어떤 모양으로 읽을지 표지가 없음), 철회를 한
  번만으로 묶는 trigger(저장소에 trigger 경로가 없고 조건부 UPDATE와 그 test로 충분)
- 재검토 조건: 운영자가 둘 이상이 되어 동시 편집이 생길 때, 판 수가 kind당 수십을 넘어 목록 응답이 커질 때
- 출처: #996, Owner 확인 2026-11-17(초안·게시 판 분리와 시각 계산)·2026-11-25(본문 형식 version, 철회 시각 CHECK)
- pack 결정: [db.schema.history-model](../../development/agent-workflows/domain/swe-web/db.md#dbschemahistory-model)

#### db.schema.history-model/account

- 판정: Ask
- 상태: validated
- 고른 선택지: 별도 이력·snapshot table([Repo binding의 고른 값](../../development/agent-workflows/domain/knu-binding.md#고른-값)).
  계정 변경은 append-only 사건 table 하나(`AccountChangeEvent`: 사건 종류·행위자 종류·행위자·사유·metadata·관리자 감사 사건 id·시각)에 남기고, 계정을
  바꾸는 command가 같은 transaction에서 쓴다. 이용 정지·영구정지와 정지의 끝도 이 table에 남긴다. 행위자는 본인(`USER`), system(`SYSTEM`), 운영자(`ADMIN`)다. 운영자 조치 행은 운영자
  신원·사유·승인 없이 백오피스 감사 사건 id(`operatorAuditEventId`)만 두고, 운영자 행에만 그 id가 있는 것을 CHECK가 지킨다. 감사 행이
  먼저 지워질 수 있어 FK는 두지 않는다. 보안 log `AuthSecurityEvent`는 따로 둔다. 규칙은 [account.md](../../policies/account.md) `AC-R21`, 보존은 [data-retention.md](../../policies/data-retention.md) `DR-R10`
- 근거: 계정 상태·자격 증명·탈퇴 요청의 변경을 한 table에서 시간순으로 읽고, 보안 log의 보존 기간·hash 모양이 계정 이력에 걸리지
  않는다. 기존 `*ChangeEvent`(닉네임·학업 변경 이력)와 같은 모양이다. 운영자 신원은 백오피스 감사가 소유한다
- 기각한 대안: `AuthSecurityEvent`만 늘림(보안 log 보존 기간·hash 모양이 계정 이력에 걸림), 측면별 이력 table 여럿(백오피스가 합쳐
  읽음)
- 이전 선택: 2026-12-06 행위자는 본인과 system뿐이고 운영자 행위자 칸이 없음. 바꾼 이유: 백오피스가 회원의 session을 모두 끝냄(재검토
  조건 "운영자 조치 행과 감사 사건 참조를 더할 때"). 출처 #1454, Owner 확인 2026-12-23
- 재검토 조건: 운영자 조치 행에 감사 사건 id 말고 다른 값이 필요할 때
- 출처: #1194, #1454, #264, #1482, Owner 확인 2026-12-06·2026-12-23·2026-12-24(제재 쓰기가 생겨 다시 보고 같은 table을 유지). 신고 없는 제재·제재
  철회와 운영자가 실행하는 탈퇴가 생겨 2026-12-24에 다시 봄: 운영자 행이 감사 사건 id만 두는 모양 그대로 담겨 같은 table을 유지
- pack 결정: [db.schema.history-model](../../development/agent-workflows/domain/swe-web/db.md#dbschemahistory-model)

#### db.schema.product-metrics

- 판정: Infer
- 상태: provisional
- 고른 선택지: 합계, 계속 이용하는 회원, 센 기간을 table 셋(`ProductMetricCount`·`ProductMetricCohort`·`ProductMetricPeriod`)으로 나누고, 지표와 나누는
  값의 이름은 글자로 담는다. 합계 한 줄은 축 하나로만 나눈다. 회원마다 있는 가입 경로는 `SignupAttribution`에 따로 두고, 홍보 링크는 `PromotionLink`가
  이름표 셋으로 찾는다. 통계에서 뺀 회원은 `UserAccount.uncountedAt`으로 안다. 이름의 닫힌 목록은 `@repo/product-metrics-contract`가 지킨다
- 근거: 지표를 더해도 migration이 필요 없다. 회원을 가리키는 값이 가입 경로 table 하나에만 있어 기한·권한·탈퇴 삭제를 그 table에만 걸 수 있다. 두 축을 함께
  나누면 한 칸의 사람이 적어져 누구인지 짐작하기 쉬워진다. 가입 경로를 계정 열로 두면 계정을 읽는 모든 role에 열린다
- 기각한 대안: 지표마다 열(더할 때마다 migration), JSON 한 칸(동시에 더하기와 제약이 어려움), Postgres enum(지표를 더할 때 migration), 회원 의견 건수
  table 다시 쓰기(기간의 뜻이 다름), 가입 경로를 계정 열로 두기
- 재검토 조건: 두 축을 함께 나눈 수가 필요할 때, 합계 행이 기한 안에서 수십만 줄을 넘을 때
- 출처: #1639, Owner 확인 2026-12-31(가입 경로 1년, 합계 3년, 통계에서 뺀 시각)
- pack 결정: 없음

## migration-seed-compatibility

Release 순서와 실패 처리는 [Database operator scripts](../../../infra/database/README.md#release-order)가 소유합니다.

#### db.migration.change-strategy

- 판정: Ask
- 상태: validated
- 고른 선택지: initial baseline을 유지하고 첫 배포부터 앞으로만 간다(baseline을 다시 만들지 않고 table 변경은 새 migration).
  Owner가 사용자 release를 선언하기 전에는 schema·data 변경을 한 번에 하고 이전 image가 새 schema에서 깨질 수 있음을 받아들인다.
  선언 뒤에는 확장 뒤 축소(expand-contract)가 필수다. 규칙은 [Database operator scripts](../../../infra/database/README.md#release-order)다
- 근거: 사용자 release 전에는 production DB에 실제 사용자 data가 없어 schema·data 변경 비용이 낮다. Baseline 조사에서 구조
  문제는 없었고 문제는 모두 grant SQL 쪽이었다. 선언 뒤에는 옛·새 container가 겹치는 rollout에서 무중단이 필요하다
- 기각한 대안: 지금부터 expand-contract(사용자가 없는 단계에서 배포 수만 늘어남), baseline 재생성(이미 맞는 baseline을 다시
  검증해야 함)
- 재검토 조건: Owner가 사용자 release를 선언할 때, baseline을 고쳐야만 하는 구조 문제가 나올 때
- 출처: #849, #862, Owner 확인 2026-11-04
- pack 결정: [db.migration.change-strategy](../../development/agent-workflows/domain/swe-web/db.md#dbmigrationchange-strategy)

#### db.migration.rollback-path

- 판정: Ask
- 상태: validated
- 고른 선택지: CD 단계는 migrate → reference data → grant 적용 → LOGIN user별 smoke → rollout이다. 어느 단계든 실패하면 rollout하지 않고 멈추며
  사람이 원인을 보고 다음 migration으로 고친다(forward-fix). 자동 복원은 없다. 데이터가 망가졌을 때만 migrate 시작 시각으로
  PITR한다. 규칙은 [Database operator scripts](../../../infra/database/README.md#release-order) 실패 처리다
- 근거: 실패해도 이전 container가 계속 돌아 사용자 영향이 없다. RDS 복원은 새 instance·새 endpoint라 secret·security group을
  바꿔야 하고 CD에 RDS 생성 권한이 필요하다. 14일 PITR이 있어 release마다 snapshot을 따로 남기지 않는다
- 기각한 대안: schema 변경 release마다 직전 manual snapshot(PITR과 겹치고 snapshot 비용·삭제 관리가 늚), 자동 복원
- 재검토 조건: 사용자 release 뒤 무중단 목표가 생겨 rollout 실패 시간을 줄여야 할 때
- 출처: #237, Owner 확인 2026-11-04, #820(reference data 단계, Owner 확인 2026-12-17)
- pack 결정: [db.migration.rollback-path](../../development/agent-workflows/domain/swe-web/db.md#dbmigrationrollback-path)

## integrity-retention-lifecycle

Role·LOGIN user·grant 표는 [Database operator scripts](../../../infra/database/README.md#credential-boundary)가, RRPD 접근 원칙은
[Data retention](../../policies/data-retention.md#rrpd-db-접근-통제와-운영-관측)이 소유합니다.

#### db.integrity.role-separation

- 판정: Ask
- 상태: validated
- 고른 선택지: 기능별 여러 계정. NOLOGIN group role(`migration_owner`, `app_runtime`, `retention_worker`, `retention_disclosure`,
  `app_readonly`, `backoffice_runtime`, `backoffice_retention`)이 권한을 갖고, 서비스·사람마다 LOGIN user가 group의 member로 접속한다. 객체는
  `migration_owner`가 소유하고, table마다 허용 권한은 grant 표 하나(`packages/database/prisma/role-grants/role-grant-matrix.csv`)가
  원본이다. Default privilege는 PUBLIC만 막고 앱 role에 자동 grant를 두지 않는다. 규칙은
  [Database operator scripts](../../../infra/database/README.md#grant-표)다
- 근거: RRPD payload·식별 복원 table은 worker·disclosure만(disclosure는 백오피스 API 연결이고 읽기·열람 기록·승인된 보존 걸기·풀기
  열만, DELETE 없음), 감사 table은 append만, migration 기록은 사람 조회만(runtime은
  readiness가 쓰는 `finished_at`·`rolled_back_at` 두 열만) 닿게 해야 해서
  권한 경계가 실제로 다르다. 사람 조회를 운영자별로 나누고 credential 교체를 group 권한과 떼려면 LOGIN user가 따로 있어야 한다.
  runtime은 일반 table DML을 유지하되 보안·신고·차단·상태 전이 기록은 SELECT·INSERT만 갖는다(고치거나 지우는 code는 worker의
  탈퇴 archive뿐). worker는 계정 삭제·archive가 실제로 쓰는 연산과, 기한 파기가 지우기 시작하는 table의 DELETE·고르는 meta 열
  SELECT만 더 받는다. 3년이 지난 제재·임시조치 장부의 DELETE와, 신고가 끝나거나 조치가 풀린 뒤 다시 맞추는 재가입 제한(`RegistrationBlock`)의 사유·제재·기한 열 UPDATE, 다시 가입한 계정에 이을 기록(`AccountCarryover`)의 INSERT·DELETE도 worker가 갖는다(계정 삭제와 RRPD 보존이 한 serializable transaction이다. 딸린 행은 FK cascade가 소유자 권한으로 지우고 본문
  열은 닫힘). 신고 접수는 runtime이 `RetentionCase` anchor를 INSERT하고 `id` 열만 읽는다. 사람 조회도 RRPD 가운데
  `RetentionCase.id`만 읽어 복원 훈련이 행 수를 대조한다. 사람 조회는 secret·
  content 열을 뺀다. 새 table은 표에 넣고 같은 release의 grant 단계가 돌아야 열린다. Readiness는 끝나지 않았고
  되돌림 표시도 없는 migration이 없는지를 runtime 연결로 보므로 그 두 열만 읽는다(migration 이름·log·checksum은 닫힘). 되돌림 표시가
  있는 행은 사람이 schema를 정리하고 남긴 기록이고 다시 적용한 뒤에도 남으므로 세지 않는다. Connection 예산은 role별
  pool과 `max_connections` × 0.6 규칙이다([Connection budget](../../../infra/database/README.md#connection-budget)). 관리자 table은 백오피스
  role 둘만 쓴다: `backoffice_runtime`은 감사를 append만 하고, 보존이 끝난 관리자 기록의 폐기·익명화는 백오피스 host에만 credential이
  있는 `backoffice_retention`이 한다. 사용자 API role 셋은 관리자 table 권한이 없어 공개 ingress 뒤 process가 뚫려도 관리자 기록에
  닿지 않는다. 공개 법적 문서 판은 사용자 table이 아니라 공개 기록이라 `backoffice_runtime`이 초안을 쓰고 판을 더하며 철회 시각만
  고치고, `app_runtime`은 판 SELECT와 동의 기록 SELECT·INSERT만 갖는다(동의 기록을 고치거나 지우는 code 경로가 없음). 중대
  변경 판의 개정 안내 메일은 사용자 API가 승인 판을 찾아 회원마다 메일 outbox 행을 만들고, 판마다 안내 기록
  `LegalRevisionNotice`(판 id·대상 수·만든 시각, 개인정보 없음)를 `app_runtime`의 SELECT·INSERT로 남긴다. 공개 FAQ
  (`SupportFaqArticle`·`SupportFaqPlacement`)도 백오피스가 소유하는 콘텐츠라 `app_runtime`은 SELECT만 갖는다(처음 문안은 migration이
  넣고 사용자 API에 고치는 code 경로가 없음). FAQ를 쓰는 role도 `backoffice_runtime` 하나이고, 글은 지우는 기능이 없어 DELETE 없이
  SELECT·INSERT·UPDATE, 노출 위치는 뺄 수 있어 DELETE까지 갖는다. 금칙어 사전(`ModerationTerm`)도 `app_runtime`은 SELECT만 갖는다(기본 사전은
  배포의 reference 단계가 migration credential로 넣고 사용자 API에 고치는 code 경로가 없음). 사전을 쓰는 role은 `backoffice_runtime`이고 말과 분류는
  고칠 수 없어 INSERT와 방식·자리·사용 여부·시각 열의 UPDATE만 갖는다. 닉네임 검토 기록(`NicknameReviewItem`)은 `backoffice_runtime`이 넣고 닫으며
  탈퇴 때 `retention_worker`가 지운다. 공지(`GlobalNotice`)도 같은 콘텐츠라 `app_runtime`은 SELECT만, 회원이 닫은 공지 기록
  (`NoticeDismissal`)은 SELECT·INSERT만 갖는다(닫은 기록을 고치는 code 경로가 없고 탈퇴 때 `retention_worker`가 지움). 공지를 쓰는
  role은 `backoffice_runtime` 하나이고 게시 전 초안을 버리므로 DELETE까지 갖는다. 닫기 기록 권한은 없다(초안에 딸린 닫기 기록은 FK
  cascade가 table 소유자 권한으로 지움).
  `backoffice_runtime`이 사용자 table에서 읽는 값은 운영 요약·처리 대기 지표와 신고 처리가 쓰는 `ReportCase`의 열(신고 내용 포함), 신고된 글과 그 앞뒤 맥락의
  소개·매칭 메모·메시지 열(소개 사본을 보관소로 옮겼는지 보는 열 포함), 시즌 참여와 시즌 이름의 열, 제재·참여 숨김·임시조치 장부, 문의 처리와 FAQ별 문의 수 집계에 쓰는 `SupportTicket` 열·`SupportTicketMessage`, 회원 찾기와 상세가 쓰는 계정·표시 이름·로그인 실패·
  보안 기록·변경 이력의 열, 닉네임 재검사가 쓰는 `UserDisplayIdentity.updatedAt`, 코드 메일 조회가 쓰는 `VerificationCodeRequestLog`·`VerificationCode`·`AuthMailOutboxEvent`의 열, 끝낼
  session을 고르는 `AuthSession`의 회원·종료 시각·만료 시각 열, 정보 변경 기회를 열 수 있는지 보는
  `UserAcademicIdentityChangeAllowance`와 `UserProfileBasics`의 남은 기회 수와 `SeasonParticipant`·`SeasonParticipantProfileHistory`·`Season`의
  id·원천·학년도 열, 신고 없이 내린 조치와 닉네임 바꾸기에 적을 시즌을 고르는 `Season`의 준비 시작일 열과 `UserProfileBasics`의 회원 번호·캠퍼스 열, 닉네임을 임시 닉네임으로 바꾸고 되돌릴 때 보는 시즌 프로필과 그 이력의 닉네임 사본 정규화 열과 `SeasonMatchHistoryEntry`의
  id·상대 참여 id·상대 닉네임 열, 다시 가입한 회원의 전 계정을 찾는 `AccountCarryover`의 두 계정 id·보관 끝 열, 회원을 가리키지 않는 회원 의견 기간과 건수와 글, 제품 분석 합계와 그 화면이 쓰는 `Season`의 캠퍼스·학기·매칭 시작 날짜 열, 운영자가 시즌을 만들고 고칠 때 보는 `Season`의 나머지 날짜와 수정 시각 열·`SeasonDormitoryOperation`·`Dormitory`의 목록 열(이름·캠퍼스·인실·성별·매칭 지원·운영 여부·순서)이다(회원마다 있는 가입 경로와 이을 기록의 이메일 hash, 요청 IP·browser hash, session token hash, 단과대·출생 연도, 성별, 코드 hash·메일 본문 열은 없음). 인증 사건 목록과 집계는 이 보안 기록과 계정의 열을 쓴다. 쓰는 것은 문의의 상태·시각 열과 이의 결정 열(결과·결정 시각·감사 사건 id) UPDATE, 메일로 온 이의를 옮겨 적는 `SupportTicket` INSERT(결정 열과 FAQ 출발 열은 뺌), 메시지와 회원
  알림(`UserNotification`과 그 발행·메일 대기열 `NotificationOutboxEvent`·`NotificationMailOutboxEvent`)의 INSERT, 회원의 session을 끝내는
  `AuthSession` 종료 시각 열 UPDATE와 `AuthSecurityEvent`·`AccountChangeEvent` INSERT, 정보 변경 기회를 여는 `UserAcademicIdentityChangeAllowance` INSERT와 남은 기회·초기화 까닭(`resetReason`)·수정 시각(`updatedAt`) 열 UPDATE, `UserProfileBasics`의 캠퍼스·성별 남은 기회와 수정 시각 열 UPDATE, 신고 처리가 쓰는 신고 상태 열 UPDATE와 `ReportCaseEvent` INSERT, 제재·참여 숨김·임시조치
  장부의 INSERT(숨김 해제, 임시조치 끝과 복원, 제재 철회는 열 UPDATE), 가린 글과 참여 숨김 열·계정 상태 열의 UPDATE, 닉네임을 바꾸고 되돌리는 `UserDisplayIdentity`의 닉네임 세 열·수정 시각과 시즌 프로필·그 이력·`SeasonMatchHistoryEntry`의 닉네임 사본 열 UPDATE와 `UserDisplayIdentityNicknameChangeEvent` INSERT, 탈퇴한 피신고인의 보존 요청과 이용이 제한된 회원의 탈퇴 요청(`SafetyRetentionRequest`)
  INSERT, 홍보 링크(`PromotionLink`)의 INSERT와 끝낸 시각 UPDATE, 시즌을 만들고 고치는 `Season`의 INSERT(강제 상태 열은 뺌)와 날짜·수정 시각 열 UPDATE, `SeasonDormitoryOperation`의 INSERT와 운영 여부·호실 선택일·수정 시각 열 UPDATE뿐이다. 그 요청에서 읽는 것은 탈퇴 요청의 결과를 보일 열(종류·대상 회원·요청 시각·건너뛴 시각과 이유·시즌 끝 날짜)뿐이고 신고 id와 감사 사건 id는 없다. 알림의 내용·읽음 열과 문의의 메일 회신 칸은 읽지 않고, 지우는 권한은 회원 의견 글(`MemberFeedbackNote`) 하나뿐이다(임시조치로 지우는 글은 본문 열을 비움)
- 기각한 대안: group role에 LOGIN 직접(운영자별로 나눌 수 없음), 서비스 이름으로 role을 새로 짓기(SQL·env·test 이름만 바뀜),
  계정 삭제를 나눠 사용자 table 변경을 runtime transaction으로(두 transaction 사이 실패 때 보존 없이 삭제되거나 그 반대),
  default privilege로 runtime에 새 table DML 자동 부여(RRPD·감사 table이 처음부터 열림), 관리자 기록 폐기·익명화를
  `retention_worker`나 `backoffice_runtime`에 줌(앞은 user host process에, 뒤는 일상 백오피스 credential에 감사 삭제가 생김), 사람 조회에 비밀 열만 제외(통신
  내용을 일상 권한으로 봄), pool 하나 유지, 80% 규칙(사람 비상 접속 자리가 줄어듦), readiness를 DB 연결만 보기(실패한
  migration 위에서 ready가 됨), readiness용 SECURITY DEFINER 함수(소유자 권한으로 도는 객체가 하나 늘고 grant 표 밖 경로가 생김)
- 이전 선택: 2026-11-04 group role 여섯(`backoffice_runtime`까지, 관리자 table 없음). 바꾼 이유: 관리자 감사 table을 만들며
  (재검토 조건) 폐기·익명화 credential을 따로 둠. 출처 #949, Owner 확인 2026-11-21. 2026-11-21 백오피스 role은 관리자 table만,
  사용자 API runtime은 legal table에 일반 DML. 바꾼 이유: 법적 문서 판을 백오피스가 쓰고 사용자 API는 읽기만 하게 했고(재검토 조건
  "runtime 권한을 table별로 더 좁힐 때"), 중대 변경 승인이 회원 수 하나를 읽음(재검토 조건 "백오피스 기능이 사용자 table 열을 읽어야
  할 때"). 출처 #996, Owner 확인 2026-11-17(회원이 0명일 때만 중대 변경 승인). 2026-11-21 `backoffice_runtime`이 회원 수만 내는
  view `LegalNoticeRecipientCount` 하나를 읽음(중대 변경 판은 회원이 0명일 때만 승인, 재동의 필요 판도 Owner 2026-11-25부터 같은
  검사를 쓰다가 사용자 API 재동의 gate([authentication.md AU-R156](../../policies/authentication.md))가 생겨 거둠). 바꾼 이유:
  사용자 API가 승인된 중대 판의 개정 안내 메일을 보내 회원 수 검사가 필요 없어져 view·typed SQL·grant 행을 함께 지움. 출처 #721,
  Owner 확인 2026-12-09. 2026-12-09 `backoffice_runtime`은 사용자 table에서 읽는 값이 없음. 바꾼 이유: 백오피스 운영 요약이 처리
  대기 수와 가장 오래 기다린 시간을 읽음(재검토 조건 "백오피스 기능이 사용자 table 열을 읽어야 할 때", 열 단위로 더함). 출처 #1316,
  Owner 확인 2026-12-14. 2026-11-21 `retention_disclosure`는 읽기와 열람 기록 INSERT만 받고 백오피스 LOGIN user가 없음. 바꾼 이유:
  백오피스가 RRPD 열람과 승인된 보존 걸기·풀기를 맡음. 출처 #950·#1357, Owner 확인 2026-12-14.
  2026-12-14 `app_runtime`은 FAQ table 둘에 일반 DML. 바꾼 이유: FAQ를 쓰는 사용자 API code가 없고 처음
  문안을 migration이 넣음(재검토 조건 "runtime 권한을 table별로 더 좁힐 때"). 출처 #1358, Owner 확인 2026-12-21. 2026-12-21 `app_runtime`은 공지 table에 일반 DML.
  바꾼 이유: 공지는 백오피스가 소유하는 콘텐츠이고 사용자 API에는 쓰는 code가 없음(같은 재검토 조건). 출처 #1369, Owner 확인 2026-12-21. 2026-12-14
  `backoffice_runtime`은 사용자 table에서 운영 요약이 세는 열만 읽음. 바꾼 이유: 백오피스가 문의에 답하고 문의를 끝냄(재검토 조건 "백오피스
  기능이 사용자 table 열을 읽어야 할 때", 쓰기도 열 단위로 더함). 출처 #1414, Owner 확인 2026-12-22. 2026-12-22
  `backoffice_runtime`은 회원 계정·보안 기록 table을 읽지 않음. 바꾼 이유: 백오피스가 회원을 찾고 상세를 봄(같은 재검토 조건, 읽는 열만 더함). 출처 #1412, Owner 확인 2026-12-23. 2026-12-22
  `backoffice_runtime`은 FAQ table 권한이 없음. 바꾼 이유: 백오피스가 FAQ를 쓰고 게시하고, 문의가 어느 FAQ에서 왔는지 셈(같은 재검토 조건). 출처 #1445,
  Owner 확인 2026-12-23.
  2026-12-23 `backoffice_runtime`은 코드 요청과 인증 메일 기록을 읽지 않음. 바꾼 이유: 백오피스가 메일 주소로 코드 요청과 발송 상태를 봄(같은
  재검토 조건, 읽는 열만 더함). 출처 #1412, Owner 확인 2026-12-23.
  2026-12-23 `backoffice_runtime`은 회원의 session·보안 기록·계정 변경 기록을 쓰지 않음. 바꾼 이유: 백오피스가 회원의 session을 모두
  끝냄(같은 재검토 조건, 쓰기도 열 단위로 더함). 출처 #1454, Owner 확인 2026-12-23.
  2026-12-23 `app_runtime`은 금칙어 사전에 일반 DML, `backoffice_runtime`은 권한이 없음. 바꾼 이유: 백오피스가 금칙어를 더하고 고치며
  걸리는 닉네임을 다시 검사함(재검토 조건 "백오피스 기능이 사용자 table 열을 읽어야 할 때"와 "runtime 권한을 table별로 더 좁힐 때").
  출처 #1435, Owner 확인 2026-12-23.
  2026-12-23 `backoffice_runtime`은 신고에서 운영 요약이 세는 열만 읽고 신고된 글·제재 장부·계정 상태에 닿지 않음. 바꾼 이유: 백오피스가 신고를
  검토하고 제재·글 가림을 정함(재검토 조건 "백오피스 기능이 사용자 table 열을 읽어야 할 때", 쓰기도 열 단위로 더함). 출처 #263·#264, Owner 확인 2026-12-24.
  2026-12-24 `backoffice_runtime`은 제재 행을 고치지 않고 보존 요청 행을 읽지 않음. 바꾼 이유: 백오피스가 제재를 취소하고 바꾸며, 이용이 제한된
  회원의 탈퇴를 요청하고 그 결과를 봄(같은 재검토 조건). 출처 #1482, Owner 확인 2026-12-24.
  2026-12-24 `backoffice_runtime`은 닉네임과 그 사본, 닉네임 변경 이력을 쓰지 않음. 바꾼 이유: 백오피스가 이용 기준을 어긴 닉네임을 임시
  닉네임으로 바꾸고 되돌림(같은 재검토 조건, 쓰기도 열 단위로 더함). 출처 #1151, Owner 확인 2026-12-25.
  2026-12-25 `backoffice_runtime`은 문의를 새로 만들지 않고 이의의 결정을 적지 않음. 바꾼 이유: 백오피스가 조치에 대한 이의를 결정하고, 로그인할 수
  없는 회원이 메일로 보낸 이의를 옮겨 적음(같은 재검토 조건, 쓰기도 열 단위로 더함). 출처 #1507, Owner 확인 2026-12-25.
  2026-11-10 readiness는 실패하거나 되돌린 migration 행이 하나라도 있으면 준비되지 않았다고 답함. 바꾼 이유: 되돌림 표시가 있는 행은 다시 적용한
  뒤에도 남아, 문서대로 정리해도 준비 상태가 돌아오지 않음. 출처 #1590, Owner 확인 2026-12-27.
  2026-12-27 `backoffice_runtime`은 `Season`에서 id·학년도·이름·끝 날짜만 읽음. 바꾼 이유: 백오피스가 제품 분석 합계를 시즌과 견주고 홍보 링크를 만듦(재검토
  조건 "백오피스 기능이 사용자 table 열을 읽어야 할 때"). 회원마다 있는 가입 경로는 읽지 않음. 출처 #1639, Owner 확인 2026-12-31.
  2026-12-31 `backoffice_runtime`은 `Season`의 준비 시작일과 `UserProfileBasics`를 읽지 않음. 바꾼 이유: 신고 없이 내린 조치와 닉네임 교체에 그 회원의
  진행 중인 시즌을 적음(재검토 조건 "백오피스 기능이 사용자 table 열을 읽어야 할 때"). 성별은 읽지 않음. 출처 #1692, Owner 확인 2027-01-02.
  2027-01-02 `backoffice_runtime`은 `UserProfileBasics`에 쓰지 않음. 바꾼 이유: 운영자가 캠퍼스나 성별을 고칠 기회를 열 때 남은 기회 수를 고침. 캠퍼스와
  성별 값은 고치지 못하고 성별은 읽지도 않음. 출처 #1709, Owner 확인 2027-01-02
  2027-01-03 `backoffice_runtime`은 `Season`을 읽기만 하고 `SeasonDormitoryOperation`과 `Dormitory`에 닿지 않음. 바꾼 이유: 운영자가 백오피스에서 학기를
  만들고 날짜와 운영하는 생활관을 고침. 강제 상태 열은 읽지도 쓰지도 않고, 만든 학기의 캠퍼스·학년도·학기·이름은 고치지 못하며 지우지 못함. 출처 #1727,
  Owner 확인 2027-01-03
- 재검토 조건: 백오피스 기능이 사용자 table 열을 읽어야 할 때(열 단위로 더함), 관리자 기록 정리가 백오피스 host 밖으로 옮겨 갈 때, runtime 권한을
  table별로 더 좁힐 때, target `max_connections`가 규칙을 넘을 때. 마지막 조건은 target 실측(`db.t4g.micro`,
  `max_connections` 78, 예약 5)에서 걸렸고, instance class는 그대로 두고 사용자 API runtime pool을 10에서 7로 줄였다(#238).
  실시간 platform이 runtime role에 instance마다 pool 밖 LISTEN 연결 하나를 더하며 같은 예산을 지키려고 runtime pool을 6으로
  줄였다(#1180)
- 출처: #237, #238, #862, #886, #949, #996, #721, #1180, #950, #1357, #1358, #1369, #1414, #1412, #1445, #1454, #1435, #263, #264, #1482, #1151, #1507, #1590, #1639, #1727, Owner 확인 2026-11-04(role·grant·예산)·2026-11-07(`migration_owner`의 database CREATE)·2026-11-08
  (사람 조회의 `RetentionCase.id`)·2026-11-09(micro 유지와 pool 7)·2026-11-10(readiness의 두 열 SELECT)·2026-11-21(`backoffice_retention`과
  백오피스 예산 runtime 5·정리 1·disclosure 1)·2026-12-09(회원 수 view를 지우고 사용자 API가 개정 안내 기록을 씀)·2026-12-14(LISTEN 연결 1과 runtime pool 6)·2026-12-21
  (FAQ table과 공지는 `app_runtime` SELECT만)·2026-12-23(금칙어 사전은 `app_runtime` SELECT만)·2026-12-24(백오피스의 신고 처리 권한, 제재 취소와 탈퇴 요청 권한)·2026-12-25(백오피스의 닉네임 바꾸기 권한)·2026-12-27
  (readiness가 되돌림 표시 행을 세지 않음)·2026-12-31(제품 분석 합계와 홍보 링크)·2027-01-03(백오피스의 시즌 쓰기 권한)
- pack 결정: [db.integrity.role-separation](../../development/agent-workflows/domain/swe-web/db.md#dbintegrityrole-separation)

#### db.integrity.retention-execution

- 판정: Ask
- 상태: validated
- 고른 선택지: 주기 작업. 정리 sweep과 outbox dispatcher는 사용자 API instance 하나 안에서 돌고, 작업마다 마지막 성공 시각과
  실패 수를 공통 metric으로 낸다([Background job metrics](../../../apps/api/src/platform/background-jobs/README.md)). 배포는 옛·새 container를
  잠깐 함께 띄우므로, 자료를 바꾸는 예약 작업은 PostgreSQL session advisory lock을 쥔 container만 시작한다. 잠금은 instance의
  LISTEN 연결이 쥐고, 배포는 보낼 곳을 바꾸기 전에 옛 container가 도는 작업을 끝내고 잠금을 넘기게 한다. 관리자 기록 정리(감사 3년 폐기, 끝난 승인 요청·
  회수된 역할 부여 3년 폐기, 비활성 관리자 계정 익명화, 끝난 session·WebAuthn challenge·초대·비밀번호 재설정 code 7일 정리)는 사용자 API sweep이 아니라
  백오피스 API instance 하나의 예약 작업이 `backoffice_retention`으로 돈다([data-retention.md DR-R5](../../policies/data-retention.md),
  [data-retention.md DR-R6](../../policies/data-retention.md)). 작업마다 실행 위치는 하나다. 사용자 API의 예약 실행은 상태 전이
  (`lifecycle_sweep`, 5분과 시즌 경계)와 archive job·보존 기한 파기(`retention_sweep`, 15분) 둘이고, 파기 작업마다 예외를 격리하고
  시간 상한(batch 500행·문장 10초, 작업 10초, 실행 120초)을 두며 작업별 마지막 성공 시각·실패 수·지운 건수·기한 지난 가장 오래된
  행의 나이를 낸다([Lifecycle README](../../../apps/api/src/app/lifecycle/README.md)). 지운 건수는 같은 삭제 문장이 작업·날짜(KST)별
  `DataDisposalRecord` 행에 더한다
- 근거: 기한이 사람 기억에 기대지 않고, 공통 metric 두 개로 경보 규칙 하나가 모든 작업의 멈춤·실패를 본다. Session
  잠금은 새 table 없이 두 container의 작업을 한쪽으로 모으고, 쥔 process가 죽으면 연결과 함께 풀려 기한을 기다리지 않는다. 관리자 table의 domain owner는 백오피스이고, 사용자 API가 관리자 schema를 알거나 user host에 관리자 기록
  삭제 권한을 두지 않는다
- 기각한 대안: lease table(기한 갱신·만료 처리가 더 들고 죽은 process의 작업이 만료까지 멈춤), 옛 container를 먼저 멈추는 배포(배포마다
  몇 초씩 요청이 끊김), 작업마다 겹쳐 돌아도 되게 고침(작업이 늘 때마다 다시 증명해야 함), 별도 worker container(chat·notification
  dispatcher를 옮길 수 없고 재검토 조건이 아직 없음), 관리자 기록 정리를 사용자 API lifecycle sweep에 둠(lifecycle은 정책 code를 두지
  않고, user host process 침해 때 관리자 기록에 닿음)
- 재검토 조건: 사용자 API instance가 배포 중이 아닌 때에도 2개 이상이 되거나 sweep이 응답 지연을 만들 때, 백오피스 API instance가 2개 이상이 될 때,
  7일 안에 두 번 작업 실패 없이 기한 지남 경보가 오거나 파기 실행이 120초 상한에 걸리거나 그 실행 중 DB CPU credit·API 응답 지연
  경보가 올 때(파기 실행을 별도 process로)
- 출처: #862, #949, #1218, #1483, Owner 확인 2026-11-04·2026-11-21(관리자 기록 정리 위치)·2026-12-24(배포 중 작업 잠금)
- pack 결정: [db.integrity.retention-execution](../../development/agent-workflows/domain/swe-web/db.md#dbintegrityretention-execution)

#### db.integrity.audit-tables

- 판정: Ask
- 상태: validated
- 고른 선택지: 관리자 행위 감사는 append-only table 하나(`AdminAuditEvent`)로 두고(관리자 계정 table과 함께 만듦), RRPD 열람 기록
  `RetentionAccessLog`는 따로 둔다. 열람 기록은 운영자·근거를 적지 않고 승인 요청과 `AdminAuditEvent` 행의 id를 FK 없이 가리킨다
  (두 기록의 폐기 시각이 다름). 감사 table 셋은 앱에서 기록하는 role이 INSERT·SELECT만 받는다
  (`SeasonOperationAuditEvent`는 runtime, `RetentionAccessLog`는 disclosure, `AdminAuditEvent`는 `backoffice_runtime`). 감사 행이 가리키는
  부모(시즌, 관리자 계정, 승인 요청) FK는 삭제·수정 모두 `Restrict`라 부모를 지우거나 id를 바꿔도 감사 행이 사라지거나 바뀌지
  않고, 관리자 계정은 지우지 않는다. 같은 계정·역할의 활성 부여는 하나이고(partial unique index), 정리 조건이 기대는 상태·시각
  짝(승인 요청의 닫힘 시각, 계정의 비활성화·익명화, session 회수 사유, 감사의 관리자 actor)은 CHECK 제약이 막는다.
  `AdminAuditEvent`의 3년 폐기는 `backoffice_retention`의 DELETE만 하고, `SeasonOperationAuditEvent`의 3년 폐기도 같은 방식으로
  `retention_worker`의 DELETE만 한다. `RetentionAccessLog`는 3년이 지나면 RRPD table로서 worker가 행을 지우고(grant 표의 RRPD
  worker DML), 지운 건수는 `DataDisposalRecord`에 남는다
- 근거: RRPD 열람 기록은 보존·폐기 주기(3년)와 disclosure 권한이 관리자 감사와 다르다. 시즌 운영이 백오피스로 옮겨 가면 관리자
  감사가 시즌 운영 감사를 흡수해 감사가 두 곳으로 나뉘지 않는다. append-only는 grant 표와 smoke가 막는다. 부모 삭제·id 변경의
  cascade는 권한과 무관하게 감사 행을 지우거나 고치므로 FK로 막는다(#868). 상태와 시각이 어긋난 행은 정리 대상에서 빠져 보존
  기한을 넘기므로 쓰기 code가 아니라 DB 제약이 마지막에 막는다
- 기각한 대안: 셋 다 한 table(RRPD 폐기와 관리자 감사 보존·권한이 섞임), 셋 다 따로(시즌 운영이 옮겨 오면 감사가 나뉨), 관리자
  감사 table을 관리자 계정보다 먼저(FK 없는 table을 나중에 다시 고침)
- 이전 선택: 2026-11-04 감사 table 둘, `SeasonOperationAuditEvent`의 Season FK `Cascade`. 바꾼 이유: 관리자 계정·감사 table을 만듦
  (재검토 조건), 시즌 삭제가 감사를 지우는 경로를 닫음(#868). 출처 #949, Owner 확인 2026-11-21. 2026-11-08 `RetentionAccessLog`의
  3년 처리는 열람자·목적 열을 비우는 UPDATE. 바꾼 이유: 기한이 지난 RRPD 행은 값만 비우지 않고 지우고 지운 사실은 파기 기록 table이
  남김. 출처 #1218. 2026-11-21 `RetentionAccessLog`가 열람자·승인·목적을 자유 문자열로 가짐. 바꾼 이유: 백오피스 계정·승인·감사와
  이어지지 않아 id로 가리킴. 출처 #950·#1151·#1357, Owner 확인 2026-12-14
- 재검토 조건: 시즌 운영을 백오피스로 옮길 때, 감사 보존이 append-only 밖 보관(WORM)을 요구할 때
- 출처: #862, #868, #949, Owner 확인 2026-11-04·2026-11-21
- pack 결정: 없음

#### db.integrity.recovery-target

- 판정: Ask
- 상태: validated
- 고른 선택지: RPO 10분·RTO 2시간. 값의 원본은 [RDS setup and backup checklist](../../../infra/aws/rds-setup-checklist.md#initial-rpo--rto-target)이고
  restore drill은 첫 production 전 한 번, 그 뒤 분기마다 한 번이다([Backup and restore drill runbook](../../../infra/database/runbooks/backup-restore.md))
- 근거: RDS가 transaction log를 5분마다 올리고 latest restorable time은 그보다 늦게 반영된다. target에서 잰 지연이
  3.6~7.6분(7회)이라 PITR로 잃을 수 있는 데이터는 10분 안이다. 첫 target drill의 DB 복원은 약 19~24분이었다. RTO는 복원 요청부터 복원 instance에 API를
  연결해 smoke를 통과할 때까지이고 single-AZ·작은 DB에서 사람이 진행하는 절차의 상한이다
- 기각한 대안: 목표 없이 첫 drill 실측만(통과 판정이 없음)
- 재검토 조건: 첫 drill 실측이 2시간을 넘을 때, 데이터 크기나 instance class가 바뀔 때, 사용자 release 뒤 가용성 목표가 생길 때
- 출처: #862, #886, Owner 확인 2026-11-05(목표)·2026-11-10(target 실측 뒤 RPO 10분)
- pack 결정: 없음
