# Legal API module architecture

Legal 도메인의 server-side boundary map이다. 이 문서는 `apps/api/src/compliance/legal`의 공개 법적 문서 판 열람, 가입 동의 저장, 재동의 대기·기록, 중대 판 개정 안내 대상 찾기 책임을 빠르게 파악하기 위한 orientation note다.

## Public boundary

- `LegalModule`: 공개 legal document HTTP API와 재동의 API provider wiring을 제공한다. 외부 도메인에 repository/concrete provider를 export하지 않는다.
- 재동의 gate 판정(`queries/legal-reconsent-pending.query.ts`의 `readLegalReconsentGate`): Auth session이 로그인·갱신, 확인 시각 뒤 요청, 열린 실시간 연결의 판정에서 부르는 plain 함수다. 회원이 지금 재동의를 빚졌는지와, 승인됐지만 아직 시행 전인 재동의 필요 판의 가장 이른 시행 시각을 낸다(`authentication.md` AU-R156).
- 재동의 필요 판의 시행 시각(같은 파일의 `readLegalReconsentSchedule`): Auth가 열린 실시간 연결을 판정할 때 부르는 plain 함수다. 승인된 재동의 필요 판의 이미 시행된 가장 늦은 시각과 다음 시행 시각을 낸다(`authentication.md` AU-R163).
- 공개 열람(`LegalController`, class 단위 `@Public()`, 가입 전 사용자도 문서를 읽어야 함):
  - `GET /api/legal/documents/:kind/active`: 그 kind의 시행 중 판.
  - `GET /api/legal/documents/active-bundle`: 회원가입에 필요한 4종 문서(`이용약관`, `개인정보 처리방침`, `개인정보 수집·이용 동의`, `만 14세 이상 확인`)의 시행 중 판. 하나라도 없으면 partial success를 만들지 않는다.
  - `GET /api/legal/documents/:kind/page?version=YYYY-MM-DD`: 보고 있는 판(`version`이 없으면 시행 중 판), 판 목록(최신이 앞, 시행 예정 포함), 시행 예정 판 요약. 없는 판이나 형식이 틀린 값은 404 `LEGAL_DOCUMENT_VERSION_NOT_FOUND`다.
  - `GET /api/legal/documents/:kind/versions/:versionKey/comparison`: 그 판과 바로 앞 판의 조항 대조표. 조항은 level 2 heading이고 "제N조" 접두(없으면 heading 전체)로 짝짓는다. 첫 판은 `previousVersionKey: null`과 빈 `articles`다.
  - `GET /api/legal/revision-notices`: kind별 시행 예정 판 요약(초기화면 개정 예고).
  - 요청 한도: Web SSR이 부르는 문서 화면·판 대조표·개정 예고 handler 셋(`getDocumentPage`·`getVersionComparison`·`getRevisionNotices`)은 `@SkipThrottle()`로 IP 기본 한도(분당 60)에서 빠진다. Web SSR은 방문자 주소(`X-Forwarded-For`)를 싣지 않고 모든 방문자의 화면을 Web 주소 하나로 부르므로(forwarding trust는 BFF가 실은 값만 믿음), 한도 안이면 bot 하나가 모든 방문자를 마지막 성공본으로 떨어뜨린다. 방문자별 한도는 ingress 렌더 경로가 맡는다([user-host README](../../../../../infra/user-host/README.md#렌더-경로-요청-한도)). 가입 화면이 BFF로 부르는 `active-bundle`, 옛 `active`, 재동의 API는 한도 그대로다.
- 재동의(`LegalConsentController`, class 단위 `@RequireCapability()`·`@AllowPendingReconsent()`, 로그인 필요, 재동의를 빚진 회원도 들어옴):
  - `GET /api/legal/consents/pending`: 다시 동의해야 하는 kind와 그 시행 중 판.
  - `POST /api/legal/consents`: 판 id 목록에 `AGREE` 기록(`source` `RECONSENT`)을 쓴다. 각 id가 그 회원이 빚진 kind의 시행 중 판이 아니면 아무것도 쓰지 않고 409 `LEGAL_CONSENT_STALE`이다. 남은 대기가 없으면 같은 transaction에서 그 회원의 모든 session 재동의 표시를 지운다(`ports/reconsent-completion.port.ts`를 auth가 구현해 등록한다. 등록이 없으면 API가 시작하지 않는다).
- signup legal acceptance persistence: auth signup transaction 안에서 kind별 시행 중 판 id를 검증하고 `LegalAcceptanceRecord` 4건을 저장한다.
- 개정 안내(`LegalRevisionNoticeCommand`, `LegalModule`이 export): lifecycle sweep task `legalRevisionNoticeSweep`이 주기마다 부른다. 아래 [개정 안내](#개정-안내).
- 시행 중인 처리방침이 표에 어떤 행을 적었는지(`queries/privacy-policy-rows.reader.ts`의 `PrivacyPolicyRowsReader`): 처리방침이 적은 것만 모으는 module이 상속해 쓰는 class다. 제품 분석이 세도 되는지와 탈퇴할 때 쓴 글을 받아도 되는지가 이 답을 쓴다. 답은 1분 동안 기억하되 한국 시간 자정을 넘기지 않고, 읽지 못한 답은 기억하지 않는다. 표의 caption과 행 이름을 받아, 그 행이 끊기지 않고 이어진 판 가운데 첫 판의 시행일을 낸다. 시행 중인 판에 행이 하나라도 없으면 null이다. 이 판정은 DB를 모르는 순수 함수(`domain/policy-table-rows.policy.ts`의 `policyRowsSince`)가 하고, 판은 `queries/privacy-policy-retention-rows.query.ts`가 읽어 넘긴다.
- 개정 안내 판이 아직 살아 있는지(`queries/legal-revision-notice.query.ts`의 `isLegalRevisionNoticeLive`): auth 메일 dispatcher가 개정 안내 메일마다 발송 직전에 부르는 plain 함수다. 판이 있고 철회되지 않았는지만 낸다.

## 판과 시각

- 판 하나가 `LegalDocumentVersion` 행 하나이고, 게시한 판의 내용은 바뀌지 않는다(어느 runtime role도 내용 열 UPDATE·DELETE 권한이 없음). 규칙은 [legal-basis.md](../../../../../docs/policies/legal-basis.md) `LB-R6`, 결정은 [DB 결정 기록](../../../../../docs/architecture/decisions/db.md) `db.schema.history-model/legal`이다.
- 판의 공개 key는 시행일(`effectiveDate`, 한국 시간 날짜)이다. 시행 시각은 시행일 00:00 한국 시간이고, 상태(시행 예정·시행 중·이전)와 적용기간은 상태 열 없이 DB 시각으로 계산한다(`@repo/legal-util`의 `buildLegalVersionTimeline`). 이전 판 기록(`HISTORICAL`)은 늘 이전 판이고 자기 적용 끝 날짜를 갖는다.
- 공지가 시작되지 않은 판(`publishedAt`이 DB 시각보다 뒤)과 철회한 판은 읽지 않는다. 철회 시각은 공지 기간이 있는 판에만, 시행 시각 전 값으로만 쓸 수 있다(DB CHECK).
- 판의 본문(`summaryItems`·`sections`)은 형식 version(`contentSchemaVersion`)을 갖고, `domain/legal-version.ts`의 version별 reader가 지금 모양으로 읽는다. 읽는 법이 없는 version은 읽기 실패로 다룬다. 게시 판의 승인 사실(게시 요청자·승인자·자기 승인)은 승인 요청에서 복사한 값이다.
- 옛 두 endpoint의 `effectiveAt`·`lastModifiedAt`은 그 한국 시간 날짜의 `T00:00:00.000Z`이고(Web이 앞 10자를 날짜로 읽음), 새 endpoint의 날짜는 `YYYY-MM-DD`다. `lastModifiedAt`은 이전 판 기록과 kind의 첫 게시는 시행일, 그 뒤 판은 승인일(한국 시간)이다. 호환 결정은 [BE 결정 기록](../../../../../docs/architecture/decisions/be.md) `be.api.compatibility/legal`이다.
- 재동의 대기: kind마다 시행이 시작된 재동의 필요 판 가운데 가장 늦은 판 R에 대해, 그 회원의 `AGREE` 기록이 R이나 R 뒤 판에 없으면 대기다(`LB-R11`). 재동의 필요는 이용약관·개인정보 수집·이용 동의·만 14세 확인에만 켤 수 있다(DB CHECK).

## 개정 안내

- 승인된 중대 판(`SIGNIFICANT`) 가운데 공지가 시작됐고(`publishedAt` ≤ DB 시각) 시행일이 아직 오지 않았으며(시행일 > 오늘 KST) 철회하지 않고 안내 기록 `LegalRevisionNotice`가 없는 판을 찾는다(`queries/legal-revision-notice.query.ts`, `LB-R10`).
- 판마다 Serializable transaction 하나에서 안내 기록이 없고 철회되지 않았음을 다시 확인하고, 호출자가 넘긴 메일 appender(lifecycle이 auth 메일 outbox writer를 넘김, legal은 auth mail을 import하지 않음)가 탈퇴하지 않은 회원마다 outbox 행을 만들게 한 뒤, 판 id가 key인 안내 기록(대상 수·만든 시각)을 쓴다. 예약 실행은 [작업 잠금](../../platform/background-jobs/README.md#작업-잠금)을 쥔 API만 시작하므로 두 sweep은 그 문서가 적은 남는 한계에서만 겹친다. 그때도 한 판에 한 번만 넣도록 이 transaction은 첫 문장에서 안내 대기열의 advisory lock을 잡는다. 겹치면 뒤에 온 쪽은 앞 쪽이 commit할 때까지 기다린 뒤 직렬화 충돌을 한 번 만나고, 다시 실행돼 기록을 보고 아무것도 넣지 않는다. lock이 없으면 앞 쪽의 commit이 늦을 때 충돌이 되풀이돼 재시도를 다 쓴다. 이 transaction의 일은 회원 수에 비례하므로 Prisma 기본 상한(5초) 대신 1분 상한(`LEGAL_REVISION_NOTICE_TRANSACTION_TIMEOUT_MS`)으로 연다. 로컬 PostgreSQL에서 시간은 회원 수에 비례했고 회원 4만 명은 기본 상한을 넘었다(실행마다 시간이 달랐다). 운영 DB는 로컬보다 느릴 수 있으므로 회원이 2만 명을 넘으면 운영 DB에서 시간을 다시 재고 판을 여러 transaction으로 나눠 넣을지 정한다.
- 메일의 만료 시각은 시행 순간(시행일 00:00 KST)이다. 철회한 판의 아직 나가지 않은 메일은 auth 메일 dispatcher가 `isLegalRevisionNoticeLive`로 보고 보내지 않는다. 발송 차례가 오기 전에 탈퇴한 회원의 메일은 탈퇴 transaction이 끝내고(`account-lifecycle`), dispatcher가 이미 집은 메일도 보내기 전에 탈퇴를 확인한다.

## 마지막 성공 묶음

- `LegalPublishedVersionReader`는 DB 시각과 게시 판을 읽고, 성공하면 kind별 묶음을 process memory에 둔다. 먼저 시작해 늦게 끝난 읽기는 더 새 DB 시각의 묶음을 덮지 않는다. DB 읽기가 실패하면 그 묶음으로 같은 계산을 하고 현재 시각은 마지막 DB 시각에 monotonic 경과를 더한 값이다(서버 wall clock을 쓰지 않음). 묶음이 없으면 503 `LEGAL_DOCUMENTS_UNAVAILABLE`이다.
- 읽기 창: DB 읽기 뒤 창(`LEGAL_PUBLIC_READ_REUSE_WINDOW_MS`, 기본 5초, 0이면 창 없음, 최대 60초, `config/legal.config.ts`) 동안 같은 kind를 읽는 요청은 DB를 다시 읽지 않고 그 묶음과 현재 시각(그 DB 시각 + monotonic 경과)으로 답한다. 창은 그 DB 시각 다음의 KST 00:00을 넘지 않아 시행일 경계는 제때 바뀐다. 새로 승인하거나 철회한 판은 화면에 최대 창만큼 늦게 보인다(시행 시각·공지 시작·공지 기간 계산은 그대로). 창이 있으면 같은 kind 묶음을 읽는 동시 요청은 진행 중 DB 읽기 하나를 같이 기다린다. 1.5초 상한은 그 읽기 시작부터 재어 같이 기다린 요청이 모두 같은 때 포기하고, 상한이 지난 읽기에는 합류하지 않고 새로 읽는다(끝나지 않는 읽기 하나가 뒤 요청을 잡지 않음). Bot이 공개 화면을 연달아 불러도 DB 읽기가 요청 수만큼 늘지 않게 하는 장치다.
- DB 읽기(시각·게시 판 조회·행 변환)는 1.5초(`LEGAL_DATABASE_READ_TIMEOUT_MS`) 안에 끝나지 않으면 실패로 보고 memory 묶음으로 답한다(늦게 온 결과는 쓰지 않음). 이 상한은 Web 문서 요청 timeout(3초, `apps/web/src/legal/api/legal-document.server.ts`)보다 짧아, DB가 멈춰도 Web이 API를 포기하기 전에 memory 응답을 받는다.
- 읽기가 실패하면 실패한 단계(DB 시각·게시 판 조회·행 변환), kind, 오류 종류와 code(Prisma code나 SQLSTATE), 대체 결과(memory·unavailable)를 warn log 한 줄로 남긴다. driver 메시지는 query 값을 담을 수 있어 남기지 않는다.
- 단일 instance process 상태다. 한계는 [Runtime composition and process state](../../../../../docs/architecture/backend/runtime-composition-and-process-state.md)의 process-local state 표가 소유한다.
- 요청마다 `api_legal_document_reads_total{endpoint,source,outcome}`을 하나 올린다(`source`는 `database`·`reused`·`memory`, `outcome`은 `ok`·`not_found`·`unavailable`). `reused`는 읽기 창 안 응답이다. `source=memory`나 `outcome=unavailable` 읽기가 10분 창에 하나라도 있으면 경보 `ApiLegalReadDegraded`(warning, `infra/observability/prometheus/rules/api-alerts.yml`)가 울리고, `reused`는 깨우지 않는다.

## Directory responsibilities

- `application/`: `LegalService` controller-facing facade. Query에만 위임한다.
- `queries/`: 공개 열람 query(`legal-document.query.ts`), 마지막 성공 묶음 reader(`legal-published-version.reader.ts`), 개정 안내 대상·철회 확인(`legal-revision-notice.query.ts`), 처리방침 표의 행 확인(`privacy-policy-rows.reader.ts`와 그 query `privacy-policy-retention-rows.query.ts`).
- `domain/`: DB 행을 판 값으로 바꾸고 timeline·시행 중 판을 고르는 함수.
- `commands/`: signup legal acceptance 검증·저장 helper, 재동의 command, 개정 안내 command. 판 id가 stale이면 쓰기 전에 fail-closed 한다.
- `ports/`: 재동의를 마친 회원의 session 표시를 지우는 port(`reconsent-completion.port.ts`)와 그 registry만 내는 module. auth가 구현해 등록한다.
- `repositories/`: `LegalDocumentVersion` 읽기 owner. 공개 열람 조건(철회 제외, 공지 시작 지남)과 ordering을 고정한다.
- `presenters/`: public response allowlist projection. 고지 종류, digest, 형식 version, 게시 요청자·승인자, 철회·승인 시각을 외부에 노출하지 않는다.
- `observability/`: 읽기 출처 metric 정의.
- `config/`: 공개 열람 읽기 창 설정 slice(`legal.config.ts`·`legal.env.ts`).
- `errors/`: user-facing legal error contract.
- `contracts/`: API/query/presenter behavior regression spec.
- `test-support/`: unit spec이 함께 쓰는 게시 판 행 mock.

## Hard rules

- Public response에는 `publishedAt`, `withdrawnAt`, `noticeClass`, `contentDigest`, `contentSchemaVersion`, 게시 요청자·승인자 같은 내부 운영 필드를 포함하지 않는다.
- Legal document body는 raw HTML이 아니라 typed section JSON으로만 제공한다.
- 사용자 API는 판을 쓰지 않는다(`app_runtime`은 `LegalDocumentVersion` SELECT만). 판은 백오피스 가져오기·승인으로만 생긴다. 사용자 API가 legal table에 쓰는 것은 동의 기록과 개정 안내 기록(`LegalRevisionNotice` SELECT·INSERT, 고치거나 지우는 경로 없음)이다.
- Signup acceptance 저장은 auth signup transaction에서 원자적으로 처리한다. 공개 열람 API는 user acceptance evidence를 조회하거나 노출하지 않는다.
- 공개 문안(seed와 백오피스 가져오기 본문)에는 raw version id, 내부 상태명, plan/file path를 쓰지 않는다. 응답의 판 `id`는 가입·재동의 기록이 가리키는 값이라 두고, 공개 주소와 화면은 시행일 key를 쓴다.
- 재동의 화면과 로그인 때 안내는 이 module이 아니라 그 화면을 여는 Auth 축이 이 API로 만든다. 받기 전 서비스 이용 제한은 auth 접근 guard가 이 module의 판정 함수로 건다(AU-R156).

## Seed와 release handoff

- 개발·test DB의 판은 `apps/api/prisma/seed-data/reference/seed-legal-documents.js`가 판 seed 목록 순서로 upsert한다(재실행해도 같은 행). 저장하는 본문은 공유 가져오기 schema로 parse한 내용(기본값을 채움)이라 판 digest·첫 게시 가져오기 파일과 같다. production은 이 seed를 돌리지 않는다.
- legal 문안 data는 code가 아닌 JSON 파일이다(`apps/api/prisma/seed-data/reference/legal/`): 판 seed 목록 `version-seed-rows.json`(순서·고지 등급·재동의 필요·시행일·적용 끝, 본문 출처), 네 문서 배열에 없는 본문(`privacy-policy-historical-2026-06-22.json`), 처리방침·이용약관 첫 개정 초안(`privacy-policy-first-revision.draft.json`, `terms-of-service-first-revision.draft.json`), SES 발송 결과 알림과 Sentry 오류·성능 기록을 위탁·국외 이전에 더하고 수탁자마다 재수탁자 표와 이전 국가를, 로그인·인증·보안 기록과 약관 동의·안내 메일 발송 기록의 보유 기간과 탈퇴 처리를 적은 처리방침 둘째 개정 초안(`privacy-policy-second-revision.draft.json`, 중대 고지), 복구 이메일·이메일 찾기와 재가입 제한을 적은 셋째 개정 초안(`privacy-policy-third-revision.draft.json`, 중대 고지), 닉네임 검토 기록과 탈퇴한 계정 기록을 더 보관하는 이유를 적은 넷째 개정 초안(`privacy-policy-fourth-revision.draft.json`, 중대 고지), 다시 가입한 계정에 이을 기록과 탈퇴 이유 건수를 적은 다섯째 개정 초안(`privacy-policy-fifth-revision.draft.json`, 중대 고지), 서비스 이용 통계와 가입 경로 기록, 들어온 경로 쿠키를 적은 여섯째 개정 초안(`privacy-policy-sixth-revision.draft.json`, 중대 고지), 탈퇴할 때 직접 쓴 글(선택)을 적은 일곱째 개정 초안(`privacy-policy-seventh-revision.draft.json`, 중대 고지), 이용 제한의 단계와 정지된 회원의 이의 절차(제8조의2), 광고(제10조의2)를 더한 이용약관 둘째 개정 초안(`terms-of-service-second-revision.draft.json`, 중대 고지·재동의 필요). 본문 파일과 초안은 형식 version(`contentSchemaVersion`)을 적는다. seed module은 이 파일을 읽기만 하고, 본문 출처 `reference-row`는 같은 id의 네 문서 배열(`LEGAL_DOCUMENT_REFERENCE_ROWS`) 행이다.
- 처리방침은 이전 판 기록(2026-06-22~2026-11-19)과 시행 중 판(2026-11-20) 둘이고, 나머지 셋은 2026-06-22 첫 게시다.
- 첫 개정 초안 파일 둘은 백오피스 가져오기 형식(`legalDocumentDraftImportSchema`) 그대로이고 판 행이 아니다. 이용약관 초안은 시행 중 약관에서 제11조(약관 변경)만 `LB-R10`의 공지 기간·조항 대조표와 `LB-R11`의 불리한 변경 재동의 기준으로 바꾼다. 시행 중 판의 처리 위탁 표에 남은 '정해지면 안내' 행은 이 개정이 데이터베이스 운영·운영 관측 기록 보관·운영 관리 서버 운영·운영 접속 기록 보관을 AWS 행에 적고 지운다. 처리자가 바뀌면 다음 판으로 고친다.
- 법률·개인정보 전문가 검토 여부는 실제 사용자 공개 전에 GitHub issue로 정한다.
- Web에는 문안 사본이 없다. Web test·story·Playwright fixture는 이 seed 파일을 test 전용 경로(`apps/web/src/legal/test-support/`)로 읽고, `apps/web/src/legal/test-support/legal-seed-documents.test.ts`가 seed 시행 중 판·첫 개정 초안의 문의 주소·보유 표 문장을 지킨다. 그 test는 Web unit test target(`web:ci:test`)에서 돌고, 그 target의 inputs가 이 seed 파일을 담아(`nx.json`의 `webTestSeeds`) 이 seed 파일만 바뀐 변경에도 골라진다.

## Where to change

- HTTP route parsing/delegation: `legal.controller.ts`, `legal-consent.controller.ts`.
- Controller-facing facade: `application/legal.service.ts`.
- 공개 열람 query behavior: `queries/legal-document.query.ts`; 마지막 성공 묶음: `queries/legal-published-version.reader.ts`.
- 판 계산·대조·digest 입력: `packages/legal/util/`(`@repo/legal-util`). 공유 schema: `packages/legal/contract/`(`@repo/legal-contract`).
- `LegalDocumentVersion` 읽기 shape: `repositories/legal-document.repository.ts`.
- Public response allowlist: `presenters/legal-document.presenter.ts`.
- 재동의: `commands/legal-reconsent.command.ts`, 완료 port `ports/reconsent-completion.port.ts`, 대기 계산·gate 판정·시행 시각 `queries/legal-reconsent-pending.query.ts`.
- User-facing error contract: `errors/legal.errors.ts` and auth stale acceptance failure in `user/auth/errors/auth-failures.ts`.
- Legal document seed: 네 문서 배열 `apps/api/prisma/seed-data/reference/legal-document-seed-data.js`, 판 seed 목록·이전 판 본문·첫 개정 초안 JSON `apps/api/prisma/seed-data/reference/legal/`, 읽고 쓰는 code `seed-legal-documents.js`.
- Persistence schema/migration SQL과 grant: `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/`, `packages/database/prisma/role-grants/`.
- Signup acceptance transaction hook: `apps/api/src/user/account-lifecycle/registration/signup.command.ts`.

## Route matrix

- Public legal document API:
  - `GET /api/legal/documents/active-bundle`
  - `GET /api/legal/documents/:kind/active`
  - `GET /api/legal/documents/:kind/page`
  - `GET /api/legal/documents/:kind/versions/:versionKey/comparison`
  - `GET /api/legal/revision-notices`
- Protected reconsent API:
  - `GET /api/legal/consents/pending`
  - `POST /api/legal/consents`

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/operations/reference-data/legal-document-reference-data.spec.ts \
  test/operations/database/migration-legal-version-model.spec.ts \
  test/operations/database/role-grant-matrix.spec.ts \
  src/compliance/legal \
  src/user/account-lifecycle/registration/signup.command.spec.ts \
  test/architecture/security/auth-access-route-matrix.spec.ts \
  test/operations/database/migration-baseline.spec.ts
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts \
  test/integration/compliance/legal test/integration/platform/database-role-grants.integration.spec.ts
pnpm --filter "@repo/legal-*" test
pnpm api:typecheck
pnpm --dir apps/api exec eslint <changed legal files without apps/api prefix>
git diff --check
```
