# apps/backoffice-web

운영자가 SSM 포트 포워딩의 `http://localhost:4300`으로 여는 백오피스 화면과 BFF다. 로그인·초대 등록·복구 로그인·비밀번호 재설정, 운영자 계정·초대,
권한 요청·승인, 법적 문서의 초안·게시·철회(§8), 공지 작성·게시(§9), 회원 문의의 답변·해결·닫기(§10), FAQ 편집·게시(§12), 회원 찾기·상세·접속 끝내기·정보 변경 기회 열기와
인증 사건(§13), 금칙어 사전과 닉네임 검토(§14), 신고 검토와 결정(§15), 회원별 제재 이력과 조치(§16), 이의의 최종 결정(§17), 회원 의견의 건수와 글(§18), 제품 분석과 홍보 링크(§19), 보존 정보의 대상 찾기·열람 요청·열기와 보존 목록(§11), 감사 목록과 월 점검 기록, 내 보안 설정을 보인다. 운영자 접근 규칙의 원본은
[운영자 접근 정책](../../docs/policies/operator-access.md)(`OA-R*`)이고, 업무 판정은 [백오피스 API](../backoffice-api/README.md)가 한다.
이 문서는 화면과 BFF가 그 규칙을 어디서 지키는지와 실행·test 방법을 설명한다.

## 1. 경계

- browser는 이 앱의 BFF(`src/app/api/**`)만 부른다. 백오피스 API는 BFF와 server component만 부르고(`src/bff/upstream.ts`), 그
  주소(`BACKOFFICE_API_URL`)는 browser에 나가지 않는다.
- 다른 앱(`apps/web`·`apps/api`·`apps/backoffice-api`) code를 import하지 않는다(ESLint `no-restricted-imports`). 계약은
  `@repo/shared/backoffice`의 요청·응답 schema다. BFF는 upstream 응답을 응답 schema로 parse하고, 맞지 않으면 고정 오류
  `upstream_invalid`(502)로 답한다.
- 화면은 server component가 요청마다 API를 `no-store`로 읽어 그리고 client cache library를 두지 않는다. 상태 변경은 BFF route
  handler만 받고 server action(`'use server'`)은 쓰지 않는다(ESLint가 막는다). 변경 뒤에는 `router.refresh()`로 server에서 다시
  그린다. 예외는 둘이고, 다시 읽지 않고 응답의 값으로 고친다: 읽을 때마다 열람이 기록되는 화면(문의 하나 §10, 회원 찾기와 회원 하나 §13, 신고 하나 §15, 제재 이력 §16, 이의 하나 §17)과 결과를
  한 번만 받는 보존 정보 열기의 성공(§11). 어느 쪽이든 API가 답하기 전에 미리 반영하지 않는다.
- 판정은 API가 한다. 메뉴와 버튼은 session의 권한 목록으로 숨기기만 한다.

## 2. 구조

| 위치                                 | 책임                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/proxy.ts`                       | 모든 page 요청의 nonce CSP(§5)                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/bff/`                           | 출처 대조(`request-guard.ts`), session cookie, 활동 header, upstream client, BFF route wrapper                                                                                                                                                                                                                                                                                                                  |
| `src/app/api/**`                     | BFF route 79개. 모두 `bffMutation`으로 만든 POST(upstream `PUT` 여섯과 `GET` 여섯은 §3)                                                                                                                                                                                                                                                                                                                         |
| `src/server/`                        | server render read: session gate(`requireFullSession`·`requireRecoverySession`), 화면 read                                                                                                                                                                                                                                                                                                                      |
| `src/app/(auth)/**`                  | 로그인·초대 등록·복구 로그인·비밀번호 재설정 page. layout은 인증 카드(`AuthCard`)                                                                                                                                                                                                                                                                                                                               |
| `src/app/(console)/**`               | 로그인 뒤 page: 홈, 운영자 계정, 권한 요청, 법적 문서(문서 판·판 상세, 초안 목록·편집, 게시 요청), 공지(목록·새 공지·공지 하나), FAQ(목록·새 FAQ·FAQ 하나), 문의(목록·문의 하나), 회원(찾기·회원 하나·인증 사건), 신고(목록·신고 하나), 이의(목록·이의 하나), 금칙어 사전, 닉네임 검토, 제품 분석, 홍보 링크, 회원 의견, 보존 정보(대상 찾기·열람 요청·보존 목록), 감사 기록, 내 보안 설정. layout은 console 셸 |
| `src/screens/<기능>/`                | 화면 component. `console/`은 셸(menu 묶음 `navigation.ts`, `ConsoleFrame`), `credentials/`는 한 번만 보이는 값(TOTP·복구 code·재설정 code)과 새 비밀번호 입력을 여러 화면이 같이 씀, `feedback/`은 없는 화면·오류. 요청과 상태를 두는 자리는 표 아래                                                                                                                                                            |
| `src/client/`                        | browser의 BFF 호출과 passkey 의식(`@simplewebauthn/browser`)·재인증                                                                                                                                                                                                                                                                                                                                             |
| `src/ui/`                            | 공통 부품(단추·입력·카드·상태 표시·안내 문단·표·drawer·확인 창 등), 로고 사본, 오류 문구, 한국어 이름표, KST 시각 표시. 디자인 지침은 [`src/ui/README.md`](./src/ui/README.md)                                                                                                                                                                                                                                  |
| `src/app/globals.css`                | 시각 값 token 원본(`@theme`, 폭별 값은 `@media`). 화면은 token 이름만 쓰고 ESLint가 그 밖의 값을 막는다                                                                                                                                                                                                                                                                                                         |
| `src/security/`                      | CSP와 공통 보안 header 값                                                                                                                                                                                                                                                                                                                                                                                       |
| `.storybook/`, `src/**/__stories__/` | Storybook 설정과 story(가짜 fixture, 디자인 지침 ⑨)                                                                                                                                                                                                                                                                                                                                                             |

