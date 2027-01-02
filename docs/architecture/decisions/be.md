# BE 결정 기록

**상태**: owner-confirmed
**확인일**: 2027-01-02
**확인 근거**: [#773](https://github.com/woohyun365/dormduri/issues/773) 본문의 채택 판정과 계획 보강 댓글(application-architecture의 `be.arch.http-adapter`: adapter 채택, `qs` override, 성숙 기간 면제), [#958의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/958#issuecomment-7064557164)(domain-model-invariant의 `be.domain.owner-unit/backoffice`, authn-authz의 `be.auth.session-model/backoffice`, background-integration-performance의 `be.bg.job-runner/backoffice` 실행 위치, 2026-11-04·12·21), [#996의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/996#issuecomment-7155467337)(api-design-contract의 `be.api.compatibility/legal`, 2026-11-17), [#1000의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1000#issuecomment-7164201580)(domain-model-invariant의 `be.domain.owner-unit/backoffice`, 2026-11-25), [#1047](https://github.com/woohyun365/dormduri/issues/1047) 본문의 결정(application-architecture의 `be.arch.http-adapter`: 오류 응답 charset, 2026-11-29), [#1052의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1052#issuecomment-7258713237)(application-architecture의 `be.arch.http-adapter`: `qs` override 제거·재측정 안 함, 2026-11-30), [#1166의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1166#issuecomment-7473191766)(domain-model-invariant의 `be.domain.owner-unit/user-account`, 2026-12-06·07), [#1243의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1243#issuecomment-7702797699)(domain-model-invariant의 `be.domain.owner-unit/backoffice` 공유 domain data-access library, 2026-12-14), [#1345의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1345#issuecomment-7900660633)(transaction-concurrency-idempotency의 `be.txn.side-effect-delivery/notifications`, 2026-12-13·14), [#1375의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1375#issuecomment-7914859574)(domain-model-invariant의 `be.domain.owner-unit/user-account` context 층·판정 수단·접근 선언 자리와 `be.domain.owner-unit/backoffice` context 이름·층, 2026-12-16), [#1375의 백오피스 층 근거 댓글](https://github.com/woohyun365/dormduri/issues/1375#issuecomment-8110976279)(domain-model-invariant의 `be.domain.owner-unit/backoffice` 층 전체와 공용 판정 code, 2026-12-27), [#1375의 기준선 삭제 근거 댓글](https://github.com/woohyun365/dormduri/issues/1375#issuecomment-8114101565)(domain-model-invariant의 `be.domain.owner-unit/user-account` 기준선과 도구 삭제·남은 공개 entry, 2026-12-27), [#1643](https://github.com/woohyun365/dormduri/issues/1643) 본문의 할 일(`be.domain.one-judgment`, `be.arch.pure-policy`, `be.arch.backoffice-write`, `be.arch.patterns-not-used`, `be.bg.retry-and-time-limit`, 2026-12-31), [#1639의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1639#issuecomment-8254370941)(background-integration-performance의 `be.bg.product-metrics-closing`: 세는 회원과 기간의 뜻, 2026-12-31), [#204의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/204#issuecomment-8308884070)(application-architecture의 `be.arch.process-state/auth-short-lived`, 2026-12-06·2027-01-02)
**근거**: [API 모듈 경계](../../../apps/api/README.md#9-모듈-경계), [platform/http](../../../apps/api/src/platform/http/README.md), [백오피스 API](../../../apps/backoffice-api/README.md), [platform/observability](../../../apps/api/src/platform/observability/README.md), [Domain/SWE/Web/BE pack](../../development/agent-workflows/domain/swe-web/be.md)

`Domain/SWE/Web/BE` pack layer의 결정 기록입니다. 형식과 상태 어휘는 [Decision records](./README.md)입니다.

## domain-model-invariant

백오피스 API의 module 구성과 의존 방향은 [백오피스 API README](../../../apps/backoffice-api/README.md#2-모듈)가 소유합니다. 사용자 API의
context 구성과 import 경계는 [API README 모듈 경계](../../../apps/api/README.md#9-모듈-경계)가 소유합니다.

#### be.domain.owner-unit/backoffice

- 판정: Ask
- 상태: validated
- 고른 선택지: 업무 capability 단위. 백오피스는 사용자 앱과 따로 Next.js BFF(`apps/backoffice-web`)와 NestJS API(`apps/backoffice-api`)를
  두고 공유 DB package(`@repo/database`)와 계약 package(`@repo/shared/backoffice`)를 함께 쓴다. API 안의 owner는 사용자 API와 같은
  이름의 업무 context이고 의존은 한 방향 층이다(아래 → 위): `platform` ← `operator`(audit·admin-identity·access-control) ← `compliance`(legal·retention) ←
  `moderation` ← `user`(users) ← `engagement`(notices·support·faq) ← `safety`(sanctions·reports·appeals) ← `operations`(운영 요약·지표) ← `app`(조립).
  `operator`와 `operations`는 백오피스에만 있다. module 소속·공개 entry는 `context-manifest.json`과 graph test가, module 사이 의존 방향의 설명은
  [백오피스 API README](../../../apps/backoffice-api/README.md#2-모듈)가 소유한다. 판정 code는 두 API가 함께 쓴다(`packages/eslint-config/context-graph`). 사용자 API code는 import하지 않는다(ESLint
  `no-restricted-imports`). 두 API가 함께 쓰는 server code는 domain data-access library(`packages/<domain>/data-access`,
  `@repo/<domain>-data-access`. 이름·tag·의존 표와 검사는 infra 결정 `infra.arch.code-unit`)에 둔다. library 함수는 framework 없이
  `@repo/database`의 transaction client를 첫 인자로 받고, 여러 domain을 묶는 운영자 조치는 app command가 한 transaction에서 ① 백오피스
  감사 행 ② domain 함수(감사 사건 id를 actor로 받음) ③ 다른 domain writer 순서로 조립한다. 감사 기록이 실패하면 모두 rollback되고
  library는 백오피스 감사 code를 import하지 않는다. RRPD는 보존 library(`@repo/retention-data-access`)가 봉투·key 형식, 식별 HMAC,
  hold 걸기·풀기, 대상별 payload parser를 두고, 사용자 API는 공개키 봉인·HMAC·hold 걸기만, 백오피스 API는 봉투 열기와 열람 읽기·열람
  기록 쓰기를 맡는다([data-retention.md DR-R24](../../policies/data-retention.md))
- 근거: 관리자 계정·session·감사가 사용자 API image와 session 경계에서 떨어져 사용자 API process가 뚫려도 관리자 기록에 닿지 않는다.
  역할 부여 행은 초대 등록(bootstrap)과 승인 결과가 함께 바꾸므로 한 store(`access-control/roles`)가 소유해 identity와 access-control의
  순환을 끊었다. Module을 다시 나누는 비용은 크지만 DB·계약 package는 그대로 둔다. 운영자 조치가 사용자 domain table을 같은
  transaction에서 바꾸므로 domain 쓰기 규칙을 library 하나에 두어 두 app에 복제하지 않고, 사용자 table 권한은 백오피스 DB role의 호출부
  단위 grant가 지킨다
- 기각한 대안: 사용자 API에 admin module(user·admin code가 한 image와 session 경계를 나눔), 화면·진입점 단위 owner(같은 승인·감사 규칙이
  진입점마다 복제됨), 사용자 API code import로 재사용(두 app의 배포·권한 경계가 섞임), domain data-access library끼리 import(domain
  사이 결합·순환), 순수 규칙만 공유하고 쓰기는 app마다 둠(쓰기 규칙이 두 app에 복제됨), DB 명령 table이나 두 host 사이 내부 API(같은
  transaction으로 묶을 수 없고 새 인증 경로가 생김)
- 이전 선택: 2026-11-12 기능 module 다섯(`platform`부터 `access-control`까지). 바꾼 이유: 공개 법적 문서의 초안·승인이 같은 업무
  capability 단위의 `legal` module로 들어가 승인 요청 table과 역할·감사 module을 쓰고, 사용자 API의 공개 열람과는 DB의 판 table만
  함께 씀(재검토 조건 "백오피스 기능이 legal·RRPD 열람으로 늘 때"). 출처 #1000, Owner 확인 2026-11-25
- 이전 선택: 2026-11-25 두 API는 DB·계약 package만 함께 쓰고 공유 server code는 없음. 바꾼 이유: 문의 답변·신고 결정·제재 같은 운영자
  조치가 사용자 domain table에 감사와 같은 transaction으로 써야 해 재검토 조건 "두 API가 함께 쓸 server code가 생길 때"에 닿았다.
  출처 #1243, Owner 확인 2026-12-14
- 이전 선택: 2026-11-25 owner 목록을 module 이름(`platform`부터 `legal`까지)으로 적음. 바꾼 이유: 사용자 API가 업무 context 층으로 바뀌어 두
  API가 같은 context 이름을 쓰고, 운영자 기반(`operator`)을 업무 context 아래에 둔다. 출처 #1375, Owner 확인 2026-12-16
- 이전 선택: 2026-12-16 context 이름과 `operator`의 자리만 정하고 `moderation`·`operations`의 자리와 판정 code의 자리는 정하지 않음. 바꾼 이유: 폴더를
  실제로 옮기며 모든 module의 층이 필요했다. `moderation`은 사용자 API와 같은 자리에, `operations`는 문의 기한 계산을 읽어 `safety` 위에 둔다. 판정
  code는 두 벌이 되지 않게 공용 package로 옮겼다. 출처 #1375, Owner 확인 2026-12-27
- 재검토 조건: 같은 조립 순서가 세 app 넘게 반복될 때(feature library 후보), Prisma가 아닌 저장소가 생길 때. 앞 조건 "백오피스 기능이
  RRPD 열람으로 늘 때"는 2026-12-16 판정에서 고른 선택지를 그대로 두고 두 API가 함께 쓰는 RRPD code를 보존 library 하나에 두었다
- 출처: #958, #1000, #1243, #950(RRPD 공용 code 자리), #1375, Owner 확인 2026-11-04·2026-11-12·2026-11-25·2026-12-14·2026-12-16("같은 context 이름", "operator를 platform 바로 위")·2026-12-27("이 배치와 정책 data 5행 승인", "packages/eslint-config로 옮김")
- pack 결정: [be.domain.owner-unit](../../development/agent-workflows/domain/swe-web/be.md#bedomainowner-unit)

#### be.domain.owner-unit/user-account

- 판정: Escalate
- 상태: validated
- 고른 선택지: 업무 capability 단위. 사용자 API(`apps/api`)는 한 process 안에서 업무 context 일곱과 app으로 나누고 한 방향 층으로 둔다(아래 →
  위): `platform` ← `compliance`(legal·retention·privacy) ← `moderation` ← `user`(accounts·auth·profiles·account-lifecycle·members·
  identity) ← `engagement`(notifications·notices·support·member-feedback·product-metrics) ← `matching`(seasons·season-participants·roommate-search·matches·chat·
  dormitories·home·public-profiles·bookmarks) ← `safety`(blocks·reports·enforcements) ← `app`(조립). User 관련 기능은 user context 하나가 소유하고 다른 context는 공개
  entry로 읽는다. 위 context는 아래 context의 공개 entry만 import하고, 거꾸로 필요한 호출은 아래 context가 정의한 port를 위 context가
  구현해 등록한다. user 안 module은 `accounts` ← `auth`·`profiles` ← `members`이고 `account-lifecycle`(가입·탈퇴를 묶음)이 맨 위다. `members`는 다른
  context가 쓰는 회원 문맥 읽기 창구(쓰기 없음)다. module 소속·공개 entry·
  좁은 금지의 원본은 `apps/api/context-manifest.json`이고 unit test `test/architecture/contexts/context-graph.spec.ts`가 import graph로
  판정한다. 위반을 적어 두는 기준선은 없고 위반은 모두 실패다. 공개 프로필·프로필 상세 읽기는
  matching이 소유하고(`public-profiles`), 인증 접근 선언(decorator·접근 metadata·actor context type)은 platform이 소유하며
  (`platform/security/access`) guard와 session 판정은 user/auth에 둔다. 폴더 목표는 `src/{app, platform, <context>}`이고 진입 파일만 `src` 바로 아래에 둔다
- 근거: 한 process·image·Nx project라 경계가 배포를 나누지 않지만, 경계를 따라 나중에 떼어 낼 수 있어야 한다. 최상위 module 27개가 한 층에
  있어 업무 묶음과 인프라가 구별되지 않았다. ESLint 손 규칙은 계정 module(retention 포함)을 드나드는 import만 막아, 나머지 module 사이
  방향은 검사가 없었다. import graph를 읽는 판정은 폴더 깊이가 늘어도 규칙이 늘지 않고, 이동 때 manifest의 경로만 바뀐다. 금칙어 판정은 user(닉네임)와 matching(자기소개·요청 메모)이 함께
  쓰므로 user 아래 context다
- 기각한 대안: 업무별 따로 배포하는 서비스(서비스 간 통신·배포·분산 transaction 비용), accounts가 가입·탈퇴·회원 문맥까지 소유(accounts ↔
  auth 순환을 역전으로 풀어야 하고 accounts가 커짐), moderation을 safety 안에(닉네임 검사가 user → safety 위
  층 import가 됨), chat을 따로 communication으로(chat과 matches·season-participants의 순환이 context 사이로 나감), context 넷으로 크게
  (user와 matching이 한 context가 되어 User 경계가 흐려짐), context마다 Nx library를 지금(한 app의 feature code를 package로 옮기면 Nest module·
  test·build 설정이 context마다 늘어남), 상대 경로 깊이 정규식 lint(nested 깊이마다 규칙이 늘고 이동 때 import 문자열이 모두 바뀜), 새 lint
  plugin(새 dependency이고 Nx 규칙은 app 안 폴더를 보지 못함), legal을 user 위로(retention과 legal이 다른 층이 되고 auth의 legal 조회를
  뒤집어야 함)
- 이전 선택: 2026-12-07 retention은 보존 참여 port로만 열고 auth·accounts와 보존 archive 밖 기능은 retention을 import하지 않음. 바꾼 이유:
  보존 기간을 auth 정리 설정과 파기 작업이 한 원본에서 읽어야 하는데 auth가 retention을 import하지 못함(배포·CI 구조 점검 뒤 보존 목록
  contract를 모든 module에 엶). 출처 #1218, Owner 확인 2026-12-13
- 이전 선택: 2026-12-13 계정 영역만 module 순서를 두고 계정 module → 기능 module import는 ESLint 기준선 파일 목록으로 고정, 기능·공용 module
  사이 방향은 정하지 않음. "한 방향 층까지 이번에"는 기각했었다. 바꾼 이유: 재검토 조건 "계정 module → 기능 module 기준선 파일을 줄일 때
  (한 방향 층)"에 닿아 사용자 API 전체를 context 층으로 정하고 판정을 manifest와 import graph test로 옮겼다. 출처 #1375, Owner 확인
  2026-12-16
- 이전 선택: 2026-12-16 남은 위반을 줄기만 하는 기준선 파일에 적고 port 역전으로 없앰. 바꾼 이유: 남은 위반이 0이 됐고, 기준선을 읽는
  도구가 남으면 파일을 다시 만들어 새 위반을 통과시킬 수 있다. 파일과 도구를 함께 지웠다. 출처 #1375, Owner 확인 2026-12-27
- 재검토 조건: context 하나를 따로 배포할 필요가 생길 때
- 출처: #1166, Owner 확인 2026-12-06·2026-12-07, #1218, Owner 확인 2026-12-13, #1375, Owner 확인 2026-12-16("7 context 층",
  "계정 프로필/시즌 프로필 분리", "manifest + #context import", "access를 platform으로", "guard는 user/auth에 둠", "src/{app, platform, <context>}",
  "src root에 남김", "src/app에 더함")·2026-12-27("도구까지 지우기")
- pack 결정: [be.domain.owner-unit](../../development/agent-workflows/domain/swe-web/be.md#bedomainowner-unit)

#### be.domain.one-judgment

- 판정: Ask
- 상태: validated
- 고른 선택지: 업무 판정 하나는 순수 함수 하나가 한다. 화면에 보일 "할 수 있음"과 실행이 같은 함수를 쓴다. 동시에 온 요청은 지금처럼 DB의
  조건부 갱신이 막는다(`be.domain.state-enforcement`). 새로 만들거나 고치는 기능부터 따르고, 있는 code는 그 기능을 다시 만들 때 맞춘다
- 근거: 같은 규칙을 화면용 읽기와 실행에 따로 적으면 한쪽만 고쳤을 때 할 수 있다고 보인 일이 거절된다. 값만 받는 함수라 DB 없이 경우를 모두
  test할 수 있다. 비가역이 아니고 함수를 다시 나누면 되돌아간다
- 기각한 대안: 화면용 판정을 따로 둠(규칙이 두 벌이 됨), 되풀이된 규칙을 지금 한꺼번에 합침(곧 다시 만들 기능을 두 번 고침), 객체가 상태와 규칙을
  함께 가지는 Domain Model(`be.arch.patterns-not-used`)
- 재검토 조건: 한 판정이 DB를 읽어야만 끝나서 값을 미리 모아 넘길 수 없을 때
- 출처: #1643, Owner 확인 2026-12-31
- pack 결정: 없음

## api-design-contract

공개 법적 문서 endpoint와 응답 계약은 [legal README](../../../apps/api/src/compliance/legal/README.md)와 Legal contract library
`@repo/legal-contract`(`packages/legal/contract`)가 소유합니다. 화면에 보일 응답은 code와 값만 싣고 문장은 화면이 만듭니다. 규칙은
[`fe.ds.copy-authority`](./fe.md#fedscopy-authority)에 있습니다.

#### be.api.compatibility/legal

- 판정: Ask
- 상태: validated
- 고른 선택지: 추가만 하고 제거는 예고 뒤. 공개 법적 문서의 옛 두 endpoint(`documents/:kind/active`, `documents/active-bundle`)는
  응답 schema·오류·날짜 표기(`effectiveAt`·`lastModifiedAt`은 그 한국 시간 날짜의 `T00:00:00.000Z`)를 그대로 두고 시행 중 판을
  낸다. 판 열람(`documents/:kind/page`), 조항 대조표(`documents/:kind/versions/:versionKey/comparison`), 개정 예고
  (`revision-notices`)는 새 endpoint로 더하고 공유 계약에는 schema를 더하기만 한다. 판 주소는 시행일(`YYYY-MM-DD`)이다. 옛
  endpoint 삭제는 사용처(가입 묶음, 옛 Web)가 0인 것을 확인한 뒤 별도 변경이다
- 근거: 사용자 API와 Web은 따로 배포되고 한쪽만 되돌릴 수 있어, 같은 승격에서 옛 endpoint를 지우면 배포 사이와 rollback 때
  화면이 깨진다. 지금 Web은 날짜 문자열의 앞 10자를 날짜로 읽으므로 00:00 한국 시간 시각을 ISO로 내면 전날로 보인다
- 기각한 대안: 같은 승격에서 바꾸고 옛 endpoint 삭제(api-cd와 web-cd 사이나 한쪽만 rollback한 동안 문서 화면이 깨짐), 판 번호
  주소(`/privacy/versions/3`처럼 사람이 읽기 어렵고, 시행 전 철회한 판이 있으면 번호가 빔)
- 재검토 조건: 옛 endpoint 사용처가 0이 될 때, 판 수·문서 크기가 커져 판 열람 응답이 무거울 때
- 출처: #996, Owner 확인 2026-11-17
- pack 결정: [be.api.compatibility](../../development/agent-workflows/domain/swe-web/be.md#beapicompatibility)

## authn-authz

값과 규칙은 [운영자 접근 정책](../../policies/operator-access.md) `OA-R2`~`OA-R5`가, 구현 위치는
[백오피스 API README](../../../apps/backoffice-api/README.md#3-인증과-session)가 소유합니다.

#### be.auth.session-model/backoffice

- 판정: Ask
- 상태: validated
- 고른 선택지: server 저장 session. 로그인하면 32 byte 불투명 token을 한 번 주고 DB(`AdminSession`)에는 SHA-256 hash만 둔다. 요청마다
  hash로 session을 읽어 idle 15분·absolute 8시간·회수를 확인하고, 로그아웃·잠금·비활성화·역할 회수는 그 행을 바로 끝낸다. BFF는 token을
  `dormduri_bo_session` cookie에 두고 `Authorization: Bearer`로 넘긴다
- 근거: 운영자 계정의 강제 종료가 다음 요청에 바로 반영되고(`OA-R3`), token이 새어도 DB에는 hash만 있다. 운영자가 몇 명이라 요청마다
  session 행을 읽는 비용이 작다. 바꾸면 모든 운영자가 다시 로그인하고 인증 경로를 다시 쓴다
- 기각한 대안: 서명된 token(만료 전 강제 종료가 어렵다), 사용자 API session 공유(관리자와 사용자 session 경계가 섞인다), 외부 IdP
  session(처리위탁 고지가 늘고 운영자 한 명 규모에 무겁다)
- 재검토 조건: 백오피스가 여러 독립 서비스로 나뉘어 같은 인증을 검증해야 할 때
- 출처: #958, Owner 확인 2026-11-12
- pack 결정: [be.auth.session-model](../../development/agent-workflows/domain/swe-web/be.md#beauthsession-model)

## application-architecture

이 절의 adapter option과 바뀐 응답 동작은 [platform/http README](../../../apps/api/src/platform/http/README.md#http-adapter)가,
route template은 [platform/observability README](../../../apps/api/src/platform/observability/README.md#route-template)가 소유합니다.
측정은 [HTTP adapter evidence](../../evidence/backend/http-adapter-evidence.md)입니다.

#### be.arch.http-adapter

- 판정: Ask
- 상태: validated
- 고른 선택지: API의 Nest HTTP adapter를 `@nestjs/platform-node`의 NodeAdapter로 둔다. Adapter는 `apps/api/src/platform/http/http-adapter.ts`
  하나가 만들고 다른 production 파일은 adapter·Express를 import하지 않는다. Trust proxy env 계약은 그대로 두고 hop 수는 per-hop
  함수로 바꿔 넘긴다. `maxParamLength`는 Node 기본 `maxHeaderSize`(16384)다. Route template은 Nest path metadata로 만들고, interceptor
  전에 끝나는 요청은 전역 guard가 기록한다. Helmet은 adapter security hook으로 걸어 router가 middleware 전에 거절하는 요청에도
  보안 header를 둔다. `qs`는 `@nestjs/platform-node`가 고정한 판(원본은 lockfile)을 workspace override 없이 쓰고, 보안 하한
  6.16.1은 dependency alert inventory test의 lockfile 해석 하한이 지킨다
- 근거: 같은 harness에서 처리량 중앙값 +35.7 %, 요청당 CPU -27.7 %였고(판정 기준 +10 % 또는 -10 %) `express` 계열 package가
  lockfile에서 빠졌다. Unit·integration·e2e와 trust proxy 네 조합, 보안 header·CORS와 응답 동작 test가 NodeAdapter에서 green이다.
  바뀐 응답 동작(path 대소문자 구분, 오류 응답 charset, prototype key body 거절, `ETag`·304 없음, 잘못된 percent-encoding path
  400의 CORS header 없음, static route 우선 match)은 구현자가 Web BFF 호출 경로로 client 영향을 확인하고 받아들였다. 그 가운데
  오류 응답 charset 차이는 `@nestjs/platform-node` 12.6의 `setHeader`가 Express처럼 charset을 붙이면서 없어졌고, 오류 envelope도
  성공 JSON 응답과 같은 `application/json; charset=utf-8`인 것을 Owner가 받아들였다. 2026-10-31 Owner 확인 범위는 adapter
  채택, `qs` override, 성숙 기간 면제다. 첫 정식 release가 2026-10-27이라 regression 보고가 적을 수 있다. 비가역이
  아니고 PR revert로 되돌린다. Env 계약과 배포 설정은 바뀌지 않는다. `@nestjs/platform-node` 12.6 갱신과 `qs` override 제거는
  HTTP adapter evidence의 재측정 조건에 닿았지만 다시 재지 않았다. Override 제거는 설치된 `qs`가 같은 판이고, 처리량·CPU는
  API 첫 배포 뒤 metrics로 본다
- 기각한 대안: Express 유지(측정 이득을 버린다), Fastify adapter([#468](https://github.com/woohyun365/dormduri/issues/468), NestJS
  공식 권장이 NodeAdapter로 옮겨 갔다), API를 처음 배포하는 단계에서 전환(첫 배포 image가 정해진 adapter로 build되게 그 전에
  바꾼다), `qs` 6.16.1 이상에 기대는 NestJS release를 기다림(2026-10-31 선택 때, Owner가 범위 override로 진행하기로
  했다), `maxParamLength` 기본값 100(긴 parameter가 공통 envelope 대신 414가 된다), Helmet을 Nest `app.useSecurityHeaders()`로
  교체(같은 hook을 쓰지만 header 생성 주체와 dependency를 바꾸는 별도 변경이라 header 값 동등성을 따로 확인해야 한다)
- 이전 선택: 2026-10-31 `@nestjs/platform-node` 12.3.2가 고정한 `qs` 6.16.0을 범위 override `'@nestjs/platform-node>qs': 6.16.1`로
  올림. 바꾼 이유: `@nestjs/platform-node` 12.6.3이 `qs` 6.17.1에 기대어 override 제거 조건(재검토 조건 "`qs` 6.16.1 이상에
  기댈 때")에 닿음. 출처 #1052, Owner 확인 2026-11-30
- 재검토 조건: NestJS가 NodeAdapter나 Express adapter의 지원 상태를 바꿀 때(v13 기본 adapter 변경 포함), `@nestjs/platform-node`가
  고정한 `qs`가 보안 하한 6.16.1 아래로 갈 때(lockfile 해석 하한 test가 실패한다), trust proxy·body parser·Socket.IO·exception
  filter에 걸린 NodeAdapter regression이 보고될 때, API 배포 뒤 metrics로 본 처리량·CPU가 evidence와 크게 다를 때
- 출처: #773, Owner 확인 2026-10-31(adapter 채택·`qs` override·성숙 기간 면제), #1047, Owner 확인 2026-11-29(오류 응답 charset),
  #1052, Owner 확인 2026-11-30(`qs` override 제거, 재측정 안 함)
- pack 결정: 없음

#### be.arch.pure-policy

- 판정: Ask
- 상태: validated
- 고른 선택지: policy 파일(`policies/` 폴더의 파일과 이름이 `policy.ts`로 끝나는 파일)은 받은 값으로만 판정한다. DB와 Nest를 import하지 않고, DB를
  읽거나 Nest provider인 파일의 함수도 부르지 않는다. 두 API의 `src/` 전체에서 `test/architecture/contexts/policy-purity.spec.ts`가 이것을 검사한다.
  검사가 막는 것은 둘이다. 하나는 policy 파일이 Nest, `platform/database`, `@repo/database/sql`, data-access library를 import하거나,
  `@repo/database/client`에서 `Prisma` type 말고 다른 것을 받거나, `Prisma.TransactionClient`를 쓰는 것이다. 다른 하나는 DB를 그렇게 쓰거나 Nest
  provider를 선언한 앱 파일에서 값을 import하는 것이다. 파일 이름이 아니라 내용으로 판정하고, 그 파일이 값을 import하는 앱 파일까지 따라간다.
  문자열, 숫자, `true`, `false`, `null`만으로 적은 상수를 그 상수가 있는 파일에서 바로 가져오는 것은 허용한다. 앱 파일에서 받은 type은 보지
  않으므로, 다른 파일을 거쳐 DB client의 type을 받는 것은 리뷰가 본다. 판정 code는 `packages/eslint-config/context-graph/policy-purity.ts` 하나다. DB를 읽어 판정하는 code는 query·repository·evaluator·service로 이름 짓는다(이름은
  검사하지 않는다)
- 근거: 이름만 보고 "DB 없이 test할 수 있는 규칙"인지 알 수 있어야 `be.domain.one-judgment`를 지킬 자리가 분명하다. 글로만 적은 규칙은 새 파일이
  늘면서 어긋나므로 검사가 지킨다. 비가역이 아니고 파일을 옮기거나 검사를 빼면 되돌아간다
- 기각한 대안: 글로만 적음(어긋나도 드러나지 않음), context마다 따로 검사(새 context가 빠짐), 예외 목록을 두고 옛 파일을 남김(다섯 파일뿐이라
  지금 나누는 편이 쌈)
- 재검토 조건: 판정에 framework 기능이 꼭 필요한 경우가 생길 때
- 출처: #1643, Owner 확인 2026-12-31
- pack 결정: 없음

#### be.arch.backoffice-write

- 판정: Ask
- 상태: validated
- 고른 선택지: 백오피스 service의 쓰기는 transaction 열기, 기준 시각 읽기, 감사 기록을 그 service의 private 함수 하나에 두고, 조치마다 다른 쓰기만
  넘긴다. 본보기는 공지의 `change`(`engagement/notices/notices.service.ts`)와 제재의 `run`(`safety/sanctions/sanctions.service.ts`)이다. 다른
  운영자의 승인이 필요한 쓰기는 `operator/access-control/approval`의 승인 흐름을 쓴다. 새로 만들거나 고치는 쓰기부터 따르고 있는 code는 옮기지 않는다
- 근거: 감사 기록이 업무 변경과 한 transaction이어야 하고(`be.domain.owner-unit/backoffice`) 시각은 DB 시계 하나여야 한다. 조치마다 이 순서를
  다시 적으면 하나를 빠뜨리기 쉽다. 비가역이 아니고 service 안의 함수라 하나씩 되돌릴 수 있다
- 기각한 대안: 모든 service가 쓰는 공용 쓰기 class(격리 수준, 감사 기록의 자리, 오류 응답이 service마다 달라 option이 늘어남), 있는 쓰기를 한꺼번에
  옮김(동작은 같은데 권한과 감사 code를 넓게 다시 확인해야 함)
- 재검토 조건: 같은 private 함수가 여러 service에 같은 모양으로 되풀이될 때, 승인이 필요한 쓰기의 종류가 늘 때
- 출처: #1643, Owner 확인 2026-12-31
- pack 결정: 없음

#### be.arch.process-state/auth-short-lived

- 판정: Ask
- 상태: validated
- 고른 선택지: Redis는 들이지 않는다([인증 정책](../../policies/authentication.md) `AU-R129`). 로그인 실패 횟수와 잠금, code 요청 빈도, code와
  증명, session은 DB(unique·조건부 갱신)에 둔다([인증 정책](../../policies/authentication.md) `AU-R128`). 로그인의 주소 단위 제한, 회원마다의 요청
  제한, 실시간 ticket과 연결 제한은 API process 메모리에 둔다
- 제한의 경계: 화면을 그리는 경로의 주소 단위 제한은 ingress가, 인증과 실시간의 제한은 API가 맡는다. ingress는 누가 로그인했는지와 시도가 실패했는지를
  모르므로 인증 제한을 ingress로 옮기지 않는다
- 근거: 부하 시험의 237명에서 인증 응답의 p95가 시험 기준(hash를 뺀 값 0.3초, code 요청은 0.42초)을 넘어 `AU-R129`의 셋째
  조건으로 검토했다. 먼저 막힌 곳이 회원 host의 CPU라 저장소를 바꿔도 그 병목은 남는다. DB CPU·연결·충돌은 기준을 넘지 않았다. 인증 쓰기 지연의 DB 몫과 instance를 늘려야 하는지는 확인하지 못했다
  ([부하 evidence](../../evidence/infra/load-test-redis-evidence.md)). 옮기는 비용은 상태 저장 위치와 정확성 test를 다시 쓰는 것이다
- 기각한 대안: 지금 Redis 도입(필요하다는 값이 없는데 새 dependency·비용·장애 때의 동작이 생긴다), process 메모리의 제한을 지금 DB로 옮김(요청마다 DB
  쓰기가 는다. 옮기지 않는 대신 API를 다시 띄우거나 배포할 때 횟수를 처음부터 다시 세는 것을 받아들인다), 확인하지 못한 기준을 걸리지 않은 것으로 읽음
- 재검토 조건: `AU-R129`의 조건이 운영에서 보이거나 아래 때가 오면 다시 연다. 부하 시험의 기준과 재는 방법은
  [참조 환경 부하 단계](../../../apps/api/test/stress/reference/README.md)가 소유하고, 여기에는 운영에서 볼 metric만 적는다
  - instance: 사용자 API를 늘 둘 이상 두기 전에 부하 시험을 다시 하고, process 메모리의 제한을 공유 저장소(DB나 Redis)로 옮긴다
  - DB 병목: RDS `CPUUtilization` 평균 70% 이상이 5분 넘게 이어질 때, `CPUCreditBalance`가 하루 안에 바닥날 속도로 줄 때, `DatabaseConnections`가
    DB 연결 한도의 80% 이상이나 쓰는 중인 pool 연결(`api_prisma_pool_connections`의 `total`에서 `idle`을 뺀 값)이 요청용 pool 한도의 80% 이상에 5분 넘게
    머물 때. `total`은 한가한 때에도 한도에 머물러 보지 않는다. 이 값에는 보존 작업의 pool도 들어 있다. 회원 host의 CPU가
    꽉 차도 쓰는 중인 연결이 늘 수 있어 host CPU를 먼저 본다. `WriteIOPS`는 문턱을 정하지 않았고 이번 시험에서 판정하지 않았다
  - 인증 응답: `api_http_request_duration_seconds`의 로그인·재설정·session 갱신 p95가 계속 높을 때. 작업마다의 운영 문턱은 정하지 않았다.
    모든 경로를 합친 p95가 5분 넘게 1초를 넘으면 경보(`ApiP95LatencyHigh`)가 울리니 그때 이 경로들을 본다. 먼저 회원 host의 CPU와 hash 시간
    (`api_auth_login_password_verify_duration_seconds`)을 본다. 둘로 설명되지 않으면 DB 몫을 본다. `api_prisma_pool_connections{state="waiting"}`만으로는
    DB 탓과 CPU 탓을 가르지 못한다. DB에서 실행 중인 session 수(RDS `DBLoad`)를 함께 보되 이것으로도 확정하지 않는다. 이번 시험의 1분 최댓값은 DB가 멈춘
    단계와 회원 host의 CPU가 꽉 찬 단계에서 겹쳤다. 가르는 일은 부하 시험이 맡는다
  - 상태 충돌: `api_prisma_transaction_retries_total`과 `api_auth_session_renewals_total`의 `stale`·`reused`를 더한 수가 인증 쓰기 요청
    (`api_http_requests_total`)의 0.1% 이상일 때
  - 부하 시험을 다시 할 때: 회원 host의 CPU를 줄인 뒤(#1705), 매칭이나 채팅을 열기 전, 사용자 API를 늘 둘 이상 두기 전, 실시간 연결
    (`api_realtime_connected_sockets`)이 237개를 넘을 때. 확인하지 못한 두 기준을 이때 잰다
- 출처: #204, #205, #250, #255, Owner 확인 2026-12-06(DB에 두고 부하 값으로 정함)·2027-01-02(들이지 않고 확인하지 못한 기준은 나중에 잼). 문턱 값,
  재는 방법, process 메모리의 제한을 그대로 두는 것, 제한의 경계는 Owner 결정이 아니다
- pack 결정: [be.arch.process-state](../../development/agent-workflows/domain/swe-web/be.md#bearchprocess-state)

#### be.arch.patterns-not-used

- 판정: Ask
- 상태: validated
- 고른 선택지: 아래 pattern은 두지 않는다. 다시 볼 조건에 닿으면 그때 정한다
  - Circuit Breaker: 회원 요청을 처리하는 동안 외부 서비스를 부르지 않는다. 메일은 발송 작업이 보내고, 실패는 재시도 간격이 늦춘다
  - Saga: 업무 자료가 DB 하나에 있어 여러 단계를 transaction 하나로 묶는다
  - 읽기 전용 DB: 읽기가 병목이라는 측정이 없고, 두면 방금 쓴 값이 늦게 보이는 경우를 다뤄야 한다
  - 모든 곳의 Repository와 객체형 Domain Model: Prisma client가 이미 저장소 접근을 맡는다. Repository는 조건부 갱신이나 잠금처럼 이름 붙일 쿼리가
    있는 곳에만 두고, 규칙은 값만 받는 함수로 둔다(`be.domain.one-judgment`)
- 근거: 지금 풀 문제가 없는 pattern은 층과 상태만 늘린다. 모두 나중에 더할 수 있어 미리 두지 않아도 비용이 늘지 않는다
- 기각한 대안: 앞으로 필요할 수 있어 미리 둠(쓰지 않는 추상과 test를 계속 돌봐야 함)
- 재검토 조건: Circuit Breaker는 요청을 처리하는 동안 외부 서비스를 부르게 될 때, Saga는 업무 자료의 DB가 둘 이상으로 나뉠 때, 읽기 전용 DB는 읽기가
  병목으로 측정될 때, Repository는 Prisma가 아닌 저장소가 생길 때
- 출처: #1643, Owner 확인 2026-12-31
- pack 결정: 없음

## transaction-concurrency-idempotency

규칙은 [notification-inbox.md](../../policies/notification-inbox.md) `NI-R1`~`NI-R6`이, process 구성과 스위치는
[Runtime composition](../backend/runtime-composition-and-process-state.md)이 소유합니다.

#### be.txn.side-effect-delivery/notifications

- 판정: Ask
- 상태: validated
- 고른 선택지: outbox table + 발송 작업. 알림 writer가 업무 변경과 같은 transaction에 알림 행과 발행 대기열 행을 쓰고 `pg_notify`로
  신호만 보낸다. PostgreSQL은 commit된 transaction의 신호만 전한다. 사용자 API process 안의 알림 dispatcher는 그 신호, LISTEN 연결이
  다시 붙은 때, 20초 안전망 timer에서 대기열을 읽어 받는 회원의 실시간 room으로 발행한다. LISTEN 연결은 실시간 platform이 instance마다
  하나 소유하고 instance 사이 전달과 함께 쓴다
- 근거: 놓치면 안 되는 알림이라 commit과 발행 사이에 process가 멈춰도 대기열 행이 남아야 한다. 신호로 깨면 commit 직후 발행하면서
  상시 조회가 없어진다(1초 주기는 빈 대기열에서도 1분에 조회 약 120회). NOTIFY 신호는 LISTEN이 끊긴 동안 사라지므로 안전망과 다시 붙은
  뒤 읽기가 놓친 신호를 메운다. 20초는 정체 경보 기준(주기의 3배, 60초)을 그대로 두는 값이다. 되돌리는 비용은 발송 경로와 실패 처리를
  다시 쓰는 것이다
- 기각한 대안: 1초 polling 유지(상시 조회), commit 뒤 같은 process 안에서 바로 호출(다른 process가 쓴 알림을 깨우지 못하고 멈추면
  놓친다), 알림 전용 LISTEN 연결(instance마다 DB 연결이 하나 더 들어 연결 예산을 넘는다), NOTIFY payload에 알림 내용을 실음(8000 bytes
  한도, LISTEN에는 권한 검사가 없어 같은 database에 login하는 모든 role이 읽을 수 있다)
- 재검토 조건: NOTIFY 대기열이 차기 시작할 때(운영 metric이 없어 DB에서 `pg_notification_queue_usage()`로 읽는다. 0보다 큰 채 이어지면 차기
  시작한 것이다), 신호 유실이나 지연이 안전망 주기 안에서 받아들일 수 없게 될 때, Redis 같은 message 경로를 들일 때. 앞 조건 "DB NOTIFY 부하가 측정될 때"는 2027-01-02 부하 시험에서 쟀다. 연결 237개에서 대기열은 차지 않았지만 알림 일부가 15초
  넘게 늦었고 가장 늦은 것은 안전망 주기를 넘었다. 놓친 신호인지 회원 host의 CPU가 꽉 찬 탓인지 가르지 못했다. 고른 선택지는 그대로 두고 host CPU를 줄인
  뒤(#1705) 다시 잰다. 이 판단은 Owner 결정이 아니다([부하 evidence](../../evidence/infra/load-test-redis-evidence.md#4-실시간-연결과-알림))
- 출처: #1345, #1180, Owner 확인 2026-12-13(outbox와 NOTIFY)·2026-12-14(알림 소유, LISTEN 연결 공유). 20초 주기는 Owner 결정이 아니다
- pack 결정: [be.txn.side-effect-delivery](../../development/agent-workflows/domain/swe-web/be.md#betxnside-effect-delivery)

## background-integration-performance

정리 단계·순서·batch와 metric은 [백오피스 API README](../../../apps/backoffice-api/README.md#5-관리자-기록-정리-작업)가, 보존 기간은
[data-retention.md](../../policies/data-retention.md) `DR-R5`·`DR-R6`가 소유합니다.

#### be.bg.job-runner/backoffice

- 판정: Ask
- 상태: provisional
- 고른 선택지: process 안 timer. 관리자 기록 정리 작업은 백오피스 API process 안의 timer(1시간, 첫 실행은 기동 30초 뒤)가
  `dormduri_backoffice_retention`으로 돌린다. 백오피스 API instance는 하나이고, batch마다 대상 선택과 삭제·익명화가 한 문장이며 고르는
  상태(기준 시각 전·끝남·닫힘·회수됨·감사 행 없는 비활성)는 되돌아가지 않아 rollout 때 옛·새 container가 겹쳐 돌아도 같은 행이 두 번
  바뀌지 않는다(익명화 UPDATE는 조건을 다시 건다)
- 근거: 실행 위치(백오피스 API가 소유·실행)는 Owner가 정했다. 실행 방식은 instance 하나에서 새 table·dependency 없이 가장 단순하고,
  pack이 결함으로 보는 "instance마다 같은 작업이 돈다"는 조건부 문장으로 결과가 같아(재실행·동시 실행 integration test) 중복 실행이
  결함이 되지 않는다. 기준 시각은 DB 시계라 container 시계와 무관하다
- 기각한 대안: DB 작업 table·lease(작업 하나·instance 하나에 table과 lease 관리가 더 든다), 별도 queue 서비스(새 dependency와 운영 대상),
  사용자 API worker가 실행(사용자 API process 침해 때 관리자 기록에 닿는다)
- 재검토 조건: 백오피스 API instance가 둘 이상으로 늘 때, 정리할 행이 batch 한도(단계당 500행 × 200회)를 넘을 때, 작업 종류가 늘 때
- 출처: #958, Owner 확인 2026-11-21(실행 위치)
- pack 결정: [be.bg.job-runner](../../development/agent-workflows/domain/swe-web/be.md#bebgjob-runner)

#### be.bg.product-metrics-closing

- 판정: Infer
- 상태: provisional
- 고른 선택지: 끝난 기간을 한 번 세어 굳힌다. 방문·가입 화면 열기·학교 이메일 인증은 신호를 받을 때 그날 합계에 더하고, 나머지는 하루나 한 주가 끝나고
  1시간 뒤 사용자 API의 예약 작업(`productMetricPeriods`)이 제품 DB의 기록에서 센다. 기간 행과 합계를 transaction 하나에 쓰고, 기간 행이 이미 있으면
  아무것도 쓰지 않는다. 빠진 기간은 최근 12주 안에서만 채운다. 위 context의 기록은 그 context가 원천 port를 구현해 수나 회원 id로 넘긴다
- 근거: 탈퇴가 회원의 캠퍼스와 가입 경로를 지우고 접속 기록은 90일 뒤 지우므로, 볼 때마다 다시 세면 지난 주의 수가 줄어든다. 한 주에 한 번이라 회원
  수천 명의 id를 메모리에서 견주어도 요청 처리에 영향이 작다. 기간 행이 '0'과 '세지 않음'을 가른다. 세는 방식을 바꾸는 비용은 새 지표 이름 하나다
- 기각한 대안: 화면을 열 때마다 원천 table을 집계(지난 수가 바뀌고 백오피스 role에 회원 table 읽기가 늘어남), 일이 생길 때마다 그 transaction에서 더하기
  (가입·신고·차단의 쓰기가 합계 행에서 서로 기다림), Prometheus counter(15일 보존이고 재시작 때 끊김), 외부 분석 도구(회원 행동이 밖으로 나감)
- 재검토 조건: 한 주를 세는 시간이 예약 작업의 간격에 가까워질 때, 하루보다 짧은 기간을 봐야 할 때
- 출처: #1639
- pack 결정: 없음

#### be.bg.retry-and-time-limit

- 판정: Ask
- 상태: validated
- 고른 선택지: 사용자 API의 발송 작업은 재시도 간격과 시간 한도를 공용 함수로 정한다. 간격은 `retryDelayMs`, 한도는 `runWithTimeLimit`이고 둘 다
  `apps/api/src/platform/background-jobs/`에 있다. 값은 부르는 owner가 정한다. 한도가 지나면 기다림만 끝내지 않고 신호로 실제 호출도 끊는다.
  새로 더하는 외부 호출도 같다. 예외로 다시 보낼 길이 없는 메일(비밀번호 변경 알림, 법적 문서 개정 안내)은 끊지 않고 기다림만 끝낸다
- 근거: 한도가 지난 호출을 두면 뒤에서 계속 돌며 연결을 쥐고, SDK가 스스로 하는 재시도까지 이어져 이미 실패로 적은 메일이 늦게 갈 수 있다. AWS SDK는
  첫 시도를 포함해 세 번까지 시도하고, 끊긴 요청은 다시 시도하지 않는다. 앞은 SDK 문서로, 뒤는 문서에 없어 실제 SDK client를 쓰는
  `ses-mail-transport.spec.ts`가 지킨다. 코드 메일은 회원이 새로 요청하고 알림 메일은 대기열이 다시 보내므로 끊어도 된다. 예외인 두 메일은 끊으면 갈
  수 있던 메일이 아예 가지 않는다. 비가역이 아니고 신호를 넘기지 않으면 되돌아간다
- 기각한 대안: 기다림만 끝냄(호출이 뒤에서 이어짐), 모든 메일을 끊음(다시 보낼 길이 없는 메일을 잃음), SDK의 재시도를 끔(잠깐의 실패를 넘기지 못하고
  발송 작업의 재시도만 늘어남)
- 재검토 조건: 메일 provider나 SDK의 재시도 동작이 바뀔 때, 예외인 두 메일에 다시 보내는 길이 생길 때
- 출처: #1643, Owner 확인 2026-12-31
- pack 결정: 없음
