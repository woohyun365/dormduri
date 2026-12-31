# 최상위 e2e — 여러 app·DB를 잇는 흐름

이 workspace(`e2e/`)에는 여러 app과 DB를 함께 띄워야만 확인되는 흐름만 둔다. App 하나의 e2e는 그 app의 `e2e/`다
(`apps/web/e2e/`, `apps/backoffice-web/e2e/`). 배치 규칙은 [Web infra CI/test/config 기준](../docs/architecture/frontend/web-infra-ci-test-config.md#테스트-경계)이다.

## 흐름

| spec                            | 흐름                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `legal-publication.spec.ts`     | 백오피스 owner가 처리방침 새 판을 게시 요청하고 1인 자기 승인(사유·passkey 재인증) → 사용자 Web `/privacy`에 시행 예정 판과 그 판 본문. 이어서 재동의가 필요한 이용약관 중대 판을 게시·승인하고 시행일을 오늘로 옮기면 로그인한 회원이 desktop·mobile context마다 재동의 화면을 거쳐 도착 화면으로(VL-23) |
| `legal.spec.ts`                 | 사용자 API 게시본이 `/privacy`에 출처 표지 `published`로 보이고 마지막 성공본 파일로 남음, 판 목록의 적용 기간과 그 줄이 여는 판 주소, '변경 내용 보기', `/terms`의 없는 판 404                                                                                                                           |
| `landing-faq.spec.ts`           | 로그아웃한 방문자의 `/`가 API의 게시된 랜딩 질문을 순서대로 보이고, 펼치면 답이 보이며, FAQ 절이 있는 화면에도 JSON-LD가 없음                                                                                                                                                                             |
| `auth-session.spec.ts`          | remember-off browser-session cookie, access 만료 뒤 renewal rotation, logout 뒤 unauthenticated 수렴                                                                                                                                                                                                      |
| `main-home.spec.ts`             | `/login` UI 입력 → session cookie → 도착 화면 `/account` handoff와 seed한 Home dashboard 상태                                                                                                                                                                                                             |
| `main-roommate.spec.ts`         | Roommate 조건 필터 query가 실제 BFF·API 요청으로 감                                                                                                                                                                                                                                                       |
| `main-routes.spec.ts`           | `/main` 다섯 목적지의 deep link·새로고침·뒤로가기, 로그아웃 뒤 닫힘                                                                                                                                                                                                                                       |
| `auth-signup.spec.ts`           | 학교 이메일 code·필수 동의·로그인 정보·학적 정보로 가입하면 계정과 첫 session이 생김(VS-01), 다시 받은 code만 통과하고 앞 code는 틀림(VS-06)                                                                                                                                                              |
| `auth-login.spec.ts`            | 로그인 유지의 7일 renewal cookie와 browser를 다시 연 뒤 로그인 상태(VL-10), 보호 화면은 로그인 뒤 그 화면으로·밖 주소 `next`는 도착 화면으로(VL-21)                                                                                                                                                       |
| `entry-source.spec.ts`          | 처리방침에 행이 없으면 경로 cookie가 없음, 행이 있으면 방문·가입 화면·학교 이메일 인증을 한 번씩 세고 가입 경로가 남으며 가입 뒤 cookie가 없음, 신호가 느리다가 실패해도 가입이 끝남. 처리방침 행은 끝날 때 되돌림                                                                                        |
| `auth-password-reset.spec.ts`   | 재설정 뒤 새 비밀번호만 로그인(VP-01), 재설정이 모든 기기 session을 끝내고 어느 기기도 로그인시키지 않음(VP-11)                                                                                                                                                                                           |
| `auth-account-security.spec.ts` | 비밀번호 변경이 이 기기는 유지·다른 기기는 로그아웃·알림 메일(VP-16), 기기 목록에서 다른 기기 로그아웃(VL-19), 다른 기기 모두 로그아웃(VL-33)                                                                                                                                                             |

`setup/main-home-auth.setup.ts`가 Home seed 사용자로 로그인한 상태를 `playwright/.auth/`에 남기고(git에 올리지 않음), 사용자
흐름 열은 Chromium desktop·mobile project에서 돈다. `entry-source.spec.ts`는 처리방침 행을 잠시 바꾸므로 desktop에서만 돈다. 게시 journey는 그 둘이 끝난 뒤 desktop 하나에서 돈다. 새 판을 게시하면
`legal.spec.ts`가 보는 처리방침 판 목록과 새 판 공지가 바뀌고, 재동의가 필요한 이용약관 판은 다른 spec의 로그인을 재동의 화면으로
보내기 때문이다. 백오피스 owner 등록 code는 run마다 하나라 게시 journey 둘은 한 파일에서 `beforeAll`로 등록한 owner를 함께 쓰고
순서대로 retry 없이 돈다(retry는 이미 쓴 code로 다시 등록하게 된다). 재동의 회원은 판을 시행하기 전에 device context마다 하나씩
만든다(한 회원이 동의하면 그 판에 동의 기록이 남는다).

Auth spec 넷(`auth-*.spec.ts`)은 seed 사용자 storage state를 쓰지 않고 로그아웃한 browser에서 시작하며, retry 없이 돈다. 여정마다
새 회원을 쓴다. 화면으로 code를 확인하는 가입·재설정 여정은 화면에서 가입·요청하고, 다른 여정의 회원은 `support/auth-accounts.ts`가
run schema에 seed와 같은 행으로 만든다(비밀번호 hash는 seed 사용자 행에서 복사, code 확인 route의 IP당 제한을 피함). 인증 code와
비밀번호 변경 알림은 사용자 API의 stub 메일 줄에서 읽는다(`support/stub-mail.ts`, 요청 직전 log 위치 뒤의 같은 용도 새 줄). Stub 줄은
mail dispatcher가 새 code를 활성화하고 앞 code를 끝내는 수락 기록보다 먼저 써지므로, code는 run의 가장 새 code 메일이 `ACCEPTED`로
기록된 뒤에 넘긴다(줄을 보자마자 확인하면 앞 code가 아직 통과할 수 있음). Code 확인 직전에는 API log에서 같은 확인 route의 1분 요청
수를 세어 한도(5)에 닿으면 창이 빌 때까지 기다리고 그만큼 test 시간을 늘린다. 전체 실행은 desktop·mobile 확인이 1분 넘게 떨어져 기다리지
않고, 가입 spec 하나만 두 project로 돌리면 1분 안에 여섯 번 확인해 기다린다.

### 운영 기초 여정(`ops/`)

회원과 운영자가 함께 나오는 운영 기능의 여정은 `ops/`에 둔다. 게시 journey 뒤에 세 project로 돈다. `ops-setup`
(`ops/operators.setup.ts`)이 백오피스 역할마다 운영자를 하나씩 만들고, `ops-journey-chromium`이 `ops/*.spec.ts`를 desktop에서 돌린다.
모든 회원의 도착 화면에 창을 띄우는 `notices.spec.ts`는 그 뒤 `ops-notices-chromium`이 돌린다. 두 여정 project는 통과한 여정의 영상과 trace도 남긴다.
Spec은 파일 이름 차례로 돈다. `support-faq.spec.ts`는 실시간 접속을 만들지 않고 오래 걸려, 접속이 한때에 몰리지 않게 공지 여정 바로 앞에 오는 이름이다.

| spec                              | 흐름                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ops/realtime-connection.spec.ts` | 로그인한 회원의 탭이 Web에서 받은 ticket으로 사용자 API의 알림 연결에 붙고, 다른 탭에서 로그아웃하면 server가 `SESSION_ENDED`를 알리고 끊음                                                                                                                                           |
| `ops/operator-login.spec.ts`      | 역할이 다른 seed 운영자 둘이 비밀번호와 passkey로 백오피스에 로그인하고, 하나는 새 browser에서 다시 로그인                                                                                                                                                                            |
| `ops/member-support.spec.ts`      | 회원이 사용자 Web에서 겪은 일을 문의 담당 운영자가 백오피스에서 보고 조치함: 학교 메일·닉네임으로 찾기와 조회 감사, 재설정 code의 요청·메일 결과·제한(code와 주소는 안 보임), 틀린 비밀번호로 잠긴 로그인과 남은 시간, 모든 접속 끝내기 뒤 두 기기가 로그인 화면으로 가고 다시 로그인 |
| `ops/inquiry.spec.ts`             | 회원이 문의를 쓰고 운영자가 답하면 열어 둔 알림함이 새로 고침 없이 답변 알림을 보이고, 눌러 답변을 읽으면 안 읽은 수가 줄며, 연결이 끊긴 동안의 둘째 답변도 다시 연결된 뒤 보임. 열어 둔 상세에서 글을 쓰는 사이 온 셋째 답변이 그 자리에 보이고 쓰던 글과 초점이 남음                |
| `ops/report-and-appeal.spec.ts`   | 회원의 신고를 운영자가 경고로 결정하면 두 회원이 저마다 자기 알림에서 결과를 봄. 신고인에게는 조치 이름이, 경고받은 회원에게는 신고인과 신고 글이 보이지 않음. 경고받은 회원의 이의를 운영자가 유지로 끝내면 알림을 눌러 결정과 답변을 읽음                                           |
| `ops/restricted-member.spec.ts`   | 정지된 회원은 메인·알림함·설정으로 들어가도 정지 안내로 오고, 이의가 받아들여지면 다시 로그인하지 않고 메인을 씀. 탈퇴 요청은 비밀번호를 적어야 보내지고 운영자가 그 문의에서 실행함. 메일로 온 영구정지 이의의 결과도 회원 화면에 보임                                               |
| `ops/support-entry.spec.ts`       | 로그인 전후 주요 화면에서 고객센터와 공개 연락처로 감                                                                                                                                                                                                                                 |
| `ops/support-faq.spec.ts`         | 운영자가 올리고 고친 FAQ의 답이 고객센터와 랜딩에 보임                                                                                                                                                                                                                                |
| `ops/notices.spec.ts`             | 운영자가 passkey 재인증 뒤 게시한 중요 공지가 도착 화면에 창으로 뜨고 닫는 방법마다 정한 대로 기억되며, 점검 예고가 띠·상세·목록에 시각과 함께 보이고, 내리면 사라짐                                                                                                                  |

- 운영자: 게시 journey의 자기 승인은 승인자가 한 명일 때만 되므로 운영자는 그 뒤에 만든다. `ops-setup`은 run schema의 활성 운영자를
  비활성으로 바꾸고, 운영 명령 `bootstrap-owner`로 새 등록 code를 받아 백오피스 e2e의 `createOperators`를 부른다. 이메일이 유일해야 해서
  retry하지 않는다. 만든 운영자는 run의 임시 디렉터리에 파일(0600)로 넘기고 global setup의 teardown이 지운다.
- 로그인: `loginOperator`(`support/ops-operators.ts`)가 page마다 새 virtual authenticator에 그 운영자의 passkey를 넣는다. counter는 DB에 저장된
  값으로 시작한다(더 낮으면 복제된 passkey로 보고 거절된다). 백오피스가 로그인을 잠시 받지 않는다고 답하면 기다렸다 다시 하고, 다른
  이유의 거절은 그대로 실패한다.
- 회원: `createOpsMember`(`support/ops-members.ts`)가 지금 재동의를 묻는 판에 동의한 회원을 만든다. 게시 journey가 남긴 이용약관 판 때문에
  동의 기록이 없는 회원은 로그인하면 재동의 화면으로 가고 ticket도 받지 못한다. Seed 사용자에게는 `agreeToReconsentVersions`만 부른다.
- 신고와 제재: `support/ops-sanctions.ts`가 신고할 두 회원을 seed 회원의 시즌에 등록하고, 신고는 메인의 신고 창을 거치지 않고
  회원 page 안의 BFF 요청으로 만든다. 정지와 영구정지는 DB에 쓰지 않고 운영자 화면의 조치로 만들어, 조치 고지와 제한된 session이 운영과
  같은 길로 생긴다.
- 녹화: `support/ops-recording.ts`의 `test`를 쓰고 사람마다 `openRecordedContext(이름)`으로 context를 연다. Playwright의 `video` 설정은 `page`
  fixture의 context만 녹화한다. 영상은 `<이름>-<page 순서>.webm`이다.

## 한 번의 실행이 띄우는 것

| 무엇         | port             | 띄우는 곳                                                                   |
| ------------ | ---------------- | --------------------------------------------------------------------------- |
| 사용자 Web   | `127.0.0.1:3000` | Playwright `webServer`(`apps/web` dev server, 마지막 성공본 디렉터리 포함)  |
| 백오피스 Web | `localhost:4300` | Playwright `webServer`(`apps/backoffice-web` production build, 고정 origin) |
| 사용자 API   | `127.0.0.1:4000` | `global-setup.ts`(`apps/api` dev server)                                    |
| 백오피스 API | `127.0.0.1:4311` | `global-setup.ts`(`apps/backoffice-api` production build)                   |

- DB는 run마다 일회용 schema 하나다. Global setup이 백오피스 e2e harness(`apps/backoffice-web/e2e/support/database.ts`)로 운영과
  같은 role bootstrap·migration·grant 표를 적용하고, 사용자 API seed(`apps/api/prisma/seed.js`)를 그 schema owner로 넣는다. 사용자
  API는 schema owner로, 백오피스 API는 `dormduri_backoffice`로 같은 schema를 본다. 끝나면 API 둘을 멈추고 schema를 지운다.
  개발 DB의 data(schema `public`의 표)는 바꾸지 않는다. Role bootstrap은 백오피스 e2e와 같이 admin DB에 운영 role(없을 때만
  만듦)과 그 local login 비밀번호, `public` schema·database의 기본 권한을 운영 bootstrap과 같게 맞춘다. 백오피스 API는 운영
  grant가 적용된 DB만 보고, 게시 journey가 남긴 판은 다음 run의 판 목록을 바꾸므로 run마다 schema를 새로 만든다(옮기기 전 Web
  full-stack config는 개발 DB에 `db:push`·`db:seed`했다).
- 두 API는 저장된 주소의 HMAC key(`AUTH_PERSISTENCE_HMAC_*`)를 운영처럼 함께 쓴다. Global setup이 run마다 만들어 두 API의 env로만 넘긴다.
- 사용자 API의 출력은 terminal과 함께 run마다 만드는 임시 디렉터리의 log 파일에도 쓴다. Global setup이 그 경로를
  `AUTH_E2E_STUB_MAIL_LOG`로 test worker에 넘기고 끝나면 지운다. 사용자 API는 Auth spec이 한 IP에서 여러 번 로그인하므로
  `AUTH_LOGIN_BURST_LIMIT`를 넓혀 띄운다.
- 네 port 가운데 하나라도 다른 server가 쓰고 있으면 시작하지 않는다(그 server가 이 run 대신 답하지 않게). 백오피스 e2e와 같은
  port를 쓰므로 둘은 하나씩 돌린다.
- Admin DB URL은 `DORMDURI_BACKOFFICE_E2E_ADMIN_DATABASE_URL`, 없으면 `DATABASE_URL`, 없으면 local `dormduri` DB다. loopback이
  아니면 `DORMDURI_BACKOFFICE_E2E_DISPOSABLE_DATABASE=yes`가 있어야 돈다(백오피스 e2e와 같음).

## 실행

```sh
pnpm db:up
pnpm shared:build
pnpm backoffice-api:prepare && pnpm backoffice-api:build:prepared
pnpm backoffice-web:build:prepared
pnpm --dir e2e exec playwright install chromium
pnpm e2e:test
```

- 한 spec만: `pnpm --dir e2e exec playwright test main-home.spec.ts --project=desktop-chromium`.
- 게시 journey만: `pnpm --dir e2e exec playwright test --project=cross-app-chromium --no-deps`. Run마다 schema를 새로 seed하므로
  앞 spec 없이 돈다. 전체 실행에서는 앞 project의 test 하나가 실패하면 journey가 돌지 않는다(`dependencies`).
- 운영 기초 여정만: `pnpm --dir e2e exec playwright test --project=ops-setup --project=ops-journey-chromium --project=ops-notices-chromium --no-deps`.
  `ops-setup`이 먼저 돈다. 사용자 API가 공개 FAQ와 공지를 30초 동안 다시 쓰므로 두 여정은 바뀐 답이 보일 때까지 기다린다. 영상과
  trace는 `e2e/test-results-ops/<여정>/`에 남고, trace는
  `pnpm --dir e2e exec playwright show-trace <trace.zip>`으로 연다. Sentry 전송을 켜는 `NEXT_PUBLIC_SENTRY_*` 값이 local env에 있으면
  Web이 연결을 자기 origin과 Sentry로 좁혀 4000 port의 실시간 연결이 막히므로, 그 값 없이 돌린다.
- 정적 검사 `pnpm e2e:lint`·`pnpm e2e:typecheck`는 Legal·profile·account library(`@repo/legal-*`·`@repo/profile-*`·
  `@repo/account-contract`)와 `@repo/shared` build를 먼저 하고(type이 build 결과에서 옴), root `pnpm lint`·
  `pnpm typecheck`·`pnpm check`에도 든다.
- Web dev server를 띄운 뒤 `apps/web/next-env.d.ts`가 `.next/dev/types`로 바뀔 수 있다. 이 generated drift는 commit하지 않고
  원복한다.

## CI 실행

- CI에서는 `ci.yml`의 profile job이 plan이 고른 target만 돌린다(`docs/development/ci/ci-surface-ownership.md`). Browser 실행 `ci:test`는 행
  둘이 나눠 돈다. `e2e` 행이 정적 검사와 회원 흐름(`setup`·`desktop-chromium`·`mobile-chromium`)을, `e2e-operations` 행이 게시와 운영
  여정(`cross-app-chromium`·`ops-setup`·`ops-journey-chromium`·`ops-notices-chromium`)을 돌고, 한 행 안의 순서는 로컬과 같다. 조각의 project
  목록은 `playwright.config.ts`의 `E2E_PARTS`이고 행이 `DORMDURI_E2E_PART`로 조각을 고른다. 이 변수가 없으면 전부 돈다. 새 project는 조각
  하나에 넣어야 하고, 빠지거나 겹치면 config가 멈춘다. Playwright `--shard`는 쓰지 않는다. project가 `dependencies` 사슬로
  이어져 첫 shard가 test를 모두 고르고 나머지 shard는 하나도 고르지 않는다. 이 workspace의
  파일이나 app 넷의 production input을 바꾼 pull request에서 Nx task 단위 affected가 e2e target을 고르고, lockfile 변경은 project
  단위 affected가 이 project를 고르면 e2e target 전부를 더한다. e2e가 읽는 production input 밖의 project code(test 파일, 도구
  script)만 바꾼 PR은 project graph 방향 검사 `ci:graph-boundary`만 골라 `e2e` 행이 static profile job에서 그 검사만 돈다. project 설정
  (`package.json`·`project.json`)을 바꾼 PR도 `ci:graph-boundary`를 고른다. Dockerfile workspace 검사는 app마다 image target `ci:image`(그 app 행)가
  한다. browser profile 행의 순서는 위 실행 절과 같다. Postgres service(loopback `5432`, admin
  DB URL은 `DATABASE_URL`)에 public schema migration, `pnpm backoffice-api:prepare`, Chromium 설치 뒤 target(`ci:lint`·
  `ci:typecheck`, project graph 방향 검사 `ci:graph-boundary`, `ci:test`)을
  Nx task로 돌린다. `ci:test`는 백오피스 API·Web production build(`ci:build`)에 의존해 Nx가 먼저 돌린다. 사용자 API·Web은
  local과 같이 dev server로 뜬다.
- CI에서는 config의 `globalTimeout`이 run 전체 상한이다. 상한에 걸린 run도 실패로 끝나 job이 `playwright-report`와
  `test-results`를 artifact로 올린다(실패 때만, 7일). Job `timeout-minutes`는 준비 단계를 더한 바깥 상한으로 그보다 크다.
- 운영 기초 여정의 `test-results-ops`는 통과한 run에서도 `e2e-operations-ops-journey-recordings` artifact로 올린다(7일). Job이 성공했는데 그
  디렉터리가 비었으면 업로드 단계가 실패한다. 여기에는 run마다 새로 만들고 버리는 계정의 메일 주소·비밀번호·session·ticket·passkey 개인
  키가 그대로 남는다. DB schema와 함께 지워져 밖에서 쓸 수 없는 값뿐이므로, 이 여정에는 실제 계정과 운영 값을 넣지 않는다.
- 어떤 project도 이 workspace에 의존하지 않는다는 방향은 `scripts/ci/lanes/project-graph-boundary.mjs`가 Nx graph로 검사한다.

## Seed 사용자와 Home mode

| 시나리오                                | email                               | password   |
| --------------------------------------- | ----------------------------------- | ---------- |
| Home dashboard 기준 사용자              | `home-e2e-viewer@kangwon.ac.kr`     | `1q2w3e4r` |
| 과거 시즌 등록 이력만 있는 사용자       | `home-e2e-history@kangwon.ac.kr`    | `1q2w3e4r` |
| 시즌 오픈 수동 검증 후보                | `home-e2e-open@kangwon.ac.kr`       | `1q2w3e4r` |
| 시즌 마감 정리 수동 검증 후보           | `home-e2e-postmatch@kangwon.ac.kr`  | `1q2w3e4r` |
| season profile complete + 기숙사 미선택 | `home-e2e-incomplete@kangwon.ac.kr` | `1q2w3e4r` |
| 비운영 캠퍼스 fail-closed               | `test-samcheok-m@kangwon.ac.kr`     | `1q2w3e4r` |

- `home-e2e-viewer`는 현재 시즌 matching window, 다산관 배정, active match, 받은 pending request, unread chat count를 함께
  검증하도록 seed된다. `HOME_E2E_SEED_MODE`는 `current-matching`, `future-preview`, `season-open`, `post-match`를 지원한다.
- Seed mode 전환과 test 전용 `AuthSession`은 `support/home-e2e-seed.ts`가 run의 schema(`HOME_E2E_DATABASE_URL`, global setup이
  정함)에 직접 쓴다. 로그인 rate-limit과 분리하고, 직접 로그인 smoke를 뺀 case는 test 전용 session cookie를 쓴다. spec 끝에
  `current-matching`으로 되돌린다.
- `/login` UI locator는 desktop help panel 문구와 label이 겹치지 않게 `getByRole('textbox', { name: '이메일' })`처럼 role·name으로
  고정한다.
- 이 config는 사용자 Web dev server를 띄우므로 seed session cookie는 development 이름이다. spec이 읽는
  `HOME_E2E_WEB_RUNTIME_MODE=production`은 production Web runtime에 cookie를 넣는 harness를 위한 값이고, 이 config는 그 runtime을
  띄우지 않는다. Playwright·seed process의 `NODE_ENV`를 production server cookie 이름의 대리값으로 쓰지 않는다.

## 이 workspace에 두는 흐름의 규칙

- 여러 app·DB를 잇는 흐름만 둔다. 한 app과 가짜 upstream으로 확인되는 흐름은 그 app의 e2e다.
- App code는 `tsconfig.json` `paths`가 가리키는 것만 import한다: 사용자 Web의 상수·설정 module(그 module 안 import가 상대
  경로이거나 e2e `ci:prepare`가 build하는 workspace package인 것)과 백오피스 e2e support. 화면 부품·server code는 import하지 않는다(ESLint가 app 안 상대 경로와 Web `@/` alias를
  정적·동적 import 모두 막는다). 새 module이 필요하면 `paths`에 한 줄을 더한다. target inputs 대조 test가 그 `paths`를 읽으므로
  그 변경은 repository policy 행도 고른다.
- 사용자 Web 새 화면 계층의 문구는 그 기능의 content 상수(`model/*Copy.ts`)에서 import한다. 문구 상수가 없는 화면(지금 백오피스
  Web)은 role과 화면에 보이는 이름 글자로 찾는다.
- App의 e2e는 이 workspace를 import하지 않는다(이 workspace가 백오피스 e2e support를 쓰는 방향만 있다). Lint는 아직 막지 않고,
  CI의 project graph 방향 검사가 막는다.
- DB에 남는 것이 다른 spec의 기대를 바꾸는 흐름은 project `dependencies`로 그 spec 뒤에 둔다.
