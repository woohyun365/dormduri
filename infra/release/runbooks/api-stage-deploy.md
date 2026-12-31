# API 단계 배포

API 단계(user host에 API 묶음 `api`·`migrate` one-off·관측 service 다섯과 관측 설정 image를 더한 단계)의 배포·재배포·rollback·API 내림 절차다. 실행은 GitHub
Actions workflow [`api-cd.yml`](../../../.github/workflows/api-cd.yml)이 하고, host에서 할 일은 SSM Command document
`dormduri-api-deploy`([API 배포 명령](../../user-host/README.md#api-배포-명령ssm-document))가 정한다. 신뢰 구조(승인 뒤 배포 전용
job, OIDC 단기 role, provenance, mask, 단계 기록)는 [Web 단계 배포](./web-stage-deploy.md)와 같고, 이 문서는 다른 점과 API·DB
고유 절차를 적는다. DB 단계 순서와 실패 처리는 [DB operator scripts](../../database/README.md#release-order)가, API·DB 되돌림 판단은
[API incident rollback decision guide](./release-rollback.md)가, 단계 기록 형식은
[단계 배포 기록](./production-release-evidence.md#단계-배포-기록)이 소유한다.

공개 저장소라 log·run 요약·Release·이슈·노트에 AWS account ID(registry host·ARN·role unique ID 포함), IP, node·instance ID,
email, secret 값, DB 연결 문자열을 쓰지 않는다([식별자 규칙](../../README.md#식별자-규칙)). 그런 값이 필요한
자리는 "Owner console"로 적는다. 이 workflow는 Secrets Manager와 운영 DB에 닿지 않는다(build job의 PostgreSQL service는 Prisma 생성에만 쓰는 일회용 DB다). secret은 host가 host role로 꺼내고 migrate는
host의 one-off container가 한다.

## Workflow 구성

| Job                  | 실행 조건                                                                                         | 권한·principal                                                                        | 하는 일                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`              | 상위 배포 workflow가 build 경로로 부름(`main` push에서 API 배포 입력 경로가 바뀜, 또는 강제 배포) | `id-token: write`, API publish role(repository secret)                                | 일회용 PostgreSQL service에 migration을 적용하고 격리 container(API Dockerfile의 `NODE_IMAGE`, workspace가 아닌 설치 입력 사본과 일회용 DB URL만 받고 runner 환경변수는 받지 않음)에서 Prisma client·TypedSQL을 생성해 생성본만 workspace로 복사한 뒤, `apps/api/docker/Dockerfile`의 `runtime`·`migrate` target과 관측 설정 image(`infra/observability/Dockerfile`)를 SBOM과 함께 OCI layout으로 build, image filesystem secret scan, 배포 판정(runtime이 serving 기록과 같으면 publish role·push 없이 끝남), digest 그대로 ECR `dormduri/api`·`dormduri/api-migrate`·`dormduri/observability-config`에 push. `runtime` build 인자는 `SENTRY_RELEASE`(commit SHA) 하나다(API manifest는 `packages` 종류라 판정에 들지 않음). 배포 판정이 배포면 같은 builder·같은 build 인자로 `source-maps` target을 꺼내고 `.map`이 있으면 보존 1일 workflow artifact `api-source-maps`로 둔다 |
| `upload-source-maps` | `main`에서 build 성공, 배포 판정 배포, 내보낸 source map 있음                                     | `contents: read`만, environment `sentry-upload`(승인자 없음, `main`만), AWS role 없음 | build job이 남긴 `api-source-maps` artifact를 받아 lockfile의 `@sentry/cli` 판(integrity 대조)으로 project `SENTRY_API_PROJECT`의 Sentry release(commit SHA)에 올린다. Token이 없으면 올리지 않고 성공한다. deploy·tag·record는 이 job을 기다리지 않아 업로드 실패가 배포를 막지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `deploy`             | build 성공과 배포 판정 배포, 또는 `main`의 dispatch. `production-api` 승인                        | `id-token: write`·`attestations: write`, API deploy role(environment secret)          | 더 새 변경 확인, provenance 생성(build 경로만)·검증, SBOM 확인, 배포 기록으로 직전 묶음 계산, document 해시 대조, SendCommand, 외부 smoke, 실패 시 rollback 또는 API 내림                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `tag`                | deploy 성공, 동작이 `maintenance`가 아님                                                          | `id-token: write`, API publish role                                                   | 배포한 묶음에 `deploy-<UTC YYYYMMDD>T<HHmm>-<run>`(build 경로는 `b<상위 workflow run>`) image tag를 더한다(ECR lifecycle의 최근 배포 보존)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `record`             | deploy 성공(tag 결과와 상관없이)                                                                  | `contents: write`                                                                     | 단계 기록(실행 경로·runtime manifest 줄 포함)을 만들어 공개 기록 scanner로 검사한 뒤 run 요약과 Release `deploy-api-<UTC YYYYMMDD>-<run>`(build 경로는 `b<상위 workflow run>`) 본문에 쓴다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

- Workflow 최상위 권한은 `contents: read`이고 write는 위 job에만 있다(`scripts/ci/contracts/github-workflow-trust.test.mjs`).
  Workflow 글의 신뢰 경계는 `infra/user-host/scripts/api-cd-contract.test.mjs`가 고정한다. CD 셋의 공통 단계(role assume·registry
  login, OCI build·scan·push, provenance·SBOM 확인, document hash, host 명령·외부 smoke·되돌림, deploy tag, 단계 기록)는
  composite action `.github/actions/cd-*`가 원본이고 deploy job 안에서 돌아 OIDC claim·attestation signer는 이 workflow 그대로다.
  계약 test는 그 action까지 펼친 글(`infra/user-host/scripts/cd-workflow-text.mjs`)을 본다.
- API role은 Web role과 나뉜다. Publish role은 세 API repository만 push·retag하고, deploy role은 environment `production-api`에서만
  `dormduri-api-deploy` document를 배포 대상 tag의 node에 보낸다. 어느 role도 secret을 읽지 않는다(정책 원본
  [`infra/aws/iam/`](../../aws/iam/)).
- API 배포 입력 경로(배포 계획 `infra/release/scripts/deploy-plan.mjs`의 api 목록)는 API Dockerfile이 복사하는 경로(`apps/api/**`, `packages/database/**`,
  `packages/legal/contract/**`, `packages/legal/util/**`, `packages/profile/contract/**`, `packages/profile/util/**`,
  `packages/account/contract/**`, `packages/account/data-access/**`, `packages/notifications/contract/**`, `packages/notifications/data-access/**`, `packages/product-metrics/contract/**`, `packages/retention/data-access/**`,
  `packages/safety/contract/**`, `packages/safety/util/**`, `packages/shared/**`, `packages/support/data-access/**`, `packages/moderation/data-access/**`, `packages/moderation/util/**`,
  `packages/tsconfig/**`,
  `packages/eslint-config/package.json`, root lockfile·workspace 파일,
  `apps/api/docker/**`, `infra/database/*.sh`·`infra/database/README.md`), `.dockerignore`, 관측 설정 image가 복사하는 운영 관측 설정(`infra/observability/Dockerfile`
  `COPY` 원본, local compose·예시·README는 빠짐), API 묶음 조각·document 원본(`infra/user-host/api/compose.yml`·`infra/user-host/api/ssm/**`), 두 document가 같이 담는
  `infra/user-host/ssm/lib.sh`와 이 workflow·그것이 부르는 CD 공통 단계 action(`.github/actions/cd-*`)·상위 배포 workflow다. 공유
  package·lockfile·`.dockerignore`·`lib.sh`·CD 공통 단계 action을 바꾼 merge는 상위 배포 workflow가 `api-cd`와 `web-cd`를 둘 다
  부른다(lockfile만 바뀌었으면 runtime이 같은 쪽은 배포 판정이 건너뛴다,
  [상위 배포 workflow](./production-release-readiness.md#상위-배포-workflow)).
- Run log와 run 요약은 7일 뒤 지워진다. 남길 것(멈춘 실행의 멈춘 조건·복구 결과, host `RESULT=` 줄, 첫 실행의 공개 기록 검사
  결과)은 7일 안에 그 단계 이슈 댓글로 옮긴다. 단계 기록은 Release 본문이라 보존 기간과 상관없다.

## Host가 하는 일

`deploy`는 lock → Web 기록 확인 → 설치 도구 대조 → [끊긴 배포 정리](#api를-바꾸는-순서) → image 받기 → secret 꺼내기·설치(0400 파일) →
메일 설정 확인(새 API image의 one-off, 아래) → Auth 단계 판정 → migrate image one-off `migrate`·`reference`·`grant`·`smoke`·`outbox` → [API 바꾸기](#api를-바꾸는-순서) →
`current` 갱신 → 옛 API 정지 → 관측 단계(설정 image 펼치기, 관측 secret 파일 쓰기, upstream 관측 image 받기,
관측 다섯 다시 만들기)다. 관측 단계의 network 호출은 step 상한(900초)보다 60초 이른 840초 안에 끝나게 끊는다.
결과는 command 출력의 `RESULT=` 줄이고 성공한 `deploy`는 migrate 시작 시각 `migrateStarted=<UTC>`를 함께 쓴다. 관측 단계는
fail-open이라 그 실패가 exit code와 `RESULT`를 바꾸지 않는다. 대신 성공한 `deploy`·`rollback`의 `RESULT` 줄에 있는
`observability=ok|failed|kept`가 관측 결과다(`kept`는 판 조각이 없는 옛 관측 설정 image의 묶음이라 관측 container를 그대로 둔
경우) ([운영 관측 runbook](../../observability/runbooks/production-stack.md#배포rollback과-fail-open)). `maintenance`는 관측 stack을
건드리지 않는다.

| 결과                                                                                                                                | 뜻                                                                                                                                   | host 상태                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| exit 0 `RESULT=succeeded`                                                                                                           | 끝까지 통과                                                                                                                          | `deploy`: 새 묶음이 `current`, 이전 묶음이 `previous`. `rollback`: 직전 묶음이 `current`, `previous`는 비움. `maintenance`: API를 내림 |
| exit 2 `RESULT=failed reason=web-record-legacy`·`web-maintenance`·`web-record`                                                      | Web 기록이 옛 형식이거나 Web이 점검 mode이거나 Web 기록을 읽지 못해 secret을 꺼내기 전에 멈춤                                        | 바뀌지 않음                                                                                                                            |
| exit 2 `RESULT=failed reason=host-tools`                                                                                            | host에 깔린 secret 설치 도구가 없거나 이 document와 다른 판이라 secret을 꺼내기 전에 멈춤([Host 도구 document](#host-도구-document)) | 바뀌지 않음                                                                                                                            |
| exit 2 `RESULT=rejected`(입력), `reason=no-previous`·`previous-mismatch`·`no-current`·`api-record`(상태)                            | 입력이나 host 기록 상태가 맞지 않아 거부                                                                                             | 바뀌지 않음                                                                                                                            |
| exit 2 `RESULT=failed reason=signup-gate-missing`(`rollback`)                                                                       | 지금 묶음에 가입 판정(`AUTH_SIGNUP_MODE`)이 있고 직전 묶음에 없어 되돌리지 않음                                                      | 바뀌지 않음. CD의 외부 smoke 실패 되돌림이면 이어서 API를 내림                                                                         |
| exit 75 `RESULT=locked`                                                                                                             | 다른 배포(Web 포함)가 host lock을 잡음                                                                                               | 바뀌지 않음                                                                                                                            |
| exit 1 `reason=migrate`·`reference`·`grant`·`smoke`·`outbox`·`secret-fetch`·`secret-invalid`·`migration-secret`·`pull`·`api-record` | rollout 전 실패                                                                                                                      | 이전 API가 계속 돈다. migrate 실패면 부분 적용을 가정한다                                                                              |
| exit 1 `reason=mail-config`·`auth-stage`                                                                                            | rollout 전 실패(메일 설정 확인 실패, 또는 host ingress가 Auth 경로에 응답하지 않음). migrate 전이라 DB는 바뀌지 않음                 | 이전 API가 계속 돈다                                                                                                                   |
| exit 1 `reason=rolled-back-to-current`(`deploy`)                                                                                    | 새 API가 readiness·확인·작업 넘기기·host 안 smoke에서 실패                                                                           | `order=rolling`: 옛 API가 끊김 없이 계속 돎. `order=stop-first`: 지금 묶음을 다시 띄움                                                 |
| exit 1 `reason=rollback-failed-kept-current`(`rollback`)                                                                            | 직전 묶음이 위와 같은 자리에서 실패                                                                                                  | 위와 같음. 기록은 그대로                                                                                                               |
| exit 1 `reason=ingress-route`                                                                                                       | ingress가 보낼 곳을 확인하지 못함. 실패한 `ROLLOUT step` 줄이 자리이고, `ROLLOUT` 줄이 없으면 맨 앞의 끊긴 배포 정리에서 멈춘 것     | 떠 있던 API를 지우지 않음. `switch-back`에서 실패하면 API 둘이 남고 새 API가 요청을 받고 있을 수 있음([실패 대응](#실패-대응))         |
| exit 1 `reason=entered-maintenance`                                                                                                 | 옛 순서(`order=stop-first`)에서 새 묶음(또는 rollback 대상)이 실패했고 지금 묶음이 없거나 다시 띄우지 못함                           | API를 내림(공개 법적 문서는 Web의 마지막 성공본)                                                                                       |
| `RESULT` 줄 없음(command `TimedOut`·`Cancelled` 등)                                                                                 | document가 step 상한 안에 끝나지 못하고 끊김                                                                                         | 알 수 없음. [실패 대응](#실패-대응)의 결과 줄 없는 command                                                                             |

### API를 바꾸는 순서

`deploy`와 `rollback`은 요청을 끊지 않고 API를 바꾼다(`order=rolling`). 새 API를 옛 API 옆에 띄우고, 받을 준비를 확인한 뒤
ingress가 보낼 곳만 바꾼다. SSM 출력에 단계마다 `ROLLOUT step=<이름> ok|failed` 줄이 나온다.

| 차례 | `step`                     | 하는 일                                                                                                                                                                                                |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | `pin-current`              | ingress가 보낼 곳을 지금 API container 이름으로 고정하고 확인 listener의 답으로 확인한다                                                                                                               |
| 2    | `start`                    | 새 API container를 옆에 띄우고 readiness(`/health/ready`)를 기다린다                                                                                                                                   |
| 3    | `direct-smoke`             | ingress container에서 새 API로 직접 공개 열람 응답을 본다                                                                                                                                              |
| 4    | `hand-over`                | 옛 API가 도는 정리 작업·메일·알림 발송을 끝내고 [작업 잠금](../../../apps/api/src/platform/background-jobs/README.md#작업-잠금)을 넘긴다. 옛 API는 요청을 계속 받는다                                  |
| 5    | `switch`                   | 보낼 곳을 새 API 이름으로 바꾼다. 새 요청은 이때부터 새 API가 받고, 열린 실시간 연결은 옛 API에 남는다                                                                                                 |
| 6    | `host-smoke`               | private listener를 거친 공개 열람 응답과 `/internal/metrics` 닫힘을 본다. 통과하면 `current`를 바꾼다                                                                                                  |
| 7    | `retire-old`               | 35초(private listener 요청 상한 30초를 덮음) 뒤 옛 API를 멈추고 지운다. 열린 실시간 연결은 이때 한 번 끊기고 브라우저가 새 API로 다시 붙는다. 실패해도 배포는 성공이고 `warning=old-api-left`가 붙는다 |
| 실패 | `switch-back`·`remove-new` | 5·6이 실패하면 보낼 곳을 옛 API로 되돌린다. 2~4가 실패했거나 되돌아간 것이 확인되면 새 API를 지운다. 확인되지 않으면 둘 다 남기고 `ingress-route`로 끝난다                                             |

2~7 동안 API가 둘 떠 있다. DB 연결은 API 하나 몫의 두 배까지 는다([Connection budget](../../database/README.md#connection-budget)).

migration이 있는 배포도 같은 순서다. migration이 끝난 때부터 옛 API가 멈출 때까지(전환이 없던 때보다 1분쯤 길다) 옛 code가 새 schema
위에서 돈다. 열·table을 지우거나 이름을 바꾸거나 새 제약이 옛 code의 쓰기를 막는 migration이면 그동안 요청이 실패할 수 있다. 미리
알면 지금 묶음으로 `maintenance`를 보내 API를 내린 뒤 새 묶음을 `deploy`한다(그동안 private listener는 JSON 503이고 순서는
`stop-first`, `orderReason=no-recorded-api`다). 사용자 release 선언 뒤에는 그런 변경을 쓰는 code를 먼저 빼는 배포와 지우는 배포로 나눈다.

아래에 하나라도 걸리면 지금 API를 먼저 멈추고 새 API를 띄우는 옛 순서로 간다(`order=stop-first`). 그동안(지금까지 몇 초) private
listener는 JSON 503을 낸다. 까닭은 `ROLLOUT`·`RESULT` 줄의 `orderReason`이다.

| `orderReason`                                     | 뜻                                                                    |
| ------------------------------------------------- | --------------------------------------------------------------------- |
| `no-recorded-api`                                 | 기록(`current`)의 API가 떠 있지 않음(첫 배포, `maintenance` 뒤)       |
| `current-not-healthy`                             | 지금 API가 healthy가 아님                                             |
| `current-without-job-lock`·`new-without-job-lock` | 지금 API나 띄울 API image에 작업 잠금 표지가 없음(그 전에 만든 image) |
| `ingress-without-route`                           | 떠 있는 ingress가 보낼 곳 파일을 읽지 않는 옛 판(Web을 되돌린 동안)   |
| `low-memory`                                      | host의 `MemAvailable`이 768MiB보다 적음                               |
| `containers-unknown`                              | API container 상태를 읽지 못함                                        |

배포가 중간에 끊겨 API가 둘 남으면 다음 `deploy`나 `rollback`이 기록의 API로 보낼 곳을 확인한 뒤 나머지를 지운다(`SETTLE` 줄).
이 정리는 image 받기보다 앞이라, 그 배포가 뒤의 단계(`pull`·`secret-fetch`·`mail-config` 등)에서 멈춰도 정리는 끝나 있다.
그래서 복구는 원하는 묶음을 다시 보내는 것이다. 다음 배포도 `ingress-route`로 멈추면 [실패 대응](#실패-대응)을 따르고, 손으로
container를 지우지 않는다(요청을 받는 쪽을 지울 수 있다).

이 순서를 처음 쓰는 배포는 ingress가 보낼 곳 파일을 읽는 Web 묶음과 표지 있는 API 묶음이 둘 다 뜬 **다음** 배포다. 두 묶음을 처음
올리는 승격의 API 배포는 `order=stop-first`이고 `orderReason`은 `current-without-job-lock`이다.

### 무중단 전환의 운영 첫 확인

두 묶음을 처음 올린 승격의 API·Web 배포가 모두 끝난 뒤, Owner가 따로 승인해 API CD를 같은 묶음의 `deploy`로 한 번 더 보낸다
([재배포, rollback, API 내림](#재배포-rollback-api-내림)). 보내기 전에 로그인한 화면 하나를 열어 두고, host 밖에서 2초마다 아래 요청을 보내기
시작한다. 값과 `RESULT`·`ROLLOUT` 줄은 단계 이슈 댓글에 남긴다.

| 볼 값                                                                                     | 통과                                                                                                             |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `RESULT` 줄과 `ROLLOUT` 단계마다의 시각                                                   | `succeeded`, `order=rolling orderReason=none`, `warning` 없음                                                    |
| 2초마다 보낸 `GET /api/legal/documents/active-bundle`                                     | 모두 200(API가 멈추면 저장본 없이 503이 되는 경로다. `/`·`/privacy`·`/terms`는 API가 멈춰도 200이라 쓰지 않는다) |
| host 명령 시작부터 `RESULT` 줄까지 ingress 접속 log에서 연 BFF 경로와 `/socket.io/`의 5xx | 0건(열지 않은 `/api/**`의 '준비 중' 503은 세지 않는다)                                                           |
| 열어 둔 화면의 실시간 연결                                                                | 한 번 끊긴 뒤 다시 붙음                                                                                          |
| `api_background_job_lock_held`, `api_background_job_last_success_timestamp_seconds`       | 1, 작업마다 시각이 이어짐                                                                                        |
| host `MemAvailable`의 최솟값                                                              | 적어 둔다(다음 전환이 `low-memory`로 가지 않을 만큼 남는지 본다)                                                 |

- `order=stop-first`면 확인으로 치지 않는다. `orderReason`을 보고 다시 정한다.
- 전환이 `rolled-back-to-current`로 실패하면 옛 API가 요청을 받고 있으므로 되돌릴 일은 없다. `ingress-route`면
  [실패 대응](#실패-대응)대로 지금 요청을 받는 API부터 본다. 어느 쪽이든 원인을 고친 다음 배포에서 다시 본다.
- 5xx가 있으면 원인을 본 뒤 처음부터 다시 한다. CD의 외부 smoke가 실패해 직전 묶음으로 되돌아갔을 때도 같다.

### 앞 판 document로 되돌리기

전환 방식 자체를 물릴 때만 쓴다(앱 문제는 `rollback`이 같은 순서로 끊지 않고 되돌린다). 앞 판 document는 보낼 곳 파일을 모르고 늘 옛
순서로 배포한다. 무중단 전환을 한 번이라도 한 host의 ingress는 둘째 container 이름을 읽어 두었으므로, 그대로 앞 판으로 배포하면 없는
이름으로 요청을 보낸다. 모두 Owner가 Session Manager로 한다.

1. API container가 하나인지 본다. 둘이면 먼저 지금 판 document로 지금 묶음을 `deploy`해 정리한다.
2. `/opt/dormduri/mode/api-upstream.conf`가 없는지 본다.
3. ingress container에서 `nginx -t`와 `nginx -s reload`를 하고, 그 안에서
   `curl -s http://127.0.0.1:8082/__ingress/api-upstream`이 `api-upstream=api`를 답하는지 본다. 답하지 않으면 배포하지 않는다.
4. document `dormduri-api-deploy`의 기본 버전을 앞 버전으로 돌리고, 저장소 생성본을 앞 판으로 되돌린 commit에서 배포한다(CD가 둘의 해시를
   대조한다).

## 첫 실행 전 Owner 확인

1. ECR repository `dormduri/api`·`dormduri/api-migrate`·`dormduri/observability-config`가 있다(tag immutability, scan on push,
   [`infra/aws/ecr/lifecycle-policy.json`](../../aws/ecr/lifecycle-policy.json)). Lifecycle preview로 `deploy-` image와 그 index의
   하위 manifest가 만료 대상이 아님을 본다. 결과만 기록하고 식별자는 적지 않는다.
2. API publish·deploy role이 [`api-publish-role.*`](../../aws/iam/api-publish-role.permissions.json)·
   [`api-deploy-role.*`](../../aws/iam/api-deploy-role.permissions.json) template과 같다(trust `sub`은 publish가
   `ref:refs/heads/main`, deploy가 `environment:production-api`이고 둘 다 `api-cd.yml`). Host role의 ECR pull 정책이 다섯
   repository를 담고([`host-role.ecr-pull.json`](../../aws/iam/host-role.ecr-pull.json)), secret 읽기 정책이
   [`host-role.secrets-read.json`](../../aws/iam/host-role.secrets-read.json)과 같다.
3. GitHub: environment `production-api`(required reviewer Owner, deployment branch `main`만, admin bypass off), 그 environment
   secret `AWS_API_DEPLOY_ROLE_ARN`, repository secret `AWS_API_PUBLISH_ROLE_ARN`
   ([원격 저장소 설정](../../../docs/development/github/remote-repository-settings.md)). Source map 업로드는 environment
   `sentry-upload`(승인자 없음, deployment branch `main`만)의 secret `SENTRY_AUTH_TOKEN`·`SENTRY_ORG`·`SENTRY_API_PROJECT`를 쓴다.
   API DSN은 GitHub에 두지 않는다([API Sentry readiness](./components/api-sentry/readiness.md)). Environment는 `api-cd.yml`이 든 `main`
   승격보다 먼저 만든다. 없는 environment를 job이 참조하면 GitHub가 보호 규칙 없이 만든다([Manage environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments))(그때도 environment secret이 없어
   deploy job은 AWS 인증에서 멈춘다).
4. AWS document `dormduri-api-deploy`가 `main`의 `infra/user-host/api/ssm/dormduri-api-deploy.json`과 같고,
   `dormduri-web-deploy`가 `main`의 `infra/user-host/ssm/dormduri-web-deploy.json`과 같다. 다르면 deploy job의 해시 대조가
   멈춘다. 고칠 때는 그 파일 내용으로 새 버전을 만들고 기본 버전으로 둔다(Systems Manager > Documents). `lib.sh`를 바꾼 PR은 두
   생성본을 함께 바꾸므로 두 document를 함께 갱신한다(합성 계정 document도 바뀌지만 다음에 보내기 전에 갱신하면 된다). 설치 도구를
   바꾼 PR이면 아래 [Host 도구 document](#host-도구-document)도 승인 전에 보낸다.
5. Web 묶음이 새 형식 document로 배포돼 있다(Web `current` 기록에 형식 표지가 있음). 아니면 API `deploy`·`rollback`이 exit 2로
   멈춘다. 아래 [대기 실행](#대기-실행)의 Web 먼저 규칙을 따른다.
6. Secrets Manager의 API 묶음 둘과 DB role bootstrap이 저장소 기준과 같다([Secrets Manager checklist](../../aws/secrets-manager-checklist.md),
   [DB operator scripts](../../database/README.md#release-order)). Bootstrap SQL이 바뀌었으면 master로 다시 실행하고 권한 내역
   이슈에 댓글을 남긴 뒤 master 비밀번호를 바꾼다.

## 배포

1. API 배포 입력을 바꾼 PR이 `main`에 들어가면 상위 배포 workflow가 API CD를 먼저 부른다. `build`의 배포 판정이 배포면
   `deploy`가 `production-api` 승인을 기다리고, runtime이 serving 기록과 같으면 승인 요청 없이 끝난다(run 요약에 이유. 가장
   최근 기록이 `maintenance`면 배포).
2. 첫 실행은 build job log를 연다. Account ID(role unique ID 앞부분 포함)와 registry host가 `***`로 가려졌고 workflow
   artifact가 source map(`api-source-maps`, 보존 1일) 말고 없음을 본 뒤 승인한다.
3. 승인하면 deploy job이 차례로 확인한다. 하나라도 실패하면 host에 아무것도 보내지 않는다.
   - 승인을 기다리는 동안 `main`의 API 배포 입력이 바뀌었는가(이 실행 commit과 `main` 끝의 API 배포 입력 경로 tree 비교)
   - 세 digest의 attestation이 이 workflow·`refs/heads/main`·이 실행 commit에서 왔는가(`gh attestation verify`)
   - 세 image index에 SPDX SBOM attestation manifest가 있는가
   - document 해시가 저장소 생성본과 같은가
4. SendCommand는 command 단위 상태만 기다린다(node별 결과는 조회하지 않는다). Host가 위 [Host가 하는 일](#host가-하는-일)을
   끝까지 통과하면 Success다.
5. 밖에서 외부 smoke(`infra/user-host/scripts/external-smoke.mjs --mode=serving`)를 돌린다. 공개 API host가 없고
   API로 바로 가는 공개 경로는 실시간 socket의 `/socket.io/` 하나다. 외부 smoke는 그 경로를 부르지 않으며, 나머지 공개 경로의
   응답은 API가 있든 없든 같다([경로와 응답](../../user-host/README.md#경로와-응답) 원본 표의 HTTPS 행). API를 Web보다 먼저
   배포하므로 이때 떠 있는 ingress는 직전 Web 쌍일 수 있다. 외부 smoke는 그 ingress가 '준비 중'으로 닫던 조각
   (`ingress-smoke.mjs` `PREVIOUS_COMING_SOON_SEGMENTS`) 안 경로의 '준비 중'도 받고, 그 ingress에 아직 없던 경로(같은 파일의
   `previousNotFound` 사례)의 404 화면도 받는다. `deploy`면 이어서 점검 계정으로 로그인 흐름과 운영 화면, 실시간 연결을 본다. 이 단계에서
   '준비 중'인 운영 화면은 건너뛰고 run 요약에 남긴다([운영 화면 점검](./components/auth/synthetic-accounts.md#운영-화면-점검)).
6. 성공하면 tag·record job이 deploy image tag와 Release를 남긴다. Release의 `components`는 `미판정`으로 시작한다. Operator가
   evidence를 본 뒤 Release 본문을 고친다. `deploy` 기록의 DB migration 줄에는 host `RESULT=` 줄의 `migrateStarted`(UTC)를
   옮겨 적는다(데이터가 망가졌을 때의 PITR 기준 시각). `rollback`·`maintenance` 기록의 DB 항목은 `해당 없음(이 실행은 DB를
바꾸지 않음)`이다. 증거가 빠진 component는 `PASS`로 적지 않는다.
7. 첫 실행 뒤에는 Web 단계 배포의 [배포](./web-stage-deploy.md#배포) 7과 같이 run log·Release·attestation을 내려받아 공개 기록
   scanner로 검사하고 workflow artifact가 source map(`api-source-maps`. 같은 run에서 Web도 배포면 `web-source-maps`도) 말고
   없는지 본다.

## 보존 key 바꾸기

보존 data key([data-retention.md](../../../docs/policies/data-retention.md) DR-R24)를 바꾸는 배포(옛 대칭 key에서 공개키 봉투로 바꾸는
판과 뒤의 key version 회전)는 다음 순서로 한다. key 값·version 이름은 화면·저장소·기록에 내지 않는다.

1. 옛 대칭 key 판에서 바꿀 때는 runtime 묶음의 옛 key(`RETENTION_IDENTITY_ENCRYPTION_KEY_BASE64`·
   `RETENTION_VAULT_<용도>_ENCRYPTION_KEY_BASE64` 여섯)와 그 version 이름(옛 판은 env에 version을 두지 않았으면 기본값 `local-v1`)을
   Owner가 먼저 오프라인 사본으로 옮긴다. 옛 봉투(schema version 1)는 이 사본을 백오피스 열람 key에 더한
   `{"type":"legacy-aes-256-gcm","keyVersion":…,"keyBase64":…}` 항목으로만 열린다.
2. Owner 기기에서 `node scripts/ops/retention-keys/generate.mjs --out <새 디렉터리> --legacy-version <옛 version 이름>`(옛 이름마다
   반복)으로 새 key를 만든다. 도구는 `local-` 이름, 옛 이름과 겹치는 이름, 봉투 version과 같은 HMAC version을 거부한다. `api/` 파일
   열여섯은 runtime 묶음 값이고 `offline/` 파일 일곱은 개인키 오프라인 사본이다.
3. runtime 묶음에서 옛 key와 `RETENTION_DISCLOSURE_DATABASE_URL`을 빼고 `api/` 값 열여섯을 넣는 일을, contract `requiredFiles`가
   바뀐 변경의 순서([Secrets Manager checklist](../../aws/secrets-manager-checklist.md#secret-묶음))대로 그 변경을 담은 `api-cd` 실행의
   deploy 승인 전에 document·host 도구 새 판과 같이 한다.
4. 배포가 성공한 뒤 사용자 API가 더 쓰지 않는 LOGIN user `dormduri_api_disclosure`를 bootstrap과 같은 master user로 지운다
   (`DROP ROLE IF EXISTS dormduri_api_disclosure`, NOLOGIN group `retention_disclosure`는 남김). bootstrap은 이 user를 더 만들지
   않는다. 권한 말소는 [권한 내역](../../database/README.md#권한-내역과-break-glass) 이슈에 남긴다.
5. 배포 뒤 정리 작업이 한 번 돈 다음 `api_retention_backlog_total{target="identity_key_version"}`·`{target="vault_key_version"}`에서
   version별 행 수를 읽어 단계 이슈 댓글에 수만 남긴다. 옛 version 행이 0이 될 때까지 그 version 개인키·옛 key 사본을 지우지 않는다.

되돌림: 3단계 뒤의 runtime 묶음에는 직전 image가 요구하는 옛 key와 `RETENTION_DISCLOSURE_DATABASE_URL`이 없다. `rollback`은 지금
묶음을 다시 설치하므로([재배포, rollback, API 내림](#재배포-rollback-api-내림)) 직전 image가 시작하지 못하고 결과는
`rollback-failed-kept-current`(지금 묶음을 다시 띄움)다. 외부 smoke 실패 뒤 자동 rollback도 같다. 이 배포 뒤에는 forward-fix가
먼저다. 꼭 직전 image로 가야 하면 오프라인 사본의 옛 key와 disclosure URL을 runtime 묶음에 되돌리고(4단계를 했으면 같은 master
user로 `dormduri_api_disclosure`를 직전 판 bootstrap SQL로 다시 만든다) document·host 도구를 직전 판으로 돌린 뒤 직전 묶음을 `deploy`한다.
그 뒤에는 새 판이 봉인한 보존 행(schema version 2)을 직전 image의 열람 경로가 열지 못하고, 식별 행의 `emailHash`가 HMAC과 key 없는
SHA-256으로 섞인다.

## Host 도구 document

API 배포 document는 secret 설치 도구 둘(`infra/user-host/api/ssm/secret_bundle.py`, `apps/api/docker/secret-mount.contract.json`)을 담지
않고 sha256만 대조한다. 도구는 Owner가 document `dormduri-api-host-tools`로 host에 깐다(CD role은 보낼 수 없다). 처음 한 번, 그리고
둘 가운데 하나라도 바꾼 판이 `main`에 들어갈 때마다 API 배포 승인 전에 다음을 한다.

1. AWS console > Systems Manager > 문서(Documents)에서 `main`의
   `infra/user-host/api/host-tools/dormduri-api-host-tools.json`으로 document를 둔다.
   - 처음: 문서 생성(Create document) > 명령 또는 세션(Command or Session), 이름 `dormduri-api-host-tools`, 문서 유형 Command,
     형식 JSON, 파일 내용을 붙여 넣고 만든다.
   - 이미 있으면: 그 document > 작업(Actions) > 새 버전 생성(Create new version)에 붙여 넣고, 만든 버전을 기본 버전으로 둔다.
2. 문서 세부의 해시(Hash)가 그 파일의 `shasum -a 256`과 같은지 본다.
3. Systems Manager > 명령 실행(Run Command) > 명령 실행(Run command)에서 `dormduri-api-host-tools`를 고르고, 대상은 인스턴스 태그
   `dormduri-deploy-target` = `user-app`으로 두고 실행한다. Parameter는 없다.
4. 출력이 `RESULT=succeeded action=install`인지 본다. `RESULT=locked`면 다른 배포가 끝난 뒤 다시 보낸다.
5. 같은 판의 `dormduri-api-deploy`를 기본 버전으로 둔 뒤 API 배포를 승인한다.

도구와 배포 document는 같은 판이어야 하므로, 배포 document를 앞 판으로 돌리면 host 도구도 앞 판 document 버전으로 다시 보낸다.

## Reference data 확인

`reference` 단계는 migrate image에 build 때 실린 SQL로 캠퍼스·생활관·단과대·moderation term(`REFERENCE`)을 upsert한다
([DB operator scripts](../../database/README.md#reference-data)). 가입은 활성 단과대가 없으면 모두 `signupCollegeUnavailable`로
거절되므로, 빈 production DB에는 이 단계를 지난 `deploy`가 Auth를 열기 전과 합성 계정 `create`
([합성 계정](./components/auth/synthetic-accounts.md)) 전에 한 번 성공해야 한다. 성공한 `deploy`의 host 출력에
`MIGRATE step=reference ok`가 있다. (`reference` 단계 전에 build한 묶음은 `MIGRATE step=reference skipped image-without-reference-data`이고 data를 바꾸지 않는다.) 그 뒤 Owner가 자기 사람 조회 user(`dormduri_ro_<별칭>`)로 읽기만 해서 본다(식별자·연결 문자열은 적지 않음).

```sql
BEGIN READ ONLY;
SELECT count(*) AS campuses FROM "CampusMaster";
SELECT "campusCode", count(*) AS colleges, count(*) FILTER (WHERE "isActive") AS active
  FROM "CollegeMaster" GROUP BY 1 ORDER BY 1;
SELECT count(*) FILTER (WHERE "isActive") AS active_dormitories FROM "Dormitory";
SELECT count(*) AS reference_terms FROM "ModerationTerm" WHERE source = 'REFERENCE' AND "isActive";
ROLLBACK;
```

기대값은 배포한 commit에서 `node apps/api/prisma/seeds/reference/export-sql.js --out <임시 파일>`이 출력하는 요약과 같다. 캠퍼스는 3,
단과대 수와 활성 수는 `colleges`(`packages/profile/contract` catalog의 수), 활성 생활관은 `dormitories`, 활성 `REFERENCE` term은
`moderationTerms - deactivatedModerationTerms`다(manifest 항목이 모두 활성인 지금 기준. 운영자 `OPERATIONS` term이 같은 항목을 가지면
그만큼 적다). `rollback`은 이 단계를 돌지 않고 이미 넣은 행을 되돌리지 않는다.

기본 사전의 말·방식·자리가 바뀐 배포는 이미 쓰는 닉네임을 저절로 다시 검사하지 않는다. 배포 뒤 백오피스에서 닉네임 '다시 검사'를 한 번
돌린다([백오피스 API README §14](../../../apps/backoffice-api/README.md#14-금칙어와-닉네임-검토)).

닉네임 검토 기록을 지우지 않는 묶음(migration `20261223090000_nickname_review_and_term_actions` 전에 build)으로 되돌렸으면, 그동안 탈퇴한 회원의 검토 기록이
남는다. 다시 새 묶음을 올린 뒤 사람 조회 user로 아래 수를 보고, 0이 아니면 그 행을 지우는 migration을 배포한다([data-retention.md](../../../docs/policies/data-retention.md) #5).

```sql
SELECT count(*) FROM "NicknameReviewItem" item
  JOIN "UserAccount" account ON account.id = item."userId" WHERE account."deletedAt" IS NOT NULL;
```

## 대기 실행

- `api-cd`와 `web-cd`의 직접 dispatch 실행은 concurrency group `user-host-production` 하나를 workflow 단위로 같이 쓰고, 상위 배포
  workflow의 `api`·`web` 호출 job도 같은 group을 job 단위로 잡는다. 실행 중인 것은 하나이고 대기 자리도 하나다. 새 실행이 오면
  GitHub가 대기 중인 것을 취소하고 새 것이 그 자리를 잡는다. 그래서 한 서비스의 대기 실행이 다른 서비스의 새 실행에 취소될 수
  있다. 대기 중에 취소된 것은 build 전이라 push한 image가 없다. 직접 dispatch는 앞 실행이 끝난 뒤 Re-run all jobs로 다시 돌리고,
  호출 job은 다음 승격이나 강제 배포가 받는다([상위 배포 workflow](./production-release-readiness.md#상위-배포-workflow)).
- GitHub [workflow syntax의 `concurrency`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)는
  group 안 run을 들어온 순서(FIFO)로 처리하지만 실제 시작 시각이 달라 순서는 보장하지 않는다고 적는다. 승인을 기다리는 run도
  끝나지 않은 run이라 group을 잡고 있다고 본다(그 문서와
  [Control deployments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments)가
  승인 대기를 직접 말하지 않아 "group 안 실행은 하나" 규칙에서 낸 판단이다. 첫 실행에서 관찰로 확인한다).
- Web 먼저: 한 승격이 API와 Web을 함께 바꿨고 API 배포가 새 Web 묶음(ingress private listener)에 기대면 Web을 먼저 끝낸다.
  상위 배포 workflow는 api를 먼저 부르므로 `api-cd` 승인을 거절(Reject)한다. backoffice·web 호출이 이어 돈다. Web 완료와 Landing
  smoke를 본 뒤 그 run을 Re-run failed jobs로 다시 돌린다(이미 이 commit을 배포한 뒤 서비스는 판정이 건너뛴다). 호출된 CD 안의
  성공한 build가 다시 돌면 같은 commit의 두 번째 push가 tag immutability로 거부돼 host는 바뀌지 않고, 그때는 다음 승격이 API를
  받는다. 잘못 승인해도 Web 기록이 옛 형식이면 host가 exit 2로 멈추고 아무것도 바꾸지 않는다.
- Rollback·`maintenance` dispatch가 급하면 승인 대기 중인 run(Web 포함)을 먼저 거절한다. 그렇지 않으면 dispatch가 그 뒤에서
  기다리고, 그 사이 상위 배포 workflow의 호출 job이 오면 대기 중인 dispatch가 취소된다([Web 단계 배포의 대기 실행](./web-stage-deploy.md#대기-실행)과
  같은 규칙).
- 승인 대기 중에 API 배포 입력을 바꾼 더 새 승격이 들어오면(상위 배포 workflow의 새 실행은 group `deploy-plan`에서 기다림) 옛
  run의 승인을 거절한다. 새 실행이 다시 계획·판정한다. 잘못 승인해도 deploy job의 "더 새 변경" 확인이 host에 보내기 전에 멈춘다.
  Web 배포 입력만 바뀐 새 승격은 옛 API run을 낡게 만들지 않는다.
- Job이나 run을 취소했으면 다음 run 전에 Systems Manager > Run Command > Command history에서 마지막 command가 끝났는지
  본다. 취소해도 host의 command는 끝까지 돌 수 있고, 그동안 다음 command(Web 포함)는 host lock으로 exit 75가 된다.

## 실시간 socket 경로

브라우저의 실시간 연결은 세 가지가 함께 맞아야 열린다. 하나라도 없으면 연결만 안 되고 알림함과 안 읽은 수는 HTTP로 그대로 읽힌다
([Web realtime](../../../apps/web/src/realtime/README.md)).

| 맞아야 하는 것                                                                                         | 자리                                                                             | 나가는 배포 |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ----------- |
| API의 허용 Origin `REALTIME_ALLOWED_ORIGINS`(공개 사이트 하나)과 접속 주소 신뢰 `REALTIME_TRUST_PROXY` | `infra/user-host/api/compose.yml`과 그것을 담은 API document                     | API         |
| 공개 ingress의 `/socket.io/` 전달과 ticket·실패 신호 BFF 경로                                          | `infra/user-host/ingress/`([경로와 응답](../../user-host/README.md#경로와-응답)) | Web         |
| ticket을 주는 BFF route                                                                                | `apps/web/src/app/api/realtime/`                                                 | Web         |

두 key의 값은 저장소가 정하고 compose 계약 검사가 다른 값을 거부한다. Deploy job의 해시 대조 때문에 AWS console에서 document의 값만
고치면 그 뒤의 API 배포가 멈춘다. 값을 바꿀 때는 저장소를 고쳐 승격한다.

### 값을 넣고 여는 차례

1. 값을 바꾼 PR이 `main`에 들어간 뒤 API 배포를 승인하기 전에 [첫 실행 전 Owner 확인](#첫-실행-전-owner-확인) 4의 방법으로
   `dormduri-api-deploy` 새 버전을 만들고 기본 버전으로 둔다. 이 기본 버전이 두 key를 담는다. 승인 뒤 해시 대조가 통과하면 AWS의
   document와 저장소 생성본이 같은 것이다.
2. API를 배포한다. 새 값은 이때 container에 들어간다. 떠 있는 ingress가 socket을 아직 닫고 있으면 브라우저는 ticket을 받지 못한다.
   몇 번 다시 해 보고(모두 합쳐 1분 30초 안팎) 쉬며, 실패 신호는 보내지 않는다.
3. Web을 배포한다. ingress가 socket과 ticket 경로를 연다. 아래 [운영에서 잴 것](#운영에서-잴-것)을 바로 잰다. 배포 전부터 켜 둔 탭은
   화면을 옮기거나 탭으로 돌아올 때 새로 연결한다. 마지막 시도 뒤 5분은 쉬므로, 바로 잴 때는 화면을 새로 불러온다.

Web이 먼저 나가면 API가 앞 값으로 모든 Origin을 400으로 거부한다. 연결 실패 신호가 쌓여 `RealtimeBrowserConnectionFailuresHigh`가 울릴 수
있으므로 위 차례를 지킨다.

### 닫는 차례

1. Web을 socket을 열기 전 쌍으로 `rollback`한다([Web 단계 배포](./web-stage-deploy.md#재배포-rollback-점검-mode)). ingress가 socket과
   ticket 경로를 함께 닫는다. 이미 열린 연결도 ingress container가 바뀌며 끊긴다.
2. API까지 되돌려야 하면 그다음 API를 `rollback`한다. 직전 묶음의 compose 조각이 앞 값을 가지므로 API도 연결을 받지 않는다.
3. 직전 쌍이 이미 socket을 연 판이면 `rollback`으로 닫히지 않는다. socket을 열기 전 쌍의 배포 기록이 남아 있으면 그 쌍을 `deploy`로 올린다.
   그 쌍으로 돌아갈 수 없으면 ingress의 `location = /socket.io/`와 ticket BFF 경로(`/api/realtime/tickets`)를 함께 닫는 변경을 승격한다.
   socket만 닫으면 화면이 ticket을 받은 뒤 연결에 실패해 실패 신호가 쌓이고 위 경보가 울릴 수 있다.

되돌린 뒤 `/socket.io/`가 API에 닿지 않고('준비 중' 503이나 404), 알림함 목록이 그대로 읽히는지 본다.

### 운영에서 잴 것

여는 배포 바로 뒤에 실제 host에서 잰다. 하나라도 어긋나거나 잴 수 없으면 [닫는 차례](#닫는-차례)로 닫는다. 기록에는 판정과 분류만 적고
주소·ticket·cookie·Origin 밖 header 값을 적지 않는다.

| 잴 것                                                 | 통과                                                                                                            |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 회원 화면의 연결(Owner 실기기, 휴대폰과 PC)           | 로그인한 화면에서 ticket 요청 뒤 `wss` 연결이 101이고 끊기지 않음. 브라우저가 이 경로 전체를 지나는 첫 확인이다 |
| 허용 Origin의 연결                                    | `wss` 101, ticket으로 `/notifications` 입장(`infra/user-host/scripts/realtime-smoke.mjs` `allowed-origin`)      |
| 허용 밖 Origin                                        | 400 `Forbidden`(`foreign-origin`)                                                                               |
| polling transport 요청                                | 400                                                                                                             |
| 한 client가 `X-Forwarded-For` 앞부분을 바꿔 가며 보냄 | IP 빈도 한도가 늘지 않음(바꾸지 않은 때와 같은 횟수에서 400)                                                    |
| 서로 다른 두 네트워크의 정상 client                   | 한쪽이 한도에 걸려도 다른 쪽은 연결됨                                                                           |
| 꼴이 틀린 forwarding header(여러 값, 주소 아님)       | API가 보는 주소가 바뀌지 않음(위와 같은 한도에서 400)                                                           |
| IPv4와 IPv6 client                                    | 둘 다 연결되고 한도를 따로 셈. host가 IPv6를 받지 않으면 '해당 없음'으로 적음                                   |
| `http`와 `www` 주소의 `/socket.io/`                   | 공개 host의 https로 301. API에 닿지 않음                                                                        |
| 60초 넘게 가만히 둔 연결                              | 끊기지 않음                                                                                                     |
| 새 알림 하나                                          | 새로고침 없이 안 읽은 수가 바뀜                                                                                 |
| `api_realtime_*` metric                               | 연결 수가 늘고 `RealtimeListenDisconnected`·`RealtimeBrowserConnectionFailuresHigh`가 울리지 않음               |
| 되돌림                                                | Web 기록의 직전 쌍과 API 기록의 직전 묶음이 있고, 직전 쌍이 socket을 닫은 판인지 확인함                         |

배포 뒤 smoke와 매시 점검이 연결과 허용 밖 Origin을 자동으로 본다([운영 화면 점검](./components/auth/synthetic-accounts.md#운영-화면-점검)).
손으로 다시 잴 때는 checkout에서 아래로 잰다. Ticket은 60초 안에 한 번만 쓸 수 있다. 로그인한 브라우저의 개발자 도구에서
`copy((await (await fetch('/api/realtime/tickets', { method: 'POST' })).json()).ticket)`로 clipboard에만 복사하고 화면이나 기록에 남기지
않는다. 두 단계의 `problem`이 모두 `null`이면 통과다.

```bash
REALTIME_SMOKE_TICKET="$(pbpaste)" node --input-type=module -e "
import { checkRealtimeConnection } from './infra/user-host/scripts/realtime-smoke.mjs';
const site = 'https://dormduri.com';
const ticket = process.env.REALTIME_SMOKE_TICKET;
console.log(await checkRealtimeConnection({ socketOrigin: site, webOrigin: site, namespace: '/notifications', ticket }));"
```

빈도 한도는 아래 45회로 잰다(1분에 30회까지). 통과는 `101` 30회와 `400` 15회다. 위조 header를 뺀 판, 그대로 둔 판, 값을
`203.0.113.{}, 198.51.100.7`이나 `not-an-address`로 바꾼 판을 1분 넘게 띄워 한 번씩 돌려 네 판의 수가 같은지 본다. 같은 network의 회원과
한도를 나눠 쓰므로 Owner의 휴대폰 network처럼 회원이 없는 곳에서 돌리고, 도는 동안 다른 network에서 연결이 되는지 함께 본다.

```bash
seq 45 | xargs -P 15 -I{} curl -s -o /dev/null --http1.1 --max-time 2 -w '%{http_code}\n' \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: ZG9ybWR1cmktc21va2UtMQ==' -H 'Origin: https://dormduri.com' \
  -H 'X-Forwarded-For: 203.0.113.{}' 'https://dormduri.com/socket.io/?EIO=4&transport=websocket' | sort | uniq -c
```

## 재배포, rollback, API 내림

Actions > API CD > Run workflow에서 branch `main`을 고르고 `action`과 digest 묶음(`api_digest`·`api_migrate_digest`·
`observability_config_digest`)을 넣는다. 묶음은 `deploy-api-*` Release 단계 기록의 `images`나 `previous_safe`에서 복사한다.
Dispatch는 build와 attestation 생성을 하지 않고, 세 digest의 attestation source commit이 같고 그 commit의 API 배포 기록 묶음이
입력과 같을 때만 진행한다(대조 범위는
`deploy-api-*` Release의 최근 100개. Web Release는 세지 않는다).

| `action`      | 넣는 묶음                                                          | 결과                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rollback`    | 가장 최근 `deploy-api-*` deploy·rollback Release의 `previous_safe` | migrate 단계 없이 그 묶음으로 되돌린다. secret은 지금 값을 다시 꺼내 새 release로 설치한다. host와 기록 모두 직전 묶음을 비운다                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `deploy`      | 기록이 있는 아무 묶음                                              | 그 묶음을 다시 올린다. migrate one-off도 다시 돈다(적용할 migration이 없으면 그대로 통과). `reference`는 그 묶음 image의 reference data를 다시 적용하고(그 묶음 catalog에 없는 행은 비활성), 뒤 단계에서 멈춰도 이미 적용한 행은 남으므로 지금 묶음을 다시 `deploy`해 맞춘다. `reference` 단계 전에 build한 묶음은 이 단계를 건너뛴다. 지금 묶음과 다르면 지금 묶음이 새 `previous_safe`가 된다. 그 묶음 뒤에 schema를 바꾼 migration이 있으면 옛 grant 표가 새 relation·column을 덮지 못해 `grant`에서 멈춘다(한 transaction이라 권한은 그대로, 이전 API가 계속 돈다). 그때는 forward-fix한다 |
| `maintenance` | 기록이 있는 묶음(보통 지금 묶음)                                   | API container를 내린다. Ingress private listener와 공개 `/socket.io/`는 JSON 503이고 `/privacy`·`/terms`는 Web의 마지막 성공본을 낸다(없으면 '<문서 이름>을 지금 표시할 수 없습니다'). 끝내려면 지금 묶음을 `deploy`로 다시 올린다                                                                                                                                                                                                                                                                                                                                                             |

Web이 점검 mode인 동안 `maintenance`를 보내면 host는 API를 내리지만, 외부 smoke(serving)가 Web 점검 화면(503)에서 실패해 run이
실패로 끝나고 단계 기록이 남지 않는다. 그때는 host `RESULT=succeeded action=maintenance` 줄을 단계 이슈 댓글로 옮기고, Web 점검을
끝낸 뒤 지금 묶음을 `deploy`로 다시 올린다.

DB migration은 되돌리지 않는다(forward-fix). 옛 API image가 새 schema에서 깨지면 rollback 대신 고친 migration이나 코드로 다시
배포한다. 데이터가 망가졌을 때만 기록한 `migrateStarted` 시각으로 PITR한다([Backup and restore drill runbook](../../database/runbooks/backup-restore.md)).
Host는 `rollback` 입력이 host의 직전 묶음과 같을 때만 받는다. CD가 외부 smoke 실패로 자동 되돌린 뒤처럼 기록과 host가 어긋나면
host가 exit 2로 거부하고 아무것도 바꾸지 않는다. 그때는 원하는 Release의 `images` 묶음을 `deploy`로 올린다.
Host는 지금 묶음 조각에 가입 허용 목록 판정(`AUTH_SIGNUP_MODE`)이 있고 `previous` 조각에 없으면 `rollback`을 `signup-gate-missing`(exit 2)으로 거부한다. 그때는 `maintenance`로 내리거나 고친 묶음을 `deploy`하고 판정 전 묶음을 `deploy`로 다시 올리지 않는다([User host의 Web·API·DB 경계](./release-rollback.md#user-host의-webapidb-경계)).

## 실패 대응

- build의 image secret scan이 멈추면 아무것도 push하지 않았다. log의 종류·image 안 경로·줄 번호(값은 쓰지 않음)로 출처를 본다.
  진짜 값이면 rotate하고 build 입력에서 뺀다. 실행에 쓰지 않는 파일이면 Dockerfile에서 뺀다. 외부 package의 예시 값이면
  `infra/user-host/scripts/image-secret-scan.mjs`의 허용 목록에 종류와 package 이름을 함께 좁혀 이유와 함께 더하는 PR을 낸다.
- 멈춘 run은 run 요약의 "API CD stopped" 절에 단계별 결과를 남긴다. 단계 기록(Release)은 만들지 않는다. Host가 바뀐 run(자동
  되돌림·API 내림 포함)은 그 절과 host `RESULT=` 줄을 7일 안에 단계 이슈 댓글로 옮긴다.
- migrate 실패(`reason=migrate`): rollout하지 않아 이전 API가 계속 돈다. migration이 일부만 적용됐다고 가정하고, 다음 배포 전에
  `_prisma_migrations`와 schema 상태를 읽어 forward-fix migration을 정한다([DB operator scripts](../../database/README.md#release-order)
  실패 처리). 그 읽기 결과(실패한 migration 이름과 처분, 값이나 연결 문자열은 적지 않음)를 단계 이슈 댓글에 남기고, 고친 배포의
  Release DB migration 줄에도 적는다.
- reference 실패(`reason=reference`): rollout하지 않는다. reference data는 한 transaction이라 실패하면 아무 행도 바뀌지 않는다.
  같은 commit의 migration과 seed SQL이 어긋난 경우가 흔하므로 고친 commit을 다시 배포한다([Reference data 확인](#reference-data-확인)).
- grant·smoke·outbox 실패: rollout하지 않는다. grant는 한 transaction이라 실패하면 권한이 바뀌지 않는다. outbox 실패는 Auth가
  닫힌 단계(host ingress가 Auth 경로에 '준비 중' JSON 503)인데 닫힌 시각(Web 배포 document가 적은
  `/opt/dormduri/state/auth-closed-since`, 기록이 없으면 Web 기록이 마지막으로 바뀐 시각) 뒤에 auth mail outbox 행이 생겼다는
  뜻이다(닫힌 단계는 가입·로그인·재설정이 없어 메일 행이 없어야 한다). host log의 `closed-stage row` 줄(메일 종류·상태·
  오류 분류별 수)로 무엇이 메일을 만들었는지 본다. 닫힌 시각 전(Auth가 열려 있던 때)의 행은 막지 않고 `earlier row` 줄로 수만
  남는다. 닫힌 채로 Web을 다시 배포해도 닫힌 시각은 옮겨지지 않는다. Auth가 열린 단계에서는 이 단계가 행 수만 남기고 막지 않는다.
  행이 모두 닫힌 동안 일부러 보낸 개정 안내 메일이면 [닫힌 단계에 의도한 메일 행](#닫힌-단계에-의도한-메일-행)을 따르고, 아니면
  원인을 고친 뒤 같은 묶음을 `deploy`로 다시 보낸다([DB operator scripts](../../database/README.md#release-order) 5).
- ingress 보낼 곳 실패(`reason=ingress-route`): 지금 요청을 받는 API부터 본다. Ingress container 안에서
  `curl -s http://127.0.0.1:8082/__ingress/api-upstream`이 답하는 이름이 그 container다. `ROLLOUT step=switch-back failed`로 끝났으면
  확인을 통과하지 못한 새 API가 운영 요청을 받고 있을 수 있으므로 바로 다룬다. 다른 자리에서 멈췄으면 배포 전에 받던 API가 계속 받는다.
  host log의 `nginx -t` 출력과 ingress container가 떠 있는지를 보고, 고친 뒤 같은 묶음을 `deploy`로 다시 보내면 기록의 API로 보낼 곳을
  되돌리고 남은 API를 정리한 다음 전환한다. 급히 API를 내려야 하면 `maintenance`는 이 확인이 실패해도 된다(`WARN ingress-route`만 남김).
- 메일 설정 확인 실패(`reason=mail-config`): SSM 출력의 `MAIL_CONFIG check=<항목> result=failed` 줄(`category`·`providerError`·
  `httpStatus`·`hint`, provider 원문 없음)로 무엇이 어긋났는지 본다. SES 호출마다 10초, 확인 CLI 전체는 60초 상한이라 SES가
  답하지 않으면 `hint=timeout` 줄이나 `check=setup result=failed reason=timeout` 줄로 멈춘다. `MAIL_CONFIG` 줄이 하나도 없으면 API
  container가 뜨지 못했거나 상한에 걸린 것이다: SES credential 디렉터리(`/opt/dormduri/secrets/api/ses-credentials`)가 없으면 SES 발신
  credential 갱신 document를 아직 보내지 않은 것이다([AWS SES setup checklist](../../aws/ses-setup-checklist.md#iam)). 항목별 대응도
  그 checklist의 IAM 절이 소유한다. AWS 설정을 고친 뒤 같은 묶음을 `deploy`로 다시 보낸다.
- Auth 단계 판정 실패(`reason=auth-stage`): host의 ingress가 `https://dormduri.com/api/auth/session/resolve`(host 안 `--resolve`
  127.0.0.1)에 응답하지 않았다. Web 묶음(ingress)이 떠 있는지 본 뒤 다시 보낸다.
- `host-tools`(exit 2): [Host 도구 document](#host-도구-document)를 이 배포와 같은 판으로 보낸 뒤 같은 묶음을 `deploy`로 다시 보낸다.
- `web-record-legacy`·`web-maintenance`(exit 2): Web을 새 document로 다시 배포하거나 Web 점검 mode를 끝낸 뒤 API를 다시 배포한다.
- secret 꺼내기·형식 실패(`secret-fetch`·`secret-invalid`·`migration-secret`): Owner가 console에서 host role 정책과 묶음 key를
  [Secrets Manager checklist](../../aws/secrets-manager-checklist.md)와 대조한다. 값은 기록하지 않는다.
- 외부 smoke 실패: deploy job이 기록의 직전 묶음으로 `rollback`을 보낸다. 직전 묶음이 없거나 host가 그 rollback을 받지 않으면
  (가입 판정 전 묶음으로의 되돌림 거부 `signup-gate-missing` 포함) `maintenance`로 API를 내린다(공개 법적 문서는 Web의 마지막 성공본). 결과는 run 요약의 `recovered:` 줄이다.
  운영 화면 줄의 실패는 [운영 화면 점검 실패](./components/auth/synthetic-accounts.md#운영-화면-점검-실패)의 분류로 원인을 본다.
- Host는 바뀌었는데 `tag`나 `record` job이 실패했거나 `record`가 403으로 실패했으면 Web 단계 배포의
  [실패 대응](./web-stage-deploy.md#실패-대응)과 같이 Re-run failed jobs, 그다음 실행 종류별 재전송으로 기록과 host를 맞춘다.
- 결과 줄 없이 끝난 command(`TimedOut`·`Cancelled` 등): CD는 외부 smoke·자동 되돌림·단계 기록을 건너뛴다. 관측 단계는 상한 안에서
  끊기므로 그 앞(secret 꺼내기, image 받기, migrate, rollout)에서 끊긴 경우다. Owner가 Session Manager로 host의
  `/opt/dormduri/state/api/current`와 실행 중인 `api` container의 image digest를 읽고(digest만 기록), 외부 smoke를 직접 확인한 뒤
  원하는 Release의 `images` 묶음을 `deploy`로 다시 올려 기록과 host를 맞춘다. migrate 중이었으면 위 migrate 실패처럼
  `_prisma_migrations`를 읽는다.
- Provenance·SBOM·기록 대조·document 해시에서 멈추면 host는 바뀌지 않았다. 다른 workflow나 로컬에서 만든 image, 기록이 없는
  묶음, document 갱신 누락이 흔한 원인이다.

### 닫힌 단계에 의도한 메일 행

Auth가 닫혀 있는 동안 개정 안내 메일([개정 안내 메일](../../../docs/runbooks/legal-publication.md#개정-안내-메일))을 보내면 그 행이 닫힌 시각 뒤에
남아, 다음 API 배포가 `reason=outbox`로 멈춘다. 행을 지우지 않고 닫힌 시각 기록만 그 행들 바로 뒤로 옮긴다. Owner만 한다.

1. Session Manager로 host에 들어가 `/opt/dormduri/state/deploy-api.log` 끝의 `closed-stage row` 줄을 본다. 모든 줄이
   `mailKind=LEGAL_REVISION_NOTICE`일 때만 이어 간다. 다른 종류가 하나라도 있으면 닫힌 단계에 생기면 안 되는 메일이므로 멈추고
   원인을 찾는다.
2. 사람 조회 user(`dormduri_ro_<별칭>`)로 읽기만 해서, 게시한 판의 대상 수와 행 수가 같고 발송이 끝났는지 본다.

   ```sql
   BEGIN READ ONLY;
   SELECT "recipientCount", "createdAt" FROM "LegalRevisionNotice" ORDER BY "createdAt" DESC LIMIT 5;
   SELECT "mailKind", status, count(*), date_trunc('second', max("createdAt") AT TIME ZONE 'UTC') + interval '1 second' AS after_last
   FROM "AuthMailOutboxEvent" WHERE "createdAt" >= TIMESTAMPTZ '<host log의 since>' GROUP BY 1, 2;
   ROLLBACK;
   ```

   종류가 `LEGAL_REVISION_NOTICE`뿐이고, 행 수의 합이 그 사이 만든 안내 기록의 대상 수 합과 같고, `PENDING`·`PROCESSING`이 0이어야
   한다. 아니면 발송이 끝나기를 기다리거나 원인을 찾는다.

3. 새 닫힌 시각은 2의 `after_last` 가운데 가장 늦은 값(마지막 의도한 행의 다음 초, UTC)이다. 지금 시각으로 두지 않는다. 그러면 그
   사이에 생긴 다른 행도 가려진다. Session Manager에서 배포와 같은 host lock 아래 기록을 바꾼다.

   ```bash
   sudo bash -c '
   set -eu
   since=YYYY-MM-DDTHH:MM:SSZ
   file=/opt/dormduri/state/auth-closed-since
   exec 9>/opt/dormduri/state/lock
   flock -n 9 || { echo locked; exit 75; }
   echo "before $(cat "$file" 2>/dev/null || echo none)"
   printf "%s\n" "$since" >"$file.tmp"
   mv "$file.tmp" "$file"
   echo "after $(cat "$file")"'
   ```

4. 단계 이슈 댓글에 메일 종류·행 수·옮기기 전과 뒤의 시각·이유를 남긴다(주소·회원 id·연결 문자열은 적지 않음).
5. 같은 묶음을 `deploy`로 다시 보낸다. 출력의 `AUTH_STAGE stage=closed closedSince=`가 옮긴 시각이고 옮긴 행들은 host log에
   `earlier row`로 남는다. 형식이 틀린 기록은 없는 것으로 보고 Web 기록이 바뀐 시각을 쓰므로, 시각이 다르면 3을 다시 한다.

## Break-glass

- Host 접근은 Session Manager가 기본이다. CD가 동작하지 않으면 Owner가 Systems Manager > Run Command에서 document
  `dormduri-api-deploy`를 배포 대상 tag로 직접 보낼 수 있다. 묶음은 Release 기록에 있는 것만 쓴다. 이 실행은 Release를 남기지
  않으므로, 끝나면 이슈 댓글에 동작과 묶음을 적고 CD가 돌아오면 지금 묶음을 `deploy`로 다시 올려 기록과 host를 맞춘다.
- DB에 사람이 직접 접속해야 하면 [DB operator scripts](../../database/README.md#권한-내역과-break-glass)의 기록 규칙을 따른다.