화면에 기능을 더할 때 그 기능의 요청과 상태(보내는 중, 결과, 오류)는 화면 옆 hook `use<기능>.ts`에 두고, 화면 component는 그리기만 한다. 본보기는
`src/screens/support/useTicketWatch.ts`다. 있는 화면은 한꺼번에 옮기지 않고, 기능을 더할 때 그 부분만 나눈다. 파일 줄 수로 나누는 기준은 두지
않는다(Owner 확인 2026-12-31, #1643).

승인 요청을 결정하는 화면 넷(권한 요청, 게시 요청, 열람 요청, 보존 목록)은 결정과 취소를 `src/screens/approval-requests/useRequestDecision.ts`로
보낸다. 끝나면 결과 안내로 초점을 옮기고 page를 다시 읽는다. 실패하면 그 요청 자리에 알리고 초점을 그 안내로 옮기며(실패를 그리는 `Notice`마다 `failureRef`를 넘긴다), 이미 처리됐거나 결과를 모르는 실패일 때만 다시
읽는다. 답을 기다리는 동안 다른 요청을 골랐으면 요청 번호를 붙여 제목 아래에 알리고 고른 요청과 초점을 그대로 둔다. 승인 요청을 결정하는 새
화면도 이 hook을 쓰고 `request-screens.test.tsx`의 표에 더한다.

## 3. BFF와 session

- Session token은 로그인·등록 응답에서 BFF가 받아 `dormduri_bo_session` cookie에만 둔다. 속성은 `HttpOnly`·`Secure`·
  `SameSite=Strict`·`Path=/`이고 Domain과 만료가 없다(browser를 닫으면 사라진다). page에는 token을 주지 않는다. API가
  `session_required`·`session_expired`로 답한 BFF 응답은 cookie를 지운다. 로그아웃은 API 결과와 관계없이 cookie를 지우고,
  API가 끝냈음을 확인하지 못했으면(닿지 못함·오류) 그 오류로 답해 로그인 화면이 그 사실을 알린다.
- 모든 BFF route는 POST다. API 쪽 method는 route가 정하고(`upstreamMethod`, 기본 POST) 법적 문서 초안 저장(`PUT /legal/drafts/:draftId`), 공지 초안 저장(`PUT /notices/:noticeId`), 게시 중 공지 수정(`PUT /notices/:noticeId/published`), FAQ 초안 저장(`PUT /faq/articles/:articleId`), 게시 중 FAQ 수정(`PUT /faq/articles/:articleId/published`), 금칙어 수정(`PUT /moderation/terms/:termId`)만 PUT이다. 회원별 제재 이력(`GET /users/:userId/sanctions`)과 전 계정의 제재 이력(`GET /users/:userId/earlier-accounts`)은 GET이고 본문의 칸을 query로 보낸다. 열어 둔 문의를 다시 확인하고 읽는 셋(`state`·`latest`·`read`, §10)과 이의를 다시 읽는 하나(`read`, §17)는 본문 없는 GET이다. route wrapper(`src/bff/mutation-route.ts`)는 차례로 ① `Origin`이 `http://localhost:4300`이고
  `Sec-Fetch-Site`가 `same-origin`이며 `Host`가 `localhost:4300`인지(하나라도 없거나 다르면 403 `forbidden_origin`), ② path id가
  UUID인지(FAQ는 처음 문안의 글자 id도 받는다. `src/bff/path-ids.ts`. 아니면 404), ③ session이 필요한 route에 cookie가 있는지(없으면 401), ④ 본문이 `application/json`이고(아니면 415)
  64 KiB 이하이며(넘으면 그 자리에서 읽기를 멈춤) shared 요청 schema에 맞는지(아니면 400)를 본 뒤에만 API를 한 번 부른다. 앞 단계에서 거절한 요청은 API에 닿지
  않는다. 모든 응답은 `Cache-Control: no-store`다. 본문 상한(`src/bff/body-limit.ts`)은 browser client(`postBff`)도
  지켜 넘는 본문을 보내지 않고 그 이유(`body_too_large`)를 결과 문단으로 보인다. `postBff`는 응답이 오다 끊겨도 던지지 않고
  `network_error`로, 성공인데 읽을 수 없으면 `upstream_invalid`로 답한다. 둘 다 처리되지 않았다고 말하지 않는다. 화면이 기다리는 읽기 넷(`state`·`latest`·`read` 둘)은 `readBff`로 부르고, 15초 안에 답이 없으면 같은 실패로 끝낸다.
- `SameSite=Strict`는 같은 site인 다른 localhost port(사용자 Web 개발 server 3000, Grafana 터널 3001)의 요청을 막지 못한다. 위
  출처 대조가 browser가 보내는 위조 요청을 막고, 운영자 컴퓨터 안 process가 cookie를 재사용하는 것은 막지 못한다(전용 browser
  profile 안내는 배포 runbook).
- 재인증이 필요한 작업(권한 요청·승인·거절, 법적 문서 게시·철회 요청과 그 승인·거절, 공지의 게시·예약 취소·게시 중 수정·내림, FAQ의 게시·게시 중 수정·내림, 금칙어 추가·수정, 회원의 정보 변경 기회 열기와 닉네임 바꾸기, 이용 정지·영구정지, 제재의 취소·변경(이의의 결정으로 하는 것도 같음), 이용이 제한된 회원의 탈퇴 실행, 보존 정보의 대상 찾기·열람과 보존 요청·승인·거절·취소·열기, 계정 비활성화, TOTP·복구 code 재발급,
  비밀번호 변경, 비밀번호 재설정 code 발급, passkey 추가. 백오피스 API README의 목록과 같다)은 API가 `reauthentication_required`로 답하면 화면이 passkey 재인증을 한 번
  하고 같은 작업을 다시 보낸다(`withReauthentication`). passkey 추가는 등록 선택지 요청만 이 wrapper로 보내고, 기기 확인 뒤의
  등록 요청이 5분을 넘겨 거절되면 실패 문구를 보인다.
- 모든 route는 `src/app/api/bff-route-table.test.ts`의 표와 같아야 한다. 표는 route마다 접근 방식, upstream path, 요청 fixture,
  upstream 성공 응답(본문 200 또는 204)과 page가 받는 본문을 두고, 실제 route module을 upstream fake로 실행한다. 새 route는
  `bffMutation`으로 만들고 표에 행을 더한다. e2e는 모든 route를 실제 API로 한 번씩 지난다(§7).

## 4. 화면과 idle 15분

- 모든 page는 요청마다 server에서 그린다(root layout의 `connection()`). path id가 형식에 맞지 않거나 그 id의 상세 read에
  API가 `not_found`로 답한 page는 없는 화면(404)이다(`readBackofficeTarget`의 `notFound()`). 목록 read의 `not_found`는 읽지 못한
  read라 오류 화면이나 그 줄의 '읽지 못함'이다. page마다 session을 읽고(`GET /auth/session`, React
  `cache`로 요청당 한 번) 없거나 끝났으면 로그인으로(끝난 접속 안내는 아래 표), recovery 범위면 `/recovery`로 보낸다.
- API는 session으로 온 요청에서 마지막 활동 시각을 옮긴다. 그래서 화면은 session을 주기적으로 묻지 않고 링크 prefetch도
  끈다(`prefetch={false}`). 예외는 화면이 스스로 보내는 요청(열어 둔 문의의 확인과 다시 읽기, §10)이고, API도 BFF(`background: true`)도
  활동으로 세지 않는다(`OA-R3`). 셸의 끝난 접속 안내(`SessionEndNotice`)는 idle 안내를 server가 읽은 idle 만료까지 남은 시간으로
  센다. API에 닿은 BFF 호출(BFF가 `x-backoffice-session-activity` header로 알림. API의 권한 거부도 활동이다)이나 page 이동
  뒤에는 15분을 다시 세고 이미 뜬 안내를 지운다. BFF가 스스로 거절했거나 API에 닿지 못한 호출은 세지 않는다. absolute 8시간은
  활동으로 늘지 않는다. 컴퓨터가 잠들면 browser timer가 멈추므로 10초마다 실제 시각을 다시 본다. server가 page를 다시 읽어 남은
  시간이 있으면 15분·8시간 안내를 지운다. 시간이 다 되면 안내와 로그인 링크를 보이고 아무 요청도 보내지 않는다. 지금 뜬 안내는
  `src/client/session-end.ts` 한 곳에 두고 셸만 쓴다. 화면에 남으면 안 되는 값을 가진 화면은 같은 값을 읽어 그 값을 지우고 새로 열지
  않는다(§11). 안내가 뜬 뒤에 들어온 화면도 같다. 셸이 내려가는 것도 이 파일이 센다(§13 회원). 8시간은 이 창이 마지막으로 읽은 page의 로그인부터 센다. 다른 창에서 다시 로그인했으면
  새로고침해야 새 로그인의 시간을 센다.
- 감사·승인 요청·법적 문서 초안·게시 요청·보존 정보 열람 요청·보존 목록·인증 사건·금칙어·닉네임 검토 목록은 최신순 keyset page다. 다음 page 링크는 API가 준 `nextPage`(`beforeTime`·`beforeId`)를 query로 넘긴다. 공지와 문의 목록은 `pageInfo.nextCursor`를 query `cursor`로 넘긴다.
- 운영자 이메일은 owner 역할만 본다. 이름도 owner 역할만 보며 예외는 둘이다: 공지 화면은 그 공지를 만든·마지막으로 고친 운영자의
  이름을 공지 권한이 있는 운영자에게(공지 API 응답, §9), 문의 화면은 답변한 운영자의 이름을 문의 권한이 있는 운영자에게 보인다(문의 API
  응답, §10). 그 밖의 화면은 이름을 계정 목록 API에서 얻고, 그 API가
  `admin:account:invite`를 요구한다. owner가 아닌 운영자는 감사·요청 목록에서 계정 id만 본다.
- 홈의 운영 현황 카드는 `admin:operations:read`가 있는 session만 `GET /operations/overview`로 읽는다(없으면 카드가 없음). 기준을
  넘은 항목(고위험 신고 먼저)과 대기 문의·위험도별 미검토 신고의 수·가장 오래 기다린 시간만 보이고 행·본문·연락처·id는 없다. 기준
  숫자는 API 응답의 `thresholds`를 쓰고, 읽기 거부·실패는 그 카드 한 줄로 알린다(나머지 홈은 그대로).
- 홈의 가입 흐름 카드는 `admin:user:read`가 있는 session만 `GET /users/signup-funnel`을 7일과 30일로 읽는다(없으면 카드가 없음).
  가입·이메일 인증·첫 로그인 수와 가입에 대한 비율만 있고, 읽기 거부·실패는 운영 현황과 같이 그 카드 한 줄이다. 지금은 메일 인증을 마쳐야
  가입되므로 앞의 두 수가 늘 같다.
- 감사 목록 행동 칸은 `LOGIN` 행의 metadata가 `{ scope: 'RECOVERY', method: 'totp' | 'recovery_code' }`이면 `복구 로그인(TOTP)`·
  `복구 로그인(복구 코드)`으로 보이고 모르는 모양은 `로그인`이다(shared 응답의 metadata는 `unknown`).

끝난 접속은 경로마다 이렇게 알린다. API는 역할 회수 승인·계정 비활성화·로그아웃으로 끝난 session을 이유 없이 `session_required`로
답하므로 안내도 끝난 이유를 말하지 않는다. 로그인 화면은 `ended`의 아는 값(`idle`·`expired`·`unconfirmed`·`closed`·
`self-revoked`)만 안내로 읽는다.

| 경로                                                                                                                                             | 화면                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| server render, cookie 있음, API `session_required`(다른 운영자의 역할 회수 승인·계정 비활성화)                                                   | `/login?ended=closed` 안내                                                                                                                                                                                                                                                                                                                                                                   |
| console 화면의 BFF 호출이 401 `session_required`(API가 session을 모르거나, 같은 browser 다른 창 로그아웃으로 cookie가 없음. BFF가 cookie를 지움) | 셸의 `SessionEndNotice`가 idle 안내 자리·모양(`role=alert`)에 끝난 접속 문구와 `다시 로그인`(`/login?ended=closed`)을 보인다. 화면·입력은 그대로이고(보존 정보 열람 결과와 회원 정보만 지움, §11·§13) 그 뒤 활동이 안내를 지우지 않는다. 작업 결과 문단("다시 로그인하세요.")은 자리·문구가 그대로이고 `role=status`라 셸 안내 뒤에 읽힌다. 인증 화면(로그인·등록·복구)은 결과 문단만 보인다 |
| 내 역할 회수(`ROLE_REVOKE`, 대상이 나) 승인 성공                                                                                                 | `/login?ended=self-revoked`로 바로 옮긴다                                                                                                                                                                                                                                                                                                                                                    |
| 만료·idle(`session_expired`, idle 안내)                                                                                                          | `/login?ended=expired`·`/login?ended=idle` 안내                                                                                                                                                                                                                                                                                                                                              |
| 다른 창 로그아웃 뒤 이 창의 page 이동(cookie 없음)                                                                                               | 안내 없는 `/login`(처음 방문과 구별할 수 없음)                                                                                                                                                                                                                                                                                                                                               |

## 5. 보안 header

- `src/proxy.ts`는 `Sec-Fetch-Site`가 `same-site`·`cross-site`인 page 요청을 403으로 거부한다. 다른 localhost port page의 이미지·
  링크도 `SameSite=Strict` cookie를 싣고, page를 그리면 session을 읽어 활동 시각을 옮기기 때문이다. 운영자의 page 요청은 직접 연
  것(`none`)과 앱 안 이동(`same-origin`)뿐이다. prefetch 요청도 proxy를 지나 같은 판정을 받는다(화면은 prefetch를 끈다).
- `src/proxy.ts`가 요청마다 128 bit nonce를 만들어 CSP를 요청 header(Next.js가 거기서 nonce를 읽어 자기 script에 붙인다)와
  응답 header에 둔다: `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; connect-src 'self'; img-src 'self'
data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'`. 개발 server만 `'unsafe-eval'`을 더한다.
  적용 방식은 Next.js 16.4 동봉 문서 `content-security-policy.md`(nonce는 동적 rendering 필요)를 따른다.
- inline `style` 속성은 CSP가 막으므로 component는 class만 쓴다.
- 오류 화면의 "다시 시도"는 `retry()`로 server component를 다시 읽는다(Next.js 16.3+, `reset()`은 다시 읽지 않는다).
- `next.config.ts`가 모든 응답에 `X-Content-Type-Options: nosniff`·`Referrer-Policy: no-referrer`를 두고, 동적 page는 Next.js가
  `Cache-Control: no-store`를 둔다. http localhost라 HSTS는 두지 않는다. 공개 포트·Host 대조(`421`)는 admin ingress가 맡는다.

## 6. 환경변수

| 이름                 | 뜻                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------- |
| `BACKOFFICE_API_URL` | 백오피스 API의 내부 origin(production 필수, path·query·credential 없음). 개발 기본 `http://127.0.0.1:4310` |

Origin(`http://localhost:4300`)과 Host는 code 상수다. 바꾸면 WebAuthn RP ID와 함께 모든 passkey를 다시 등록해야 한다.

## 7. Test

| 명령(root)                                     | 범위                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm backoffice-web:check`                    | 준비(shared build) 뒤 lint·typecheck·unit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm backoffice-web:test:prepared`            | BFF(출처 대조, cookie 속성, route wrapper와 upstream fake·method, route 전수 표), CSP, server session gate(끝난 접속의 이동)·없는 대상 404, 감사 복구 로그인 parse, component(role·label query: menu 묶음·셸 접기·홈 처리할 일·운영 현황·console 결과 문단 role, 법적 문서 편집기·가져오기·승인·철회, 공지 단계별 조치·저장·게시, 문의 목록 주소와 답변·해결·닫기, FAQ 목록과 저장·게시·내림, 보존 정보 찾기·요청·결정·열기와 떠나기 확인, 보존 걸기·계속·풀기 요청과 결정, 회원 찾기·상세·접속 끝내기·정보 변경 기회, 인증 사건 chart와 주소, 가입 흐름, 금칙어 추가·수정, 닉네임 다시 검사·닫기, 신고 목록 주소와 신고 하나·결정, 제재 이력과 조치·취소·변경·복원·탈퇴 실행, 이의 목록과 이의 하나·결정, 제품 분석의 수·비율·세지 않은 기간과 주소, 홍보 링크의 주소·QR 읽기·만들기·끝내기), token·server action lint 실효 설정, story fixture의 공유 schema |
| `pnpm backoffice-web:build:prepared`           | `next build`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm backoffice-web:e2e:prepared`             | Playwright Chromium e2e(아래)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `pnpm backoffice-web:storybook:build:prepared` | Storybook static build(`storybook-static/`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pnpm backoffice-web:storybook:check:prepared` | story 검사: 모든 story의 render 오류 0·axe 위반 0, `play` 단언(drawer·확인 창 focus 복귀 등) 실패 0(디자인 지침 ⑨)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

E2e(`e2e/backoffice-flow.spec.ts`)는 production build를 고정 origin `http://localhost:4300`에 띄우고, global setup이 일회용
schema에 운영과 같은 role bootstrap·migration·grant 표를 적용한 뒤 실제 백오피스 API build를 `dormduri_backoffice`로 띄워
`bootstrap-owner` code를 받는다. Chromium 가상 authenticator로 owner(platform passkey)가 등록 → TOTP 확인 → 로그아웃·재로그인
→ 운영자 초대 → 운영자(security key) 등록 → 권한 요청과 1인 자기 승인 → 운영자가 감사 목록에서 승인 확인을 지난다. 법적 문서는
JSON 가져오기 → 편집 → 게시 요청 → 첫 게시의 1인 자기 승인(본문 전체 확인) → 그 판으로 새 일반 초안 → 대조표 확인 뒤 승인 →
시행 예정 판의 철회 요청과 승인 → 요청 취소·초안 버림을 지난다(1인 예외는 승인 권한 계정이 owner 하나일 때라 둘째 owner 전).
공지는 새 초안 → 저장 → 지금 게시 → 게시 중 수정 → 내림 → 그 글로 새 초안 → 예약 → 예약 취소 → 초안 버림을 지난다.
문의는 회원이 쓴 문의를 목록에서 열어 답변 → 회원이 그사이 글을 써 다음 답변이 거절됨 → 새 글을 본 뒤 답변을 보내고 닫기 → 다른 문의를
답변 없이 닫기를 지난다. 목록만 보면 열람이 기록되지 않고 답변해도 열람 기록이 늘지 않는 것, browser 뒤로 가기로 돌아온 목록에서 답한
문의가 빠진 것을 함께 본다. 열어 둔 문의에 회원이 또 쓴 글이 새로고침 없이 보이고 그때만 열람이 한 건 느는 것도 본다.
FAQ는 처음 문안 하나를 고치다 browser 뒤로 가기의 확인 창에서 머물고, 떠났다가 다시 열어 고친 뒤 → 보일 곳 없는 새 초안 → 순서를 정해
게시 → 내림을 지난다.
보존 정보는 global setup이 넣은 탈퇴 회원을 담당 운영자가 email로 찾아 채팅 메시지 열람을 요청하고, owner가 홈에서 들어가 승인하고, 담당자가 한 번
열어 파일로 내려받고, 둘째 탭의 열기가 거절되고, 새로고침 뒤 결과가 사라지는 것을 지난다. 이어 다른 요청의 거절과 취소, 회원에게 법적 보존을 걸고 푸는 요청과 승인을 지난다.
회원은 새로 만든 사건 처리 운영자가 닉네임으로 찾아 접속을 모두 끝내고(탭을 옮겨도 열람은 한 건), 주소의 코드 메일과 인증 사건·가입 흐름을 본다. 이어
금칙어를 더해 걸린 닉네임을 검토 목록에서 열어 닫고, 뒤로 가기로 돌아온 목록에서 빠진 것을 본 뒤 그 금칙어를 끈다. 다른 회원에게는 단과대 변경 기회를 열고, 두 번째가 거절되는 것과 변경 이력에 남은 줄을 본다.
이어 신고 하나를 목록에서 열어 검토를 시작하고, 제안과 다른 단계인 이용 정지로 결정하며 신고된 글도 가린다. 그 회원의 제재 이력에서 정지를 바꾸고, 계정의 학교 메일이 아닌 주소로는 거절되는
탈퇴 실행을 요청하고, 가린 글을 되돌리고, 정지를 취소한 뒤 신고 없이 조치한다. 목록만 보면 열람이 남지 않고, 신고 열람은 한 건, 회원과 제재 이력과 전 계정의 제재 이력 열람은 한 건씩인 것을 함께 본다.
이어 그 회원의 조치에 메일로 온 이의를 적고(다른 주소로는 거절됨), 목록에서 열어 철회로 결정한다. 목록만 보면 열람이 남지 않고, 결정한 뒤에도 이의 열람은 한 건인 것을 함께 본다. 메뉴로 회원 의견을 연다.
탈퇴하며 쓴 글은 그 운영자에게 보이지 않고 지우기도 거절되며, 소유자가 확인 창에서 한 건을 지우면 그 글만 사라지고 감사에 기간만 남는 것을 본다.
가짜 시계로 접속이 끝나 지운 회원은 다른 화면에 갔다가 뒤로 와도 다시 보이지 않고, 다른 창에서 접속이 끝나 로그인 화면으로 옮겨진 뒤에 뒤로 가도 그렇다. 새 콘텐츠 운영자에게는 이 화면들의
메뉴·page·BFF가 모두 막힌 것을 본다. 소유자는 제품 분석을 열어 기간을 바꾸고, 홍보 링크를 만들어 QR을 보고 끝낸다.
이어 둘째 owner의 역할 요청·법적 문서 게시 요청 거절, 요청 취소, 초대 취소, 계정 비활성화, 월 점검 기록, TOTP·복구 code 재발급, 다른 기기 passkey 추가, TOTP·복구 code 복구
로그인과 복구 session의 passkey 등록, 비밀번호 변경과 재설정 code로 모든 BFF route를 실제 API로 한 번씩 지난다.
모든 page의 CSP 위반 0, cookie 속성, 보안
header, 가짜 시계로 16분을 보낸 page의 요청 0과 idle 안내, 비활성화된 운영자의 끝난 접속 안내(새 page의 `/login?ended=closed`, 열려
있던 page의 셸 안내), 감사 표의 복구 로그인 이름, 위조 출처 403, 법적 문서·공지·문의·FAQ·보존 정보·회원·금칙어·닉네임 검토·신고·제재 이력·이의·회원 의견·제품 분석·홍보 링크 화면의 axe 검사를 본다.
`e2e/cross-port-request.spec.ts`는 다른 localhost port에 띄운 page의 이미지·prefetch를 실제 Chromium이 `Sec-Fetch-Site: same-site`로
보내고 403을 받는지 본다(§5). Admin DB URL은
`DORMDURI_BACKOFFICE_E2E_ADMIN_DATABASE_URL`, 없으면 `DATABASE_URL`이고 loopback이 아니면
`DORMDURI_BACKOFFICE_E2E_DISPOSABLE_DATABASE=yes`가 있어야 돈다. API port는 `BACKOFFICE_E2E_API_PORT`(기본 4311)와 seed 운영자 검사의
`BACKOFFICE_E2E_OPERATOR_API_PORT`(기본 4312)다. 다른 server가 쓰는 port면 API를 띄우지 않고 실패하고, 띄운 API는 test process와 함께 끝난다. CI는
`.github/workflows/ci.yml`의 browser profile job이 `backoffice-web` 행으로 이 순서를 돌린다. Storybook story 검사는 `backoffice-web-storybook` 행이 따로 돌린다.

```sh
pnpm db:up
pnpm backoffice-api:prepare && pnpm backoffice-api:build:prepared
pnpm backoffice-web:build:prepared
pnpm --dir apps/backoffice-web exec playwright install chromium
pnpm backoffice-web:e2e:prepared
```

실제 Owner browser·authenticator가 RP ID `localhost`로 passkey를 등록하고 `http://localhost`의 `Secure` cookie를 저장하는지는
백오피스 단계 배포의 smoke에서 확인한다.

## 8. 법적 문서

규칙 원본은 [legal basis](../../docs/policies/legal-basis.md)(`LB-R6`·`LB-R10`·`LB-R11`)이고, 초안·요청·결정과 검사는
[백오피스 API](../backoffice-api/README.md) §8이 한다. 운영 절차는 [legal 게시 runbook](../../docs/runbooks/legal-publication.md)이다.

- 메뉴: `법적 문서` 묶음의 `문서 판`(`/legal`)·`초안`(`/legal/drafts`)·`게시 요청`(`/legal/requests`)이고 `admin:legal:edit`나
  `admin:legal:approve`가 있으면 보인다. 판 상세(`/legal/versions/:versionId`)·초안 편집(`/legal/drafts/:draftId`)은 그 묶음 항목의
  아래 경로라 셸의 지금 항목이 그 항목이다. 편집 단추(저장·게시 요청·버림·새 초안·철회 요청)는 `admin:legal:edit`, 결정 영역은
  `admin:legal:approve`가 있을 때만 보인다. 판정은 API가 한다.
- 문서 판: 네 문서 종류마다 판 목록(시행일·상태·고지 등급·적용 끝·공지 시작·재동의)이다. 상태(시행 예정·시행 중·이전 판·철회)는
  API의 DB 시계 판정이고 판 상세도 그 목록에서 상태를 읽는다. 판 상세는 제목·요약 항목·본문 section을 저장된 순서 그대로 그린 본문, `이 판으로 새 초안 만들기`(일반·중대,
  제안 시행일 기본값은 KST 오늘에 공유 상수 `LEGAL_NOTICE_DAYS`를 더한 날)과 시행 예정 일반·중대 판의 `철회 요청`(확인 창, 재인증)을 둔다.
- 초안 편집기(폼 패턴): 기본 정보(제목·고지 등급·시행일·이전 판 기록의 적용 끝·재동의), 요약 항목, 변경 요약, 본문 section 구조
  편집(조 제목·문단·목록·표·안내 상자의 더하기·지우기·위아래 이동, 표 열·행 더하기·지우기는 머리와 모든 행의 칸 수를 같이 맞춤),
  미리보기, 저장된 초안의 조항 대조표다. 저장은 공유 `legalDraftUpdateRequestSchema`로 먼저 검사해 어느 칸이 왜 안 되는지
  (`본문 2(표): 비어 있습니다.`) 보이고 BFF를 부르지 않는다. 저장은 읽은 판 번호(`revision`)를 보내고 다른 운영자가 먼저 저장했으면
  충돌 결과다. 저장하지 않은 변경이 있으면 게시 요청이 닫히고, 다른 화면으로 가는 link, browser 뒤로·앞으로 가기와 창 닫기는 확인을 묻는다. 중대 변경 확인 줄은
  고르기 도움이고 저장하지 않는다.
- 가져오기: 초안 목록의 `JSON 파일로 초안 만들기`가 파일을 읽어 공유 `legalDraftCreateRequestSchema`로 먼저 검사하고(JSON이
  아니거나 형식에 맞지 않으면 어느 칸인지 보이고 BFF를 부르지 않음) 통과한 것만 보낸다. 판정은 API가 같은 schema로 다시 한다.
  첫 게시 파일은 백오피스 API README §8의 export 명령이 쓴다.
- 게시 요청(마스터-디테일): 고른 요청은 query `request`이고 결정·취소 뒤에도 그 요청을 다시 읽는다(디자인 지침 ④). 상세는 지금 기준
  검사 결과(`check`, 닫힌 요청은 대상을 지금 상태로), 조항 대조표와 `본문 전체 보기`, 앞 판(시행일이 앞선 살아 있는 판, 이전 판 기록
  포함)이 없으면 본문 전체다. 승인은 `대조표와 고지 등급·시행일을 확인했습니다`(앞 판이 없으면 `본문 전체와 …`) 표시 뒤와 검사가 통과할 때만 열린다.
  결정은 화면에 보인 요청의 digest를 보내 그 뒤 바뀐 초안·판은 충돌로 거절된다. 자기 요청은 승인 권한 계정이 하나뿐일 때만
  사유와 함께 자기 승인하고(거절 단추 없음), 거절은 사유가 필요하다. 요청자는 대기 요청을 취소한다.
- 홈 처리할 일은 `admin:legal:approve`가 있으면 대기 게시·철회 요청 수 한 줄과 `게시 요청 보기` link를 더한다.

## 9. 공지

규칙 원본은 [알림함 정책](../../docs/policies/notification-inbox.md)(`NI-R7`~`NI-R10`)이고, 단계·검사·감사는
[백오피스 API](../backoffice-api/README.md) §9가 한다. 운영 절차는 [공지 게시 runbook](../../docs/runbooks/notice-publication.md)이다.

- 메뉴: `콘텐츠` 묶음의 `공지`(`/notices`)이고 `admin:notice:edit`나 `admin:notice:publish`가 있으면 보인다. 새 공지(`/notices/new`)와 공지
  하나(`/notices/:noticeId`)는 그 항목의 아래 경로다. 저장·버림·새 공지는 `admin:notice:edit`, 게시·예약 취소·게시 중 수정·내림은
  `admin:notice:publish`가 있을 때만 보인다. 판정은 API가 한다.
- 목록: 상태와 중요도 필터는 API query다. 상태 필터는 저장한 상태(초안·게시·내림)이고, 표의 상태 칸은 단계(초안·예약·게시 중·게시
  끝·내림)다. 단계는 page를 그린 때의 server 시각으로 정한다. 이 단계와 보내기 전 시각 검사
  (`src/screens/notices/notice-form.ts`)는 백오피스 API와 같은 규칙(`@repo/shared/backoffice`의 `notice-stage.ts`)을 쓰고, 최종 판정은
  API가 DB 시각으로 한다.
- 공지 하나: 단계에 맞는 조치만 둔다. 초안은 저장, 게시(예정한 시작이 있으면 `게시 예약`), 버림이고, 예약은 수정과 예약 취소, 게시 중은
  수정과 내림이다. 게시 끝과 내림은 읽기 전용이고 `이 내용으로 새 초안 만들기`가 글과 중요도를 새 공지로 가져간다(시각은 비움). 게시·
  내림·버림은 확인 창을 지나고, 조치가 단추를 없애면 focus는 결과 문단으로 간다. 입력 칸의 Enter는 저장하지 않는다.
- 저장: 읽은 판 번호(`revision`)를 보내고 다른 운영자가 먼저 고쳤으면 충돌 결과를 보이며 쓴 글은 남긴다. 저장하지 않은 변경이 있으면
  게시가 닫히고, 다른 화면으로 가는 link, browser 뒤로·앞으로 가기와 창 닫기는 확인을 묻는다(`useLeaveGuard`). 비어 있는 칸, 50자를 넘는 제목(전에 쓴 공지)과 맞지 않는 시각은 BFF를 부르기 전에
  page를 그린 때의 server 시각으로 보고 칸 이름으로 알린다. API가 시각 때문에 거절하면(`invalid_request`) 시각을 다시 확인하라고 보인다.
- 시각 입력과 표시는 운영자 컴퓨터의 시간대와 관계없이 한국 시각이다. 점검 공지의 게시 끝은 따로 정하기 전까지 점검 끝을 따른다.
- 미리보기: 목록 줄, 화면 위 띠, 상세 본문의 글을 저장하지 않은 변경까지 보인다. 자리와 글자를 확인하는 용도이고 회원 화면의 모양은
  `apps/web`이 소유한다.

## 10. 문의

규칙 원본은 [지원 정책](../../docs/policies/support-communication.md)(`SC-R1`·`SC-R2`·`SC-R4`·`SC-R8`)이고, 권한·열람 감사·회원 알림은
[백오피스 API](../backoffice-api/README.md) §10이 한다. 개인정보 요청에 답하는 절차는
[백오피스 단계 배포 runbook](../../infra/release/runbooks/backoffice-stage-deploy.md#개인정보-요청-처리)이다.

- 메뉴: `사건 처리` 묶음의 `문의`(`/support`)이고 `admin:support:read`가 있으면 보인다. 문의 하나(`/support/:ticketId`)는 그 항목의
  아래 경로다. 답변·해결·닫기는 `admin:support:reply`가 있을 때만 보인다. 판정은 API가 한다.
- 목록과 상세를 나눈다: 문의 하나를 읽을 때마다 API가 열람을 기록하고 1시간에 서로 다른 대상 30건을 넘으면 경보를 낸다(`OA-R12`). 그래서 목록은
  제목·글·회원을 보이지 않고, 운영자가 고르기 전에는 어떤 문의도 읽지 않는다.
- 문의 하나의 모양(`SC-R8`): 제목 아래에 처음 글을 본문으로 두고 분류·시각·id는 그 밑에 작게 보인다. 뒤에 쓴 답변과 추가 문의는 `답변과 추가 문의`
  카드에 쓴 차례로 두고, 하나도 없으면 카드를 그리지 않는다. 이의 하나(§17)는 모든 글을 `주고받은 글` 하나로 보인다.
- 목록 주소(`screens/support/ticket-list-address.ts`): 상태를 고르지 않으면 운영자가 답할 문의(새 문의·답변 필요)를 오래 기다린
  순으로, 개인정보 요청 분류는 회원 답을 기다리는 것까지 열린 요청을 기한이 가까운 순으로 보인다. 회원 답을 기다리는 동안에도 처리
  기한은 흐르기 때문이다. 해결과 닫힘은 최신순이다. 주소에 모르는 값이 있으면 기본 목록이다.
- 변경 뒤: 다시 읽지 않고 API 응답(상태·바뀐 시각)과 보낸 글로 화면을 고친다(`ticket-view.ts`). 다시 읽으면 열람이 한 건 더
  기록된다. browser의 뒤로·앞으로 가기는 바꾸기 전의 page를 되살리므로, 이 tab에서 바꾼 문의의 id와 시각을 기억해
  (`ticket-changes.ts`) 그보다 오래된 목록이나 문의가 보이면 그때만 다시 읽는다. 문의에 그사이 온 새 글은 아래 스스로 보인 새 글과 같게 다루고, 이 tab에서 보낸 답변은 새 글로 치지 않는다.
- 다른 처리와 겹침: 모든 요청이 화면에 보인 문의의 `statusChangedAt`을 보낸다. 그 뒤 회원이 글을 썼거나 다른 운영자가 처리했으면
  API가 `conflict`로 거절하고, 화면은 문의를 다시 읽어(BFF `read`) 바뀐 내용을 보이며 쓰던 답변은 남긴다. 다시 읽는 동안에는 보내지
  못하고, 읽지 못해도 화면과 답변은 그대로다. 누가 바꿨는지는 응답에 없어 문구도 말하지 않는다.
- 열어 둔 문의(`useTicketWatch.ts`): 탭이 보이는 동안 10초마다 상태와 바뀐 시각만 묻고(BFF `state`), 바뀌었을 때만 문의를 한 번 읽는다
  (BFF `latest`, 열람 한 건). 탭이 다시 보이거나 연결이 돌아오면 바로 묻는다. 실패하면 20·40·60초로 늘리고 두 번째 실패부터 제목 아래에
  적는다. 접속이 끝났거나 권한이 없거나 route가 없으면(API를 되돌린 때) 묻기를 그치고 새로고침 단추만 남는다. 확인 창이 열렸거나 보내는
  중이거나 닫힌 문의면 쉰다. 두 요청은 활동이 아니다(§4).
- 스스로 보인 새 글(`SC-R2`): 새 글에 표시를 붙이고, 답변 칸 위의 띠를 누르면 그 글로 간다. 띠를 누르지 않고 보내거나 해결하거나 닫으면 한 번
  멈추고 알리며, 그다음 누르면 보낸다. 답변 칸이 비어 있을 때 온 글은 답변을 쓰기 시작하면 본 것이다. 새로고침이나 거절 뒤 읽기로 온 글은
  바로 본 것으로 친다. 스스로 보인 글을 아직 보지 않았으면 새로고침 뒤에도 띠가 남아 그 글까지 센다. 답변을 쓰는 중에 위에 새 글이 들어와도 답변 칸은 화면의 그 자리에 남는다.
- 새로고침 단추: 목록은 `router.refresh()`로, 문의 하나는 BFF `read`로 읽는다. 목록은 읽은 시각을 건수 옆에 적고, 읽지 못하면 다른 목록처럼 오류 화면이 뜬다. 닫힌 문의에는 더 바뀔
  것이 없어 단추가 없다.
- 조치에 대한 이의는 이 화면에서 끝낼 수 없다. 해결·닫기 자리에 이의 화면(§17)으로 가는 안내를 두고, 회원에게 더 묻는 답변만 보낸다. 이의 문의의 회원 답 기다림 안내에는 저절로 닫힌다는 말이 없다(`SC-R2`).
- 탈퇴 실행(`IE-R8`): 회원이 로그인해서 보낸 탈퇴 요청이 열려 있고 `admin:sanction:decide`가 있으면 `회원 탈퇴 실행` 카드가 보인다. 답변 권한은 없어도 된다. 이유를 적고 재인증한 뒤 화면에 보인
  `statusChangedAt`과 함께 보내므로, 읽지 않은 글이 있거나 회원이 철회했으면 답변과 같은 방법으로 막힌다. 다시 읽어도 바뀐 것이 없으면 이미 실행했거나 제한이 풀린 것이라 회원의 제재 이력을 보라고
  적는다. 실행해도 문의는 열린 채이고 시각만 옮겨진다.
- 닫기는 되돌릴 수 없어 확인 창을 지난다(답변을 보내고 닫기, 답변 없이 닫기). 쓰던 답변이 있으면 답변 없는 해결·닫기가 닫히고, 다른 화면으로
  가는 link, browser 뒤로·앞으로 가기와 창 닫기는 확인을 묻는다(`useLeaveGuard`). 닫힌 문의는 읽기만 한다.

## 11. 보존 정보

규칙 원본은 [운영자 접근 정책](../../docs/policies/operator-access.md)(`OA-R11`)이고, 찾기·승인·열기의 판정과 기록은
[백오피스 API](../backoffice-api/README.md) §12가 한다.

- 메뉴: `보존 정보` 묶음의 `대상 찾기`(`/retention`, `admin:restricted:retained-vault-read`)와 `열람 요청`(`/retention/requests`, 그 권한이나
  `admin:retention:approve`), `보존 목록`(`/retention/holds`, `admin:restricted:retention-hold`나 `admin:retention:approve`)이다. 홈 처리할 일은
  `admin:retention:approve`가 있으면 대기 열람 요청과 대기 보존 요청을 한 줄씩 수와 link로 보인다.
- 대상 찾기: 찾기마다 감사에 남으므로 화면이 스스로 찾지 않는다. 입력과 결과는 component state에만 있고 URL·storage에 없다. 한 요청에는
  식별 정보와 보관 기록 가운데 한 종류만 담고, 아직 열 수 없는 종류(대화 묶음)는 고를 수 없다.
- 보존 걸기: 대상 찾기에서 고른 뒤 열람과 보존 걸기 가운데 하나를 고른다(`admin:restricted:retention-hold`가 있을 때만 고르는 자리가 보인다). 고른 대상 가운데
  가장 빠른 파기 예정을 보이고, 법적 보존에만 기한 없음을 준다.
- 보존 목록: 보기(`view`)와 고른 줄(`hold`·`request`)이 URL query다. 보존 중·검토 필요는 보존을, 승인 대기·실행 대기·전체 요청은 보존 요청을 보인다. 계속 보존과 풀기는
  보존 상세에서 요청하고, 결정이나 실행을 기다리는 요청이 있으면 그 요청으로 가는 link만 있다. 승인됐지만 반영되지 않은 요청이 있으면 어느 보기에서든 위에
  알린다. 요청이나 결정의 답을 받지 못했거나 `conflict`면 API가 이미 처리했을 수 있어 page를 다시 읽는다.
- 열람 요청: 상태 이름은 API의 상태에 열람 여부와 기한을 더한 것이다(대기·승인(열기 전)·열람함·열람 기한 지남·거절·취소·만료). 기한은 page를
  그린 때의 server 시각과 공유 상수 `RETENTION_DISCLOSURE_WINDOW_HOURS`로 정하고 최종 판정은 API가 한다. 승인은 화면에 보인 요청의
  digest를 보낸다. 열기가 실패하면 응답 code로 이유를 가릴 수 없어 요청을 다시 읽어 문구를 고른다. 결정이나 취소가 이미 처리됐거나 결과를
  모르는 실패여도 다시 읽는다(2절). 읽은 요청이 만료면 결정 기한이 지났다고 알리고, 보존 요청의 결정도 같은 문구를 쓴다.
- 결과: 한 번 연 값은 그 화면의 state에만 있다. 대상마다 운영자 이름과 연 시각을 옅은 글자로 겹쳐 화면과 인쇄에 보인다. 승인에 반출이 있으면 browser가 그
  state로 JSON 파일을 만들고, 파일 이름에는 요청 id 앞 8자와 시각만 있다. 결과가 있거나 열고 있는 동안 앱 안 link·다른 요청
  고르기·browser의 뒤로·앞으로 가기·새로고침·창 닫기는 확인을 묻는다(`useLeaveQuestion`). 뒤로·앞으로 가기는 Navigation API로 막으므로 그 API가
  없는 browser(2026년보다 앞 판)에서는 묻지 않는다.
- 접속이 끝나면(15분 활동 없음·로그인 8시간·API가 답한 끝) 연 값을 state에서 지우고 그 자리에 지운 까닭을 적는다. 다른 입력과
  목록은 그대로다. 15분은 이 창의 활동만 세고 읽기는 활동이 아니므로 결과 위 안내가 그것을 미리 알린다. 지운 값은 그 뒤 활동으로
  돌아오지 않고, 끝난 접속으로 page를 다시 읽으면 로그인 화면이 되므로 그때도 다시 읽지 않는다. 끝난 접속 안내가 떠 있는 동안에는
  까닭과 관계없이 열기를 막는다. 다른 창에서 다시 로그인했으면 API는 열어 주지만, 결과가 바로 지워지고 한 번뿐인 승인이 쓰일 수 있기 때문이다.
  확인 창에서는 그 까닭이 "다시 로그인하세요."를 대신한다.
- 요청·취소·열기의 실패 문구는 그 요청이 아직 보일 때만 그 옆에 쓴다. 그 사이 다른 요청을 골랐으면 요청 id와 함께 화면 위에 쓴다.
- 열기에 성공하면 page를 다시 읽지 않는다. 다시 읽기가 실패하면 오류 화면이 결과를 지우기 때문이다. 요청의 상태는 응답으로 '열람함'으로 바꿔
  보이고, 뒤로 가기가 열기 전의 page를 되살리면 이 tab에서 연 요청 id를 기억해 다시 읽는다.

## 12. FAQ

규칙 원본은 [지원 정책](../../docs/policies/support-communication.md)(`SC-R6`)이고, 상태·검사·감사와 문의 수 집계는
[백오피스 API](../backoffice-api/README.md) §13이 한다. 운영 절차는
[백오피스 단계 배포 runbook](../../infra/release/runbooks/backoffice-stage-deploy.md#faq-고치기)이다.

- 메뉴: `콘텐츠` 묶음의 `FAQ`(`/faq`)이고 `admin:faq:edit`나 `admin:faq:publish`가 있으면 보인다. 새 FAQ(`/faq/new`)와 FAQ 하나
  (`/faq/:articleId`)는 그 항목의 아래 경로다. 새 FAQ·초안 저장·문의 수는 `admin:faq:edit`, 게시·게시 중 수정·내림은
  `admin:faq:publish`가 있을 때만 보인다. 고칠 권한이 없으면 칸이 막히고 그 이유를 보인다. 판정은 API가 한다.
- 목록: 상태·보이는 곳·분류 필터와 문의 수의 기간은 주소의 query다(`screens/faq/faq-list-address.ts`). 주소에 모르는 값이 하나라도 있으면 필터 없는 전체 목록과 30일로 연다. 문의 수는
  필터를 따르지 않고 기간만 따른다.
- 보이는 곳: `고객센터 순서`와 `랜딩 순서` 칸에 순서를 적으면 그곳에 보이고 비우면 보이지 않는다. 둘 다 비면 게시 단추를 막고, 게시 중인
  FAQ도 둘 다 비운 채 저장하지 못한다(`screens/faq/faq-form.ts`).
- FAQ 하나: 초안은 저장하고 게시한다. 게시 중인 FAQ는 고치면 바로 공개된 내용이 바뀌므로 단추 이름이 `게시한 FAQ 고치기`이고 passkey로
  확인한다. 내린 FAQ는 다시 초안이 된다. 게시와 내림은 확인 창을 지나고, 회원 화면에는 30초 안에 반영된다. 저장하지
  않은 변경이 있으면 게시와 내림이 닫히고, 떠날 때 확인을 묻는다(`useLeaveGuard`).
- 충돌: 읽은 `updatedAt`을 보내고 다른 운영자가 먼저 저장했으면 충돌 결과를 보이며 쓴 글은 남긴다.

## 13. 회원

규칙 원본은 [운영자 접근 정책](../../docs/policies/operator-access.md)(`OA-R9`·`OA-R12`)이고, 권한·열람 감사·경보는
[백오피스 API](../backoffice-api/README.md)가 한다.

- 메뉴: `사건 처리` 묶음의 `회원 찾기`(`/users`)와 `인증 사건`(`/users/auth-events`)이고 `admin:user:read`가 있으면 보인다. 회원 하나
  (`/users/:userId`)는 `회원 찾기`의 아래 경로다. `모든 접속 끝내기`는 `admin:user:session-end`가,
  `정보 변경 기회 열기`는 `admin:user:academic-grant`가, `임시 닉네임으로 바꾸기`는 `admin:user:nickname-enforce`가 있을 때만 보인다. 제재 이력 탭은 §16이다.
- 열람: 찾기·회원 하나·코드 메일 조회는 부를 때마다 감사에 남는다. 그래서 화면이 스스로 찾지 않고, 찾은 회원을 `/users/:userId`로 옮기지 않고
  찾기 화면에서 보이며, 조치 뒤에도 다시 읽지 않는다. 탭은 화면 상태다. query에 두면 server가 회원을 다시 읽어 열람이 한 건 더 남는다.
- 찾기: 학교 이메일·닉네임·코드 메일 받은 주소 가운데 하나를 전체 값으로 찾는다. 목적을 골라야 하고, 입력과 결과는 component state에만
  있으며 URL·storage에 없다. 없는 회원도 찾은 기록은 감사에 남고, 화면이 그것을 적는다.
- 회원 하나: 주소에 목적(`purpose`)이 없거나 모르는 값이면 API를 부르지 않고 목적부터 묻는다. 탈퇴한 회원은 id·상태·시각만 보인다.
- 정보 변경 기회 열기: 단과대, 출생 연도, 캠퍼스, 성별 가운데 하나와 사유를 골라 회원이 한 번 고칠 기회를 연다([프로필 정책](../../docs/policies/profile-model.md)
  `PM-R51`·`PM-R52`·`PM-R171`, 재인증). 값은 화면에 없다. 거절(`conflict`)은 이미 연 기회가 있거나, 기회 없이도 고칠 수 있거나, 탈퇴한 회원이라는 뜻이고
  확인 창이 그렇게 적는다. 회원에게 알림이 가지 않아 문의 답변으로 알리라는 안내를 결과에 둔다.
- 임시 닉네임으로 바꾸기: 화면에 보이는 닉네임을 서비스가 만든 임시 닉네임으로 바꾼다([커뮤니티 안전 정책](../../docs/policies/community-safety.md) `CS-R9`, 재인증). 확인 창에서
  회원에게 보일 사유 분류와 보이지 않는 이유를 고른다. 새 닉네임을 적는 칸은 없다. 닉네임 검토에서 연 회원이면 단추가 검토 카드 안에 있고, 바꾸면 검토도 닫힌다.
  바꾼 뒤에는 회원을 다시 읽지 않고 머리의 닉네임만 바꾸며 단추를 없앤다. 이미 연 제재 이력에는 회원을 다시 열어야 보인다고 알린다.
- 코드 메일 탭은 학교 이메일 기준이다. 복구 이메일 확인과 이메일 찾기 코드는 그 주소를 찾기 화면에서 따로 조회해야 보이고, 탭이 그것을 적는다.
- 접속이 끝나면 찾은 값·회원 정보·입력을 화면에서 지우고 까닭을 적는다. 지운 값은 그 뒤 활동으로 돌아오지 않고, 접속이 끝난 뒤 온 찾기
  응답은 버린다(`useSessionEnd`, §4). 회원 하나는 server가 읽어 page에 담은 값이라 browser 뒤로 가기가 그 page를 되살린다. 그래서 읽을
  때마다 id를 붙이고, 끝난 안내가 뜨거나 셸이 내려가면(로그인 화면으로 가는 모든 길: 로그아웃, 다른 창에서 끝난 접속, 역할 회수) 그 전에
  읽은 것은 다시 보이지 않는다(`useRemovedBySessionEnd`). 새로 읽은 회원은 보인다. 다른 창에서 끝난 접속은 이 창이 다음 요청의 답이나
  15분 안내로 알 때까지 모르고, 그동안 열린 화면은 그대로다. 끝난 안내가 떠 있는 동안에는 새로 찾거나 회원을 열 수 없다.
- 인증 사건: 응답에 회원을 가리키는 값이 없어 열람을 남기지 않는다. 기간(7·30·90일)과 종류는 주소의 query이고(`auth-event-address.ts`),
  모르는 값이 있으면 최근 30일이다. 종류는 목록만 거른다. 날짜별 수는 목록보다 오래 걸려 `Suspense`로 따로 받고, 읽지 못하면 그 카드 한 줄이다.
  종류를 고르거나 다음 page로 가면 server는 수도 다시 읽지만, 화면은 기간이 같은 동안 이미 보인 수를 그대로 두어 목록이 그것을 기다리지 않는다.
- chart는 browser에서만 그린다. server HTML에 넣으면 recharts의 inline `style`을 CSP(§5)가 막는다. chart는 화면 읽기에서 빼고 같은 수를
  표로 함께 둔다. 가입 전에 요청한 code와 최근 90일에 로그인·가입 기록이 없는 회원의 사건은 `계정 없음`으로 센다.

## 14. 금칙어 사전과 닉네임 검토

판정·재검사·감사는 [백오피스 API](../backoffice-api/README.md)가 하고, 규칙 원본은
[운영자 접근 정책](../../docs/policies/operator-access.md)(`OA-R9`·`OA-R12`)이다.

- 메뉴: `사건 처리` 묶음의 `금칙어 사전`(`/moderation/terms`, `admin:moderation:term-write`)과 `닉네임 검토`
  (`/moderation/nickname-reviews`, `admin:moderation:nickname-review`)다.
- 사전: 필터는 주소의 query이고 API가 거절할 값은 빼고 읽는다(`term-address.ts`). 글자나 숫자가 없는 말은 칸이 보내기 전에 막는다. 기본 사전의 말은 읽기만 하고 운영자가 더한 말만 고친다. 추가와 수정은 passkey 재인증을
  지나고, 수정은 읽은 `updatedAt`을 보내 다른 운영자가 먼저 고쳤으면 충돌 결과다. 저장한 뒤 모든 닉네임을 다시 검사한 결과를 한 문장으로
  보인다. 저장은 됐는데 검사가 실패했으면 그렇게 알리고 `다시 검사`를 둔다.
- 검토 목록: 열람을 남기지 않으므로 닉네임을 보이지 않고 회원 id 앞 8자만 보인다. `열기`가 목적 `NICKNAME_REVIEW`로 회원 하나(§13)를 열고, 거기서
  닉네임을 보고 `문제 없음으로 닫기`나 `임시 닉네임으로 바꾸기`(§13)를 누른다. 그사이 닉네임이 바뀌었거나 이미 닫혔으면 충돌 결과다.
- browser 뒤로 가기는 닫기 전의 목록을 되살린다. 이 tab에서 닫았거나 거절된 검토의 id를 memory에 기억해(`closed-reviews.ts`) 그 id가 열린 채
  보이면 목록만 한 번 다시 읽는다.
- 배포로 기본 사전이 바뀐 뒤에는 운영자가 `다시 검사`를 누른다.

## 15. 신고

규칙 원본은 [신고·제재 정책](../../docs/policies/incident-enforcement.md)이고, 권한·열람 감사·단계 제안·회원 알림은 [백오피스 API §15](../backoffice-api/README.md#15-신고-검토와-결정)가 한다.

- 메뉴: `사건 처리` 묶음의 `신고`(`/reports`, `admin:report:read`)다. 신고 하나(`/reports/:reportId`)는 그 아래 경로다. `검토 시작`과 결정은 `admin:report:decide`가 있을 때만 보인다.
- 목록: 상태와 위험 등급은 주소의 query이고(`report-list-address.ts`), 모르는 값이 하나라도 있으면 기본 목록을 연다. 고르지 않으면 열린 신고를 위험 등급이 높고 오래된 것부터 보인다. 회원과 신고 내용은 보이지 않는다.
- 신고 하나: 열 때마다 열람이 감사에 남는다. 그래서 검토 시작과 결정 뒤에 다시 읽지 않고 응답으로 그린다. 조치하기로 결정하면 아래 회원 기록은 결정 전 것이라고 적고 이번 조치는 제재 이력에서 보라고 안내하며, 함께 가린 글에는 가려 둔 글 표시를 단다. 보관소로 옮긴 글은 글이 있었다고 단정하지 않고, 원문은 보존 정보(§11)의 절차로만 연다고 적는다.
- 결정: 경중을 고르면 API가 준 단계 제안이 먼저 골라지고, 다른 단계를 고르면 이유 칸이 필수가 된다. API가 신고된 글을 가릴 수 없다고 답하면(신고받은 회원이 쓴 글이 아니거나 남은 글이 없음) 글 가리기를 고를 수 없다. 이용 정지와 영구정지는 확인 창과
  passkey 재인증을 지난다. 탈퇴한 회원이면 이용 제한과 알림 없이 기록만 남는다고 적는다. 서버 오류로 끝나면 입력을 그대로 두고 다시 보낼 수 있다.
  제안에 전 계정의 조치를 셌으면 그 수를 제안 아래에 적고, `admin:user:read`가 있으면 회원 하나로 가는 링크를 둔다. 센 것이 없으면 아무것도 적지 않는다.
- 접속이 끝나면 신고 내용을 화면에서 지우고 그 이유를 적는다. 규칙은 회원 하나와 같다(`useRemovedBySessionEnd`, §13).

## 16. 제재 이력

규칙 원본은 [신고·제재 정책](../../docs/policies/incident-enforcement.md) `IE-R6`~`IE-R8`이고, 판정과 회원 알림은 [백오피스 API §16](../backoffice-api/README.md#16-신고-없는-조치와-제재-이력)이 한다.

- 자리: 회원 하나(§13)의 `제재 이력` 탭이다. 탈퇴한 회원은 탭이 없어 `제재 이력 보기` 버튼으로 연다. 탭을 처음 열 때 한 번 읽고(열람 감사) 회원은 다시 읽지 않는다. 목적은 회원을 연 목적과 같다.
- 신고 없이 조치하기·취소·바꾸기·되돌리기와 탈퇴 실행은 `admin:sanction:decide`가 있을 때만 보인다. 조치 뒤에는 응답이 준 행과 단계 제안으로 이력과 회원 머리의 정지 줄을 고친다.
- 신고 없는 조치는 화면에 보이는 가장 새 조치의 id를 함께 보낸다. 그사이 이력이 바뀌었거나 같은 조치를 다시 보냈으면 API가 거절하고, 화면은 회원을 다시 열어 이력을 확인하라고 적는다.
- 닉네임 변경은 `바꿈`·`확정`·`되돌림`으로 보인다. 되돌리면 원래 닉네임으로 돌아갔는지, 회원이 새로 정했거나 다른 회원이 써서 그대로인지를 결과 문장으로 알린다.
- 탈퇴한 회원은 종류·상태·시각만 보이고 취소와 되돌리기만 할 수 있다.
- 전 계정의 제재 이력: 단계 제안에 세는 조치가 있는 전 계정이 있으면 제재 이력 아래에 카드 하나로 보인다. 계정마다 탈퇴 시각, 조치의 종류·상태·기간, 그 계정으로 가는 링크를 둔다. 제재 이력을 열 때 한 번 따로
  읽고(열람 감사), 없으면 카드가 없으며, 읽지 못하면 카드에 그 사실과 `다시 불러오기`를 둔다. 읽는 동안은
  그렇다고 적고, 다시 읽는 동안에도 카드를 둔다. 탈퇴한 회원에게도 같다.
- 이의: `admin:appeal:decide`가 있으면 조치마다 `메일 이의 적기`나 `이의 보기`(§17)가 보인다. 회원이 메일로 보낸 이의를 주소·제목(50자까지, `SC-R8`)·내용으로 접수하고, 접수한 뒤에는 응답이 준 id로 링크를 그린다.
  이의의 결정으로 생긴 조치와 탈퇴한 회원의 조치에는 둘 다 없다.
- 끝을 정하지 않은 정지는 회원 머리에 `끝을 정하지 않음, 운영자가 풀 때까지`로 보인다.
- 탈퇴 실행: 이용이 제한된 회원에게만 보인다. 학교 이메일로 온 요청만 여기서 실행하고, 회원이 메일을 보낸 주소와 이유를 적는다. 로그인해서 보낸 요청은 그 문의(§10)에서 실행한다. 사용자 API가 15분 안에 처리하므로 접수한 때를 보이고, 처리하지 못했으면 그 이유와 시즌이 끝나는 때를 보인다.
- 접속이 끝나면 회원과 함께 지워진다(§13).

## 17. 이의

규칙 원본은 [신고·제재 정책](../../docs/policies/incident-enforcement.md) `IE-R9`이고, 판정·열람 감사·회원 알림은 [백오피스 API §17](../backoffice-api/README.md#17-이의와-최종-결정)이 한다.

- 메뉴: `사건 처리` 묶음의 `이의`(`/appeals`, `admin:appeal:decide`)다. 이의 하나(`/appeals/:ticketId`)는 그 아래 경로다.
- 목록: 끝나지 않은 이의를 처리 기한이 이른 것부터 보이고, 지난 기한에는 `기한 지남`을 붙인다. 제목·글·회원은 보이지 않는다. 신고 결과에 대한 이의는 답변으로 끝내므로 문의 화면(§10)으로 간다.
- 이의 하나: 열 때마다 열람이 감사에 남는다. 그래서 결정 뒤에 다시 읽지 않고 응답으로 그린다. 주고받은 글, 이의를 신청한 조치, 결정을 한 화면에 둔다. 글 목록은 문의 화면, 조치 고르기는 제재 이력과 같은 부품이다.
- 결정: 조치가 그대로면 유지·철회·변경(가린 글과 바꾼 닉네임은 유지·철회) 가운데 고르고, 먼저 취소했거나 바꾼 조치면 그 결과로 끝내기만 한다. 회원에게 보낼 답변은 늘 필수다. 결정하면 이의가 닫혀 글을 더할 수 없으므로 어느 결정이든 확인 창을
  지난다. 제재의 철회와 변경은 passkey 재인증도 지나고, 가린 글과 바꾼 닉네임의 철회는 지나지 않는다. 닉네임을 바꾼 조치를 철회하면 닉네임이 돌아왔는지 결과에 적는다.
- 다른 처리와 겹침: 그사이 회원이 글을 썼거나 다른 운영자가 처리했으면 API가 거절한다. 화면은 저절로 다시 읽지 않고 `이의 다시 읽기`나 제목 옆 새로고침 단추를 눌렀을 때만 읽는다(BFF `read`, 열람 한 건). 그 자리에서 다시 그려 고른 결과·쓰던 이유와 답변이 남고, 읽지 못하면 화면을 그대로 두고 제목 아래에 적는다. 조치가 바뀌어 고른 결과를 더 할 수 없으면 다시 고르게 한다. 닫힌 이의에는 단추가 없다.
- 접속이 끝나면 이의 내용을 화면에서 지우고 그 이유를 적는다. 규칙은 회원 하나와 같다(`useRemovedBySessionEnd`, §13).

## 18. 회원 의견

무엇을 세고 얼마나 두는지의 원본은 [data-retention.md](../../docs/policies/data-retention.md) `DR-R28`·`DR-R31`이고, 보일 기간과 적은 수 합치기는 [백오피스 API §18](../backoffice-api/README.md#18-회원-의견)이 한다.

- 메뉴: `서비스 개선` 묶음의 `회원 의견`(`/insights/feedback`, `admin:feedback:read`)이다.
- 질문마다 카드 하나다. 고른 기간(처음에는 가장 새 기간)과 바로 앞 기간의 건수를 표로 나란히 보이고, 기간이 둘 이상이면 `기간`에서 바꾼다. 고른 기간은 화면 상태다.
- 앞 기간에 따로 보이지 않는 보기는 `합계에 포함`으로 적는다. 합친 줄이 없는 기간이면 아무도 고르지 않은 것이라 `0건`이다.
- 보일 기간이 없고 답이 들어오는 중이면 `모으는 중입니다.`, 답이 하나도 없으면 `받은 의견이 없습니다.`다.
- 설문·질문·보기의 이름은 `member-feedback-labels.ts`에 있다. 이름이 없는 code는 그대로 보여 합이 맞지 않는 일이 없다. 새 설문을 더하면 이름만 더한다.
- 직접 쓴 글: `admin:feedback:note-review`가 있는 소유자에게만 건수 카드 아래에 고른 기간의 글 카드를 둔다. page가 권한을 보고 글을 읽으므로 다른 운영자에게는 읽지도 보이지도 않는다. 기간에 글이 없으면 그렇다고 적는다.
- 글 지우기: 줄의 `지우기`가 그 글을 보이는 확인 창을 열고, 거기서 누른 뒤에만 보낸다(BFF `POST /api/member-feedback/notes/[noteId]/delete`). 끝나면 카드 위에 알리고 초점을 보내며 목록을 다시 읽는다. 그사이 이미 지워진 글도 지운 것으로 알린다.

## 19. 제품 분석과 홍보 링크

세는 규칙의 원본은 [operational-observability.md](../../docs/policies/operational-observability.md) `OO-R6`이고, 보고서의 기간과 합은 [백오피스 API §19](../backoffice-api/README.md#19-제품-분석과-홍보-링크)가 정한다.

- 메뉴: `서비스 개선` 묶음의 `제품 분석`(`/insights/metrics`)과 `홍보 링크`(`/insights/links`)이고 둘 다 `admin:metrics:read`다. 링크를 만들고 끝내는 단추는
  `admin:promotion-link:write`가 있을 때만 보인다.
- 제품 분석의 기간·캠퍼스·묶음(가입한 주, 시즌)은 URL query다. 목록 밖의 값은 처음 값으로 읽는다. 캠퍼스를 고르면 바뀌지 않는 카드와 표의 칸에 `전체 캠퍼스`라고 적는다.
- 비율은 계약의 `productMetricRate`로만 만든다. 나누는 수가 작으면 `수가 적음`, 세지 않은 기간은 `세지 않음`으로 적어 0과 구별한다. 지표의 이름과 뜻은
  `metric-text.ts` 한 곳에 있고, 계약에 지표가 늘면 이름을 적을 때까지 compile되지 않는다.
- 시즌 묶음의 `등록`은 마지막으로 센 주의 수이고, 칸마다 그 주까지 등록한 수를 함께 적는다(`50명 중 40명`). 기간의 합에서 뺀 날수는 제목 아래에 적고, 하루도 세지
  못한 기간은 0 대신 `세지 않음`이다.
- 끝난 주가 하나뿐이면 그래프 대신 수와 짧은 말을 보인다. 그래프를 그리는 법은 [디자인 지침 ⑥](./src/ui/README.md)과
  [`fe.metrics.backoffice-charts`](../../docs/architecture/decisions/fe.md#femetricsbackoffice-charts)가 갖는다.
- 홍보 링크의 주소는 저장된 행으로 매번 다시 만든다(`promotion-link-address.ts`). 운영자는 경로를 고르고 `utm_campaign`만 적으며, 나머지 이름표 둘은 경로가 정한다.
- QR은 `uqr`로 browser에서 만든다. 화면은 SVG 하나로 그리고, `그림 받기`는 같은 QR을 PNG로 저장한다. `link-qr.test.ts`는 QR 표준대로 따로 쓴 판독기
  (`src/test/read-qr.ts`)로 읽어 그 링크가 나오는지 보고, `LinksScreen.test.tsx`는 저장하는 그림에 칠한 칸을 같은 판독기로 읽는다.
