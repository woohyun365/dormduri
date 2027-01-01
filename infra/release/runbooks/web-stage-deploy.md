# Web 단계 배포

Web 단계(ingress와 Web만 올린 단계)의 배포·재배포·rollback·점검 mode 절차다. 실행은 GitHub Actions workflow
[`web-cd.yml`](../../../.github/workflows/web-cd.yml)이 하고, host에서 할 일은 SSM Command document `dormduri-web-deploy`
([User host 묶음](../../user-host/README.md#user-host-묶음))가 정한다. 지금 운영 구성은
[Production environment](../../README.md#production-environment)가, 단계 기록 형식은
[단계 배포 기록](./production-release-evidence.md#단계-배포-기록)이 소유한다.

공개 저장소라 log·run 요약·Release·이슈·노트에 AWS account ID(registry host·ARN·role unique ID 포함), IP, node·instance ID, email을 쓰지
않는다([식별자 규칙](../../README.md#식별자-규칙)). 그런 값이 필요한 자리는 "Owner console"로 적는다. Host와
외부 smoke 출력은 IP를 찍지 않으므로 `curl -v`나 DNS 조회 결과를 붙이지 않는다.

## Workflow 구성

| Job                  | 실행 조건                                                                                         | 권한·principal                                                                        | 하는 일                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`              | 상위 배포 workflow가 build 경로로 부름(`main` push에서 Web 배포 입력 경로가 바뀜, 또는 강제 배포) | `id-token: write`, publish role(repository secret)                                    | Web·ingress image와 비교용 build(`web-comparison`, release 인자만 고정, push하지 않음)를 SBOM과 함께 OCI layout으로 build, image filesystem secret scan, 배포 판정(runtime이 serving 기록과 같으면 publish role·push 없이 끝남), 배포 판정이 배포면 같은 build 인자로 다시 `--load`한 Web·ingress 쌍으로 local ingress smoke(`ingress-smoke.mjs --web-image --ingress-image`, 실패하면 credential·push 없이 끝남), digest 그대로 ECR에 `sha-<commit>` tag로 push. 배포 판정이 배포면 같은 builder·같은 build 인자로 Dockerfile `source-maps` target을 꺼내고 `.map`이 있으면 보존 1일 workflow artifact `web-source-maps`로 둔다 |
| `upload-source-maps` | `main`에서 build 성공, 배포 판정 배포, 내보낸 source map 있음                                     | `contents: read`만, environment `sentry-upload`(승인자 없음, `main`만), AWS role 없음 | build job이 남긴 `web-source-maps` artifact를 받아 lockfile의 `@sentry/cli` 판(integrity 대조)으로 project `SENTRY_WEB_PROJECT`의 Sentry release(commit SHA)에 올린다. Token이 없으면 올리지 않고 성공한다. deploy·tag·record는 이 job을 기다리지 않아 업로드 실패가 배포를 막지 않는다                                                                                                                                                                                                                                                                                                                                          |
| `deploy`             | build 성공과 배포 판정 배포, 또는 `main`의 dispatch. `production` 승인                            | `id-token: write`·`attestations: write`, deploy role(environment secret)              | 더 새 변경 확인, provenance 생성(build 경로만)·검증, SBOM 확인, 배포 기록으로 직전 쌍 계산, document 해시 대조, SendCommand, 외부 smoke, 실패 시 rollback 또는 점검 mode                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `tag`                | deploy 성공, 동작이 `maintenance`가 아님                                                          | `id-token: write`, publish role                                                       | 배포한 쌍에 `deploy-<UTC YYYYMMDD>T<HHmm>-<run>`(build 경로는 `b<상위 workflow run>`) image tag를 더한다(ECR lifecycle의 최근 배포 보존)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `record`             | deploy 성공(tag 결과와 상관없이)                                                                  | `contents: write`                                                                     | 단계 기록(실행 경로·runtime manifest 줄 포함)을 만들어 공개 기록 scanner로 검사한 뒤 run 요약과 Release `deploy-web-<UTC YYYYMMDD>-<run>`(build 경로는 `b<상위 workflow run>`, 실행 commit에 tag, build 경로 실행은 source commit) 본문에 쓴다                                                                                                                                                                                                                                                                                                                                                                                   |

- Workflow 최상위 권한은 `contents: read`이고 write는 위 job에만 있다(`scripts/ci/contracts/github-workflow-trust.test.mjs`).
  Workflow 글의 신뢰 경계는 `infra/user-host/scripts/web-cd-contract.test.mjs`가 CD 공통 단계 composite action
  (`.github/actions/cd-*`)까지 펼친 글로 고정한다([API 단계 배포](./api-stage-deploy.md#workflow-구성)).
- 모든 실행은 concurrency group `user-host-production` 하나에 줄 선다(`cancel-in-progress: false`). 직접 dispatch 실행은 이
  workflow가, 상위 배포 workflow가 부른 실행은 부르는 `web` job이 그 group을 잡는다([상위 배포 workflow](./production-release-readiness.md#상위-배포-workflow)).
  `api-cd.yml`도 같은 group을 쓰므로 대기 자리 하나를 두 workflow가 나눈다. 아래 [대기 실행](#대기-실행)과
  [API 단계 배포의 대기 실행](./api-stage-deploy.md#대기-실행)을 따른다. host의 두 document는 같은 host lock을 쓰므로 web 묶음과
  API 묶음 배포가 host에서 겹치지 않는다(겹치면 늦은 쪽이 `RESULT=locked`, exit 75).
- Web 배포 입력 경로(배포 계획 `infra/release/scripts/deploy-plan.mjs`의 web 목록)는 두 Dockerfile이 복사하는 경로,
  `.dockerignore`, `apps/web/docker/**`, user host 묶음의 Web 조각(`infra/user-host/compose.yml`·`ingress/**`·`ssm/**`. 같은 구성 요소의
  `scripts/`·`test/`·`runbooks/`·README와 API 묶음 `api/**`는 빠진다)과 이
  workflow·그것이 부르는 CD 공통 단계 action(`.github/actions/cd-*`)·상위 배포 workflow다. 그 밖의 merge는 Web CD를 부르지 않는다.
- Image를 만드는 BuildKit과 SBOM scanner도 workflow `env`의 `BUILDKIT_IMAGE`·`SBOM_SCANNER_IMAGE`에 tag와 digest로 고정하고,
  Renovate custom regex manager가 갱신한다([image inventory](../../tooling/image-inventory.json)).
- `web-tls-check.yml`이 매일 공개 인증서의 남은 기간과 apex·`www` 포함을 본다(아래 [경보 대응](#경보-대응)).
- Run log와 run 요약은 저장소 설정의 보존 기간(7일) 뒤 지워진다. 남길 것(멈춘 실행의 멈춘 조건·복구 결과, 첫 실행의 공개 기록
  검사 결과)은 7일 안에 그 단계 이슈 댓글로 옮긴다. 단계 기록은 Release 본문이라 보존 기간과 상관없다.

## 첫 실행 전 Owner 확인

1. AWS document `dormduri-web-deploy`가 `main`의 `infra/user-host/ssm/dormduri-web-deploy.json`과 같다. 다르면 deploy job의
   해시 대조가 멈춘다. 고칠 때는 그 파일 내용으로 새 버전을 만들고 기본 버전으로 둔다(Systems Manager > Documents). 배포 입력
   PR이 `deploy.sh`·`rollout.sh`·`lib.sh`나 `compose.yml`을 바꾸면 그 PR이 생성본도 바꾸므로, 그 PR의 실행을 승인하기 전에 document를 먼저 갱신한다.
2. Deploy role 권한이 [`infra/aws/iam/deploy-role.permissions.json`](../../aws/iam/deploy-role.permissions.json)과 같다(provenance
   검증과 SBOM 확인이 두 repository의 manifest를 읽는다). Publish role도 그 template과 같다.
3. GitHub: environment `production`(required reviewer Owner, deployment branch `main`만), environment secret
   `AWS_DEPLOY_ROLE_ARN`, repository secret `AWS_PUBLISH_ROLE_ARN`. Landing 방문 통계를 켜려면 repository secret
   `CLOUDFLARE_WEB_ANALYTICS_TOKEN`을 넣는다(없으면 build는 성공하고 script가 없다. 다음 Web build부터 반영된다). Web Sentry는
   repository secret `SENTRY_WEB_DSN`과 environment `sentry-upload`(승인자 없음, deployment branch `main`만)의 secret
   `SENTRY_AUTH_TOKEN`·`SENTRY_ORG`·`SENTRY_WEB_PROJECT`를 쓴다([Web Sentry readiness](./components/web-sentry/readiness.md)).
4. ECR lifecycle preview로 `deploy-` image와 그 index의 하위 manifest(platform image·SBOM attestation)가 만료 대상이 아님을
   본다(Amazon ECR > Repositories > Lifecycle policy > preview). 결과만 기록하고 식별자는 적지 않는다.

## 배포

1. Web 배포 입력을 바꾼 PR이 `main`에 들어가면 상위 배포 workflow가 api·backoffice 호출 뒤 Web CD를 부른다. `build`의 배포
   판정이 배포면 `deploy`가 `production` 승인을 기다리고, runtime이 serving 기록과 같으면 승인 요청 없이 끝난다(run 요약에 이유.
   가장 최근 기록이 `maintenance`면 배포).
2. 첫 실행은 build job log를 연다. Account ID(role unique ID 앞부분 포함, `Authenticated as assumedRoleId ***…`)와 registry host가 `***`로 가려졌고 workflow artifact가 source map(`web-source-maps`, 보존 1일. 같은 run에서 API도 배포면 앞서 올린 `api-source-maps`도) 말고 없음을 본 뒤 승인한다. 같은 실행에서 API CD가 성공하지 않았으면 Auth를 여는 Web을 승인하기 전에 [User host의 Web·API·DB 경계](./release-rollback.md#user-host의-webapidb-경계)의 가입 판정 조건을 본다.
3. 승인하면 deploy job이 차례로 확인한다. 하나라도 실패하면 host에 아무것도 보내지 않는다.
   - 승인을 기다리는 동안 `main`의 배포 입력이 바뀌었는가(이 실행 commit과 `main` 끝의 배포 입력 경로 tree를 비교한다.
     `main`은 merge commit으로만 받으므로 history가 아니라 tree를 본다. 바뀌었으면 더 새 실행을 승인한다)
   - 두 digest의 attestation이 이 workflow·`refs/heads/main`·이 실행 commit에서 왔는가(`gh attestation verify`)
   - 두 image index에 SPDX SBOM attestation manifest가 있는가
   - document 해시가 저장소 생성본과 같은가
4. SendCommand는 command 단위 상태만 기다린다(node별 결과는 조회하지 않는다). Host가 health와 내부 smoke(`deploy.sh`의
   `smoke_serving`. 경로와 기대 응답은 [경로와 응답](../../user-host/README.md#경로와-응답) 원본 표와 대조된다)를 통과하면
   Success다. 새 쌍을 올리는 `deploy`는 `/privacy`·`/terms`가 API 게시본 표지를 내야 통과한다(마지막 성공본·불러올 수
   없음이면 직전 쌍으로 되돌림, [Legal 단계 배포](./legal-stage-deploy.md)). Host가 container를 바꾸는 차례는 아래
   [Web을 바꾸는 순서](#web을-바꾸는-순서)다.
5. 밖에서 같은 경로표로 외부 smoke(`infra/user-host/scripts/external-smoke.mjs`)를 돌린다. 인증서도 검증한다. `deploy`면 이어서 점검 계정으로
   로그인 흐름과 운영 화면, 실시간 연결을 본다([운영 화면 점검](./components/auth/synthetic-accounts.md#운영-화면-점검)).
6. 성공하면 tag·record job이 deploy image tag와 Release를 남긴다. Release의 `components`는 `미판정`으로 시작한다. Operator가
   evidence(이 run, ECR attestation manifest, 경보 확인)를 본 뒤 Release 본문을 고친다. 증거가 빠진 component는 `PASS`로 적지
   않는다.
7. 첫 실행 뒤에는 그 run log·Release·attestation을 내려받아 `node infra/release/scripts/public-record-scan.mjs <파일>`
   로 검사하고(exit 0이어야 한다) 그 실행의 workflow artifact가 source map(`web-source-maps`. 같은 run에서 API도 배포면 `api-source-maps`도) 말고 없는지 본다. Attestation API 응답의 `bundle_url`은 GitHub이
   요청자에게 주는 임시 다운로드 링크라 지우고 검사한다. 성공한 실행의 run 요약은 record job이 Release 본문과 같은 stage record를
   붙인 것이고 workflow 안에서 같은 scanner를 거친다(API로 내려받을 수 없다). 실패한 실행의 stop condition 요약은 run 화면에서
   본다. Run log는 7일 뒤 지워지므로 그 안에 한다. 내려받은
   파일은 `.artifacts/` 아래에 두고 Git에 넣지 않으며, 검사 결과(exit와 건수)만 단계 이슈 댓글에 적는다.

## Web을 바꾸는 순서

`deploy`와 `rollback`은 새 Web을 지금 Web 옆에 띄워 확인한 뒤 ingress가 보낼 곳만 바꾼다(`order=rolling`). SSM 출력에 순서를 적은
`ROLLOUT order=… orderReason=…` 줄과 단계마다 `ROLLOUT step=<이름> ok|failed` 줄이 나온다. 실패하면 지금 Web이 그대로 돈다.

| 차례 | `step`                     | 하는 일                                                                                                                                                                              |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | `pin-current`              | ingress가 보낼 곳을 지금 Web container 이름으로 고정하고 확인 listener의 답으로 확인한다                                                                                             |
| 2    | `start`                    | 새 Web container를 둘째 고정 주소로 옆에 띄우고 healthy를 기다린다                                                                                                                   |
| 3    | `direct-smoke`             | ingress container에서 새 Web으로 직접 `/`·`/privacy`·`/terms`를 본다. `deploy`는 문서 출처 표지까지 본다                                                                             |
| 4    | `switch`                   | 보낼 곳을 새 Web 이름으로 바꾼다. ingress image의 내용이 떠 있는 것과 같으면 reload만 하고, 다르면 ingress container를 바꾼다                                                        |
| 5    | `host-smoke`               | host 안 smoke를 본다. 통과하면 `current`를 바꾼다                                                                                                                                    |
| 6    | `retire-old`               | 35초 뒤 옛 Web을 멈추고 지운다. 실패해도 배포는 성공이고 다음 배포가 지운다                                                                                                          |
| 실패 | `switch-back`·`remove-new` | 4·5가 실패하면 보낼 곳과 ingress를 지금 쌍으로 되돌린다. 2~5가 실패하고 지금 Web이 요청을 받으면 새 Web을 지운다. 되돌아간 것을 확인하지 못하면 아래 옛 순서로 지금 쌍을 다시 띄운다 |

- Ingress 내용이 같은 배포는 요청도 실시간 연결도 끊지 않는다. Image digest는 build마다 달라지므로 document가 image 설정과 파일 내용을 견준다.
  `RESULT` 줄과 기록의 ingress digest는 보낸 값이고, 떠 있는 container는 내용이 같은 앞 digest일 수 있다.
- Ingress 내용이 바뀐 배포는 ingress container를 바꾸는 동안만 끊긴다(로컬 측정 0.2초 안팎). 열린 실시간 연결은 이때 한 번 끊기고
  브라우저가 스스로 다시 붙는다([실시간 연결](../../../apps/web/src/realtime/README.md)).
- 그 배포가 `switch`부터 실패하면 ingress를 앞 것으로 한 번 더 바꾸므로 0.3초 안팎씩 두 번 끊기고, 그 사이(로컬 측정 7~18초) 확인에 실패한 새
  Web이 답한다. 새 ingress container가 아예 뜨지 않으면 되돌릴 때까지 이어서 끊긴다(로컬 측정 4초, 기다리는 상한은 60초다). `start`나
  `direct-smoke`에서 실패한 배포는 끊기지 않는다.
- 2~6 동안 Web이 둘 떠 있어 memory를 Web 하나 몫(상한 320MiB)까지 더 쓰고, 배포가 35초쯤 길다.

아래에 하나라도 걸리면 Web과 ingress를 함께 다시 만드는 옛 순서로 간다(`order=stop-first`). 그동안(로컬 측정 2초 안팎) 공개 주소가 끊긴다.

| `orderReason`               | 뜻                                                                           |
| --------------------------- | ---------------------------------------------------------------------------- |
| `no-recorded-web`           | 기록(`current`)의 Web이 떠 있지 않음(첫 배포, `maintenance` 뒤)              |
| `maintenance`               | 점검 flag가 남은 채 Web이 떠 있음(점검 mode에 들어가다 끊긴 host)            |
| `current-not-healthy`       | 지금 Web이 healthy가 아님                                                    |
| `ingress-without-route`     | 떠 있는 ingress가 보낼 곳 파일을 읽지 않는 옛 판(이 순서를 처음 올리는 배포) |
| `new-ingress-without-route` | 띄울 ingress가 그 파일을 읽지 않는 옛 판(이 순서가 없던 쌍으로 되돌릴 때)    |
| `low-memory`                | host의 `MemAvailable`이 512MiB보다 적음                                      |
| `containers-unknown`        | Web container 상태를 읽지 못함                                               |

배포가 중간에 끊겨 Web이 둘 남으면 다음 `deploy`나 `rollback`이 보낼 곳을 기록의 Web으로 고정한 뒤 나머지를 지운다. 복구는 원하는 쌍을 다시
보내는 것이다.

이 순서를 담은 document로 처음 배포할 때는 떠 있는 ingress가 아직 옛 판이라 `order=stop-first orderReason=ingress-without-route`가 맞고,
그다음 배포부터 `order=rolling`이다. 앞 판 document로 되돌려 배포하려면 Web container가 하나이고
`/opt/dormduri/mode/web-upstream.conf`가 없는지 먼저 본다(둘이면 지금 판으로 지금 쌍을 `deploy`해 정리한다).

## 대기 실행

- 실행 중인 배포가 끝나기 전에 시작한 실행은 대기(`pending`)한다. 대기 실행이 이미 있으면 GitHub가 그것을 취소하고 새 실행이
  자리를 잡는다. 승인을 기다리는 실행도 group을 잡고 있다고 본다(근거와 확인 방법은
  [API 단계 배포의 대기 실행](./api-stage-deploy.md#대기-실행)).
- 승인 대기 중인 실행보다 더 새 실행이 있으면 옛 실행을 거절(Reject)한다. 잘못 승인해도 deploy job의 "더 새 변경" 확인이
  host에 보내기 전에 멈춘다.
- Rollback dispatch가 급하면 승인 대기 중인 실행(상위 배포 workflow가 부른 실행 포함)을 먼저 거절한다. 그렇지 않으면 dispatch가
  그 뒤에서 기다린다.
- Job이나 실행을 취소했으면 다음 실행 전에 Systems Manager > Run Command > Command history에서 마지막 command가 끝났는지
  본다. 취소해도 host의 command는 끝까지 돌 수 있고, 그동안 다음 command는 host lock으로 exit 75가 된다.

## 재배포, rollback, 점검 mode

Actions > Web CD > Run workflow에서 branch `main`을 고르고 `action`과 digest 쌍을 넣는다. 쌍은 Release 단계 기록의 `images`나
`previous_safe`에서 복사한다. Dispatch는 build와 attestation 생성을 하지 않고, 두 digest의 attestation source commit이 같고 그
commit의 배포 기록 쌍이 입력과 같을 때만 진행한다. 그래서 기록이 없는 쌍(로컬 build, 섞은 쌍)은 SendCommand 전에 거부된다.
대조하는 기록은 `deploy-web-*` Release의 최근 100개(API Release는 세지 않는다) 안에서 tag가 그 source commit을 가리키는 것, 곧 그 쌍을 만든 build 경로 실행의 기록이다. Dispatch
기록의 tag는 실행한 `main` commit에 붙으므로 그 쌍을 보증하지 않는다.

| `action`      | 넣는 쌍                                             | 결과                                                                                                                                                 |
| ------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rollback`    | 가장 최근 deploy·rollback Release의 `previous_safe` | 그 쌍으로 되돌린다. host와 기록 모두 직전 쌍을 비우므로 그보다 이전으로 가려면 그 Release의 쌍을 `deploy`로 다시 올린다                              |
| `deploy`      | 기록이 있는 아무 쌍                                 | 그 쌍을 다시 올린다. 지금 쌍과 다르면 지금 쌍이 새 `previous_safe`가 된다. 점검 mode도 끝난다                                                        |
| `maintenance` | 기록이 있는 쌍(보통 지금 쌍)                        | 모든 공개 경로가 '점검 중' 503(화면은 HTML, `/api/**`는 JSON)이 되고 Web을 내린다(그 쌍의 ingress만 쓴다). 끝내려면 지금 쌍을 `deploy`로 다시 올린다 |

Host는 `rollback` 입력이 host의 직전 쌍과 같을 때만 받는다. 기록의 `previous_safe`와 host의 직전 쌍은 멈춘 실행 뒤에 어긋날 수
있다. 예를 들어 CD가 외부 smoke 실패로 자동 되돌린 뒤에는 host가 직전 쌍을 비웠지만 그 실행은 Release를 남기지 않는다. 그때
`rollback`은 host가 exit 2로 거부하고 아무것도 바꾸지 않는다. 원하는 Release의 `images` 쌍을 `deploy`로 올린다.

## 실패 대응

- 멈춘 실행은 run 요약의 "Web CD stopped" 절에 단계별 결과를 남긴다. 단계 기록(Release)은 만들지 않는다. Run 요약은 7일 뒤
  지워지므로 host가 바뀐 실행(자동 되돌림·점검 mode 포함)은 그 절과 host `RESULT=` 줄을 7일 안에 단계 이슈 댓글로 옮긴다.
- Host command가 Success가 아니면 지금 쌍이 그대로 돌거나 host가 스스로 직전 쌍으로 되돌렸거나(첫 배포는 점검 mode) 입력을 거부했다. 결과는
  Systems Manager > Run Command > Command history의 그 command 출력 `RESULT=` 줄이다(exit 2 입력 거부, exit 75 다른 실행이
  host lock을 잡음, 그 밖은 자동 복귀 결과). Host log는 Session Manager로 root 전용 log를 본다.
- 외부 smoke가 실패하면 deploy job이 기록의 직전 쌍으로 `rollback`을 보낸다. 직전 쌍이 없거나 host가 그 rollback을 받지
  않으면(기록과 host 상태가 어긋남, 직전 쌍 기동 실패) `maintenance`를 보내 실패한 쌍을 계속 내보내지 않는다. 결과는 run 요약의
  `recovered:` 줄이다. 로그인 흐름과 운영 화면의 실패도 같은 되돌림이고, 원인은
  [경보 대응](./components/auth/synthetic-accounts.md#경보-대응)의 분류로 본다. Maintenance까지 실패했으면 아래 [Break-glass](#break-glass)로 간다.
- Host는 바뀌었는데 `tag`나 `record` job이 실패했으면 그 실행의 Re-run failed jobs로 다시 돌린다. 두 job은 이미 붙인 tag와 이미
  만든 Release를 건너뛴다. 다시 실패하면 기록이 host보다 늦은 상태다. 다음 build 경로 배포의 자동 되돌림은 위처럼 점검 mode로
  떨어질 수 있으므로, 원인을 고친 뒤 지금 `main`에서 실행 종류별로 기록과 host를 맞춘다.
  - dispatch `deploy`·`rollback`: 그 실행이 host에 올린 쌍(입력 쌍)을 `deploy`로 다시 보낸다. 같은 쌍이라 host는 직전 쌍을
    그대로 두고 기록만 생긴다. 가장 최근 Release의 쌍을 올리면 방금 한 동작이 되돌려진다. `rollback` 뒤에는 새 기록의
    `previous_safe`가 되돌리기 전 쌍으로 남지만 host는 직전 쌍을 비웠다.
  - dispatch `maintenance`: 점검 mode 기록은 지금 쌍·직전 쌍 계산에 들지 않으므로 다시 보내지 않고 이슈 댓글에 동작과 쌍을
    남긴다.
  - build 경로 실행: 새 쌍은 기록이 없어 dispatch 대조를 통과하지 못하므로 가장 최근 Release의 `images` 쌍을 `deploy`로 올리고, 그
    변경은 다음 승격으로 다시 올린다(serving 기록이 옛 commit이라 계획이 Web CD를 다시 부른다). 그 실행이 이 commit의
    `sha-<commit>` image를 이미 push했으므로 `main`이 아직 이 commit이면 강제 배포는 tag immutability로 push에서 멈춘다. `main`이
    다른 commit으로 움직인 뒤에는 강제 배포도 된다. host의 직전 쌍은 그 새 쌍이 된다.
  - 어느 경우든 지금 쌍은 기록과 host가 같아진다. 직전 쌍은 `rollback`·build 경로 경우에 다음 배포까지 다를 수 있고, 기록의
    `previous_safe`로 `rollback`하면 host가 exit 2로 거부하고 바뀌지 않는다. 다음 배포부터 둘이 다시 같다.
- `record` job이 `HTTP 403: Resource not accessible by integration`으로 실패했으면 실행이 만들어진 뒤 record job 전에(줄 대기·
  승인 대기·deploy 중) `main`에 workflow 파일 변경이 들어와 실행 commit의 workflow가 `main`(default branch)과 달라진 것이다.
  그런 commit에 tag·Release를 만들려면 Workflows 권한이 필요한데 `GITHUB_TOKEN`에는 없어서 다시 돌려도 같다. 고칠 원인이 없으므로
  바로 위 실행 종류별 대응으로 맞춘다.
- 첫 배포가 실패하면 host는 점검 mode로 멈춘다. 원인을 고친 PR을 다시 `main`에 넣는다.
- Provenance·SBOM·기록 대조·document 해시에서 멈추면 host는 바뀌지 않았다. 다른 workflow나 로컬에서 만든 image, 기록이 없는
  쌍, document 갱신 누락이 흔한 원인이다.

## 경보 대응

- `web-tls-check` 실패(남은 기간 21일 미만, apex·`www` 누락): Session Manager로 host에 들어가 certbot 갱신 timer와 마지막 갱신
  log를 본다. 갱신 뒤 deploy hook이 ingress를 reload한다. 공개 저장소의 예약 workflow는 60일 동안 저장소 활동이 없으면 꺼지므로
  Actions에서 꺼졌는지도 본다.
- 외부 가용성 alarm(Route 53 health check → `us-east-1` CloudWatch alarm → SNS email): 로컬에서
  `node infra/user-host/scripts/external-smoke.mjs --mode=serving`으로 경로별 응답을 본다. '일시적 오류' 503이면 Web이 응답하지
  않는 것이므로 Session Manager로 container 상태를 보고, 고칠 수 없으면 `rollback`이나 `maintenance`를 dispatch한다.

## Break-glass

- Host 접근은 Session Manager가 기본이다. SSH는 Owner가 Lightsail browser SSH 허용 규칙을 잠시 켠 뒤 끝나면 지운다(22는 평소
  닫힘).
- CD가 동작하지 않으면 Owner가 Systems Manager > Run Command에서 document `dormduri-web-deploy`를 배포 대상 tag로 직접 보낼 수
  있다. 쌍은 Release 기록에 있는 것만 쓴다. 이 실행은 Release를 남기지 않으므로, 끝나면 이슈 댓글에 동작과 쌍을 적고 CD가
  돌아오면 지금 쌍을 `deploy`로 다시 올려 기록과 host 상태를 맞춘다.
- Host에서 손으로 container나 `/opt/dormduri/state`를 바꿨으면 같은 방법으로 기록과 맞춘다.
