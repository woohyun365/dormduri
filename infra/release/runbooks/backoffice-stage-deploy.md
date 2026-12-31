# 백오피스 단계 배포

백오피스 단계(백오피스 host에 admin ingress·`backoffice-web`·`backoffice-api`·Alloy 묶음을 올리는 단계)의 배포·재배포·rollback·
내림, 운영자 접속, 첫 owner 등록 code, 앱 밖 owner 명령, 경보 대응, 비상 절차다. 실행은 GitHub Actions workflow
[`backoffice-cd.yml`](../../../.github/workflows/backoffice-cd.yml)이 하고, host에서 할 일은 SSM Command document
`dormduri-backoffice-deploy`·`dormduri-backoffice-bootstrap-owner`·`dormduri-backoffice-owner-recovery`([백오피스 host 묶음](../../backoffice-host/README.md#백오피스-host-묶음))가
정한다. 신뢰 구조(승인 뒤 배포 전용 job, OIDC 단기 role, provenance, mask, 단계 기록)는 [API 단계 배포](./api-stage-deploy.md)와
같고, 이 문서는 다른 점과 백오피스 고유 절차를 적는다. 단계 기록 형식은
[단계 배포 기록](./production-release-evidence.md#단계-배포-기록)이, 백오피스 규칙은
[운영자 접근 정책](../../../docs/policies/operator-access.md)이 소유한다.

공개 저장소라 log·run 요약·Release·이슈·노트에 AWS account ID(registry host·ARN·role unique ID 포함), IP, node·instance ID,
email, secret 값, 등록 code·재설정 code, DB 연결 문자열을 쓰지 않는다([식별자 규칙](../../README.md#식별자-규칙)). 이
workflow는 Secrets Manager와 운영 DB에 닿지 않는다(build job의 PostgreSQL service는 Prisma 생성에만 쓰는 일회용 DB다). 백오피스
API는 migration을 실행하지 않는다. 운영 DB schema는 `api-cd`만 바꾼다.

## Workflow 구성

| Job      | 실행 조건                                                                                              | 권한·principal                                                                    | 하는 일                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `build`  | 상위 배포 workflow가 build 경로로 부름(`main` push에서 백오피스 배포 입력 경로가 바뀜, 또는 강제 배포) | `id-token: write`, 백오피스 publish role(repository secret)                       | API CD와 같은 격리 container에서 Prisma client·TypedSQL 생성, `apps/backoffice-api/docker/Dockerfile`·`apps/backoffice-web/docker/Dockerfile`의 `runtime` target, admin ingress(`infra/backoffice-host/ingress/Dockerfile`)와 백오피스 관측 설정 image(`infra/backoffice-host/alloy/Dockerfile`)를 SBOM과 함께 OCI layout으로 build, image filesystem secret scan, 배포 판정(runtime이 serving 기록과 같으면 publish role·push 없이 끝남), digest 그대로 ECR `dormduri/backoffice-api`·`dormduri/backoffice-web`·`dormduri/backoffice-ingress`·`dormduri/backoffice-observability-config`에 push |
| `schema` | build 경로, build 성공과 배포 판정 배포                                                                | `contents: read`                                                                  | schema gate: 마지막 build 경로 API 배포 기록(`deploy-api-*` Release, 실행 경로 `build`)의 source commit의 `packages/database/prisma`가 이 commit과 같을 때만 지나고 다르면 멈춘다. 상위 배포 workflow가 api 뒤에 부르므로 기다리지 않는다. rollback·dispatch 기록은 schema를 바꾸지 않아 세지 않는다(`infra/backoffice-host/scripts/schema-gate.mjs`)                                                                                                                                                                                                                                            |
| `deploy` | build 성공·배포 판정 배포·schema 통과, 또는 `main`의 dispatch. 승인                                    | `id-token: write`·`attestations: write`, 백오피스 deploy role(environment secret) | environment `production-backoffice` 승인 뒤 더 새 변경 확인, provenance 생성(build 경로만)·검증, SBOM 확인, 배포 기록으로 직전 묶음 계산, document 해시 대조, SendCommand. 외부 smoke는 없다(공개 주소 없음). host 안 smoke 결과가 command Success에 든다                                                                                                                                                                                                                                                                                                                                        |
| `tag`    | deploy 성공, 동작이 `maintenance`가 아님                                                               | `id-token: write`, 백오피스 publish role                                          | 배포한 묶음에 `deploy-<UTC YYYYMMDD>T<HHmm>-<run>`(build 경로는 `b<상위 workflow run>`) image tag를 더한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `record` | deploy 성공(tag 결과와 상관없이)                                                                       | `contents: write`                                                                 | 단계 기록(`stage: backoffice`, smoke 칸은 `host smoke (backoffice): SSM command Success`)을 공개 기록 scanner로 검사한 뒤 run 요약과 Release `deploy-backoffice-<UTC YYYYMMDD>-<run>`(build 경로는 `b<상위 workflow run>`, 실행 경로·runtime manifest 줄 포함) 본문에 쓴다                                                                                                                                                                                                                                                                                                                       |

- Workflow 최상위 권한은 `contents: read`이고 write는 위 job에만 있다(`scripts/ci/contracts/github-workflow-trust.test.mjs`).
  Workflow 글의 신뢰 경계는 `infra/backoffice-host/scripts/backoffice-cd-contract.test.mjs`가 CD 공통 단계 composite action
  (`.github/actions/cd-*`)까지 펼친 글로 고정한다([API 단계 배포](./api-stage-deploy.md#workflow-구성)).
- 백오피스 role은 user host role과 나뉜다. Publish role은 네 백오피스 repository(앱 image 셋과 관측 설정 image)만 push·retag하고, deploy role은 environment
  `production-backoffice`에서만 `dormduri-backoffice-deploy` document를 배포 대상 tag `dormduri-deploy-target=backoffice-app`의
  node에 보낸다. 첫 owner 등록 code document는 어느 CD role도 보내지 못한다(Owner 관리 권한만). 정책 원본은
  [`infra/aws/iam/backoffice-*`](../../aws/iam/)이고 `infra/aws/scripts/policy-templates.test.mjs`가 고정한다.
- 배포 입력 경로(배포 계획 `infra/release/scripts/deploy-plan.mjs`의 backoffice 목록)는 두 Dockerfile이 복사하는 경로(`apps/backoffice-*/**`, `packages/{database,shared,tsconfig,
eslint-config}/**`, `packages/legal/{contract,util}/**`, `packages/{profile,account,notifications,product-metrics}/contract/**`, `packages/{retention,notifications,support,account}/data-access/**`, root manifest·lockfile, `.dockerignore`, `apps/api/docker/rds-ca-bundle.sha256`), 백오피스 host 묶음(`infra/backoffice-host/compose.yml`·`alloy/**`·`ingress/**`·`ssm/**`. 같은
  구성 요소의 `scripts/`·`test/`·`runbooks/`·README는 빠진다),
  deploy document가 담는 `infra/user-host/api/ssm/secret_bundle.py`, 이 workflow·그것이 부르는 CD 공통 단계 action
  (`.github/actions/cd-*`, 외부 smoke·되돌림 둘은 쓰지 않음)·상위 배포 workflow다. Concurrency group은 `backoffice-host-production`
  이라 user host 배포(`user-host-production`)와 서로 기다리지 않는다. 직접 dispatch 실행은 이 workflow가, 상위 배포 workflow가 부른
  실행은 부르는 `backoffice` job이 그 group을 잡는다.

## Host가 하는 일

Document 원본은 [`infra/backoffice-host/ssm/deploy.sh`](../../backoffice-host/ssm/deploy.sh)다. 순서와 멈춤:

1. 입력 검사(action·digest 넷: 앱 image 셋과 백오피스 관측 설정 image, exit 2)와 host lock(`/opt/dormduri/state/lock`, 다른 실행이 잡았으면 exit 75). 첫 owner 등록 code
   document도 같은 lock을 쓴다.
2. [Docker Engine 하한](#docker-engine-하한) 확인. 하한 밖이면 image를 받기 전에 exit 2로 멈춘다.
3. 세 image를 digest로 받고 Secrets Manager `/dormduri/production/backoffice`를 꺼내 key 열둘을 UID 10001 소유 0400
   release(디렉터리 0500)로, Alloy가 읽는 셋(metrics token, 수신 주소·token)을 root 소유 0400 사본으로 설치한다. API container는
   그 가운데 열 파일만 파일 단위로 mount한다. 여기까지 실패하면 지금 묶음은 그대로 돈다.
4. 새 release 디렉터리(compose·기록)로 세 service를 `up --wait`한 뒤 host 안 smoke를 본다: Host `localhost:4300`의
   `/login` 200, 다른 Host(`127.0.0.1:4300`) 421, 다른 Origin의 BFF 상태 변경 403과 고정 origin header의 통과, API metrics가 token이
   있을 때만 열림, 묶음이 host에 publish한 것이 `127.0.0.1:4300` 하나뿐, API container 안에서 DB URL 셋이 각자의 LOGIN user로
   접속해 허용 읽기 하나가 되고 거부 읽기 하나가 막힘(`dist/cli/database-login-smoke.js`, 읽기 전용이고 행을 읽지 않음). 이 명령이
   없는 옛 image로 되돌릴 때는 DB 접속 확인을 건너뛴다. 이어서 [조회 비밀 확인](#조회-비밀-확인)을 한다.
5. 실패하면 직전 묶음으로 다시 띄우고(`reason=rolled-back-to-current`), 직전이 없으면 세 service를 내린 채 둔다
   (`reason=entered-maintenance`, 운영자 접속 닫힘). 성공하면 기록(`current`·`previous`)을 바꾸고, 관측 설정 image를
   `/opt/dormduri/observability/config/<digest>/`에 펼쳐 그 판 조각(`compose.images.yml`)으로 Alloy를 다시 띄운다(fail-open, 실패는
   RESULT 줄 `observability=failed`로만 남는다). Alloy 설정과 Alloy image 판은 document가 아니라 관측 설정 image가 싣는다.

실제 동작은 `infra/backoffice-host/scripts/ssm-document-runtime.mjs`가 일회용 container에서 가짜 docker·aws·curl로 위 경로를
돌려 판정하고(`pnpm infra:check` runtime gate), admin ingress의 Host·header 경계는 `infra/backoffice-host/scripts/ingress-smoke.mjs`가
실제 nginx로 본다.

## Docker Engine 하한

Admin ingress는 host `127.0.0.1:4300`에만 publish한다. Lightsail 방화벽은 같은 계정의 사설 IP traffic을 거르지 않으므로(F7),
같은 network의 다른 host가 loopback publish port로 직접 route하는 길은 Docker가 막아야 한다.

- Docker Engine 28.0.0 release note: "Fix a security issue that was allowing neighbor hosts to connect to ports mapped on a loopback
  address." 그리고 port publishing 문서: "In releases older than 28.0.0, hosts within the same L2 segment (for example, hosts connected
  to the same network switch) can reach ports published to localhost." 그래서 하한은 Docker Engine 28이다.
- 그 보호는 iptables `raw` table 규칙이다. 끄는 설정이 셋 있다: daemon option `"allow-direct-routing": true`, 환경 변수
  `DOCKER_INSECURE_NO_IPTABLES_RAW`(28.0.2 release note: "When enabled, Docker will not create rules in the iptables `raw` table."),
  `iptables: false`. nftables backend는 29.0.0에서 실험 기능이다("Experimental support for nftables can now be enabled by setting
  Docker daemon's `firewall-backend` option to `nftables`.").
- Document는 Engine major가 28 미만, firewall backend가 `iptables`가 아님, 설정 파일(dockerd 명령줄의 `--config-file`, 없으면
  `/etc/docker/daemon.json`)의 `allow-direct-routing: true`·`iptables: false`·`ip6tables: false`, dockerd 명령줄의
  `--allow-direct-routing`·`--iptables=false`·`--ip6tables=false`, dockerd 환경의 `DOCKER_INSECURE_NO_IPTABLES_RAW` 가운데 하나라도
  있으면 아무것도 바꾸기 전에 멈춘다(`reason=docker-engine-below-28`·`docker-firewall-backend`·`docker-daemon-config`). Compose 계약 test는 bridge network에
  보호를 끄는 driver option(`gateway_mode`·`trusted_host_interfaces` 등)이 없음을 고정한다.
- Document가 배포마다 하한을 보므로 host의 지금 판은 따로 적지 않는다. Engine을 올릴 때는 그 판의 release note에 이 보호를
  약하게 하는 항목이 없는지 본다(29.x release note에는 없다, 2026-11-22 확인).

## 첫 실행 전 Owner 확인

1. ECR repository `dormduri/backoffice-api`·`dormduri/backoffice-web`·`dormduri/backoffice-ingress`·
   `dormduri/backoffice-observability-config`가 있다(tag immutability, scan on push,
   [`infra/aws/ecr/lifecycle-policy.json`](../../aws/ecr/lifecycle-policy.json)).
2. 백오피스 publish·deploy role이 [`backoffice-publish-role.*`](../../aws/iam/backoffice-publish-role.permissions.json)·
   [`backoffice-deploy-role.*`](../../aws/iam/backoffice-deploy-role.permissions.json)과 같다(trust `sub`은 publish가
   `ref:refs/heads/main`, deploy가 `environment:production-backoffice`이고 둘 다 `backoffice-cd.yml`). 백오피스 host role
   (`dormduri-backoffice-host-ssm`)에 [`backoffice-host-role.ecr-pull.json`](../../aws/iam/backoffice-host-role.ecr-pull.json)과
   [`backoffice-host-role.secrets-read.json`](../../aws/iam/backoffice-host-role.secrets-read.json)을 더했다. 백오피스 host에 tag
   `dormduri-deploy-target=backoffice-app`을 붙였다(`user-app`이 아님).
3. GitHub: environment `production-backoffice`(required reviewer Owner, deployment branch `main`만, admin bypass off), 그 environment
   secret `AWS_BACKOFFICE_DEPLOY_ROLE_ARN`, repository secret `AWS_BACKOFFICE_PUBLISH_ROLE_ARN`
   ([원격 저장소 설정](../../../docs/development/github/remote-repository-settings.md)). Environment는 `backoffice-cd.yml`이 든 `main`
   승격보다 먼저 만든다.
4. AWS document `dormduri-backoffice-deploy`·`dormduri-backoffice-bootstrap-owner`·`dormduri-backoffice-owner-recovery`를 `main`의
   `infra/backoffice-host/ssm/*.json`으로 만든다. Compose 파일은 deploy document가 싣고 host에 쓰므로 `compose.yml`을 바꾼 묶음을
   배포하기 전에 deploy document를 갱신한다. `secret_bundle.py`를 바꾼 PR은 API document·host 도구 document와 백오피스
   deploy document를 함께 바꾸므로 셋을 함께 갱신하고, host 도구 document는 API 배포 전에 user host에 보낸다
   ([Host 도구 document](./api-stage-deploy.md#host-도구-document)).
5. Secrets Manager `/dormduri/production/backoffice`의 key 열둘이 [Secrets Manager checklist](../../aws/secrets-manager-checklist.md)와
   같다. Key 목록이 바뀐 변경이면 key와 4의 deploy document를 같은 때 바꾼다(한쪽만 바뀌면 `secret-invalid`로 멈춘다). 관측 secret 묶음 `/dormduri/production/observability`에 `BACKOFFICE_HOST_PRIVATE_IP`·`BACKOFFICE_INGEST_TOKEN` 둘을 더했고,
   그 token이 백오피스 묶음의 `OBSERVABILITY_INGEST_TOKEN`과 같다. 둘이 없으면 user host 수신 gateway가 모두 거부한다(백오피스
   경보가 오지 않음).
6. User host에 수신 gateway(`obs-gateway`)가 든 API 묶음이 배포돼 있다(`api-cd`가 먼저). User host Lightsail 방화벽은 9480을 열지
   않는다(백오피스 host가 사설 IP로 닿는다).
7. Bootstrap SQL 재실행으로 `dormduri_backoffice`·`dormduri_backoffice_retention`·`dormduri_backoffice_disclosure` LOGIN user가
   있고 묶음의 세 URL이 그 user와 `sslmode=verify-full`을 쓴다([DB operator scripts](../../database/README.md)). master 사용은 #883에 댓글로 남긴다.
8. 백오피스 host에 AWS CLI v2가 있다(user host 준비와 같은 snap `aws-cli --classic`, `/usr/local/bin/aws`). Document는 image를
   받기 전에 `aws sts get-caller-identity`로 host role credential을 보므로 CLI가 없으면 `reason=sts`로 멈춘다(host는 그대로).
9. Identity Center에 운영자 permission set이 있고 Owner에게 할당돼 있다. 대상은 배포 대상 tag `dormduri-deploy-target=backoffice-app`
   node뿐이고, 문서는 `AWS-StartPortForwardingSession`(백오피스 화면)과 `AWS-StartPortForwardingSessionToRemoteHost`(사람 DB 조회)
   둘뿐이며, node·RDS endpoint 조회와 자기 session 종료·재개만 더한다. 관리 permission set은
   `AWS-StartPortForwardingSessionToRemoteHost`를 Deny해 사람 DB 조회가 user host를 거치지 않는다. 바꾼 날과 내용(식별자 없이)은
   #883에 댓글로 남긴다.

## 배포

1. 백오피스 배포 입력을 바꾼 PR이 `main`에 들어가면 상위 배포 workflow가 api 호출 뒤 Backoffice CD를 부른다. `build`의 배포
   판정이 배포면 `schema`가 schema gate를 보고, 지나면 `deploy`가 `production-backoffice` 승인을 기다린다. runtime이 serving 기록과
   같으면 승인 요청 없이 끝난다(가장 최근 기록이 `maintenance`면 배포). 같은 승격이 schema를 바꿨으면 api 승인·배포가 먼저 끝나야 gate가 지난다.
2. 첫 실행은 build job log를 연다. Account ID와 registry host가 `***`로 가려졌고 workflow artifact가 없음(같은 run에서 API도 배포면
   앞서 올린 source map `api-source-maps`만 있음)을 본 뒤 승인한다.
3. 승인하면 deploy job이 더 새 변경, attestation, SBOM, 배포 기록, document 해시를 차례로 본다. 하나라도 실패하면 host에
   아무것도 보내지 않는다.
4. SendCommand는 command 단위 상태만 기다린다. Host가 [Host가 하는 일](#host가-하는-일)을 끝까지 통과하면 Success다.
5. 성공하면 tag·record job이 image tag와 Release를 남긴다. Release의 `components`는 `미판정`으로 시작한다. Operator가 host RESULT 줄의
   `observability` 값과 Grafana의 백오피스 log·지표(`service=~"backoffice-.*"`)를 본 뒤 고친다.

## 운영자 접속

- 접속은 SSM 포트 포워딩 하나다: Owner 노트북 `localhost:4300` → 백오피스 host `127.0.0.1:4300` → admin ingress → Web → API.
  운영자 permission set(첫 실행 전 확인 9)의 단기 credential로
  `aws ssm start-session --target <node> --document-name AWS-StartPortForwardingSession --parameters '{"portNumber":["4300"],"localPortNumber":["4300"]}'`
  (대상 node는 console에서 고르고 기록하지 않는다). 사람 DB 조회도 같은 permission set으로 백오피스 host를 거친다
  ([백업·복구](../../database/runbooks/backup-restore.md#실행-경로)).
- 주소창은 `http://localhost:4300`만 쓴다. WebAuthn RP ID가 `localhost`이고 BFF가 Origin·Host를 port까지 정확히 대조하므로 다른
  이름·port(`127.0.0.1:4300`, 다른 local port)는 421이거나 상태 변경이 403이다.
- 백오피스 전용 browser profile을 쓰고(확장 프로그램 없음) 그 profile에서는 다른 사이트와 다른 port의 `localhost` 앱을 열지 않는다.
  Cookie는 port를 가리지 않아 같은 profile의 `localhost` 개발 서버에도 백오피스 session cookie가 간다. 끝나면 로그아웃하고
  session을 닫는다.
- Passkey는 기기를 잃어도 남는 곳(OS 계정에 동기화되는 저장소)에 두거나 내 보안 설정에서 둘 이상 등록한다. 한 browser profile에만
  둔 passkey는 그 profile을 지우면 사라지고, 그때는 복구 로그인으로 새 passkey만 등록할 수 있다.
- 로그인 화면은 잘못된 비밀번호·잠긴 계정·없는 계정에 같은 문구를 낸다. 잠금은 `BackofficeAccountLocked`로 알고 15분 기다린다(잠긴 동안의 시도는
  감사 기록에 `거부` 줄로 남고, 화면에서는 잠금이 풀린 뒤에 본다). 역할을 회수하면 대상 계정의 session이 모두 끝난다(자기 역할 회수면 지금 session도 끝나 다시 로그인한다).

## 첫 owner 등록 code

1. 활성 계정이 없을 때만 Owner가 자기 관리 권한으로 Systems Manager > Run Command에서 `dormduri-backoffice-bootstrap-owner`를
   백오피스 host에 보낸다(email·표시 이름 parameter). 15분 일회용 code는 그 command의 표준 출력(SSM 결과)에만 나온다. host log와
   docker log에는 남지 않는다(one-off의 log driver none, Alloy 수집 밖).
2. 바로 포트 포워딩으로 접속해 code로 등록하고 passkey·TOTP를 등록한다. 복구 code와 TOTP 비밀 사본은 오프라인(종이·암호화된
   오프라인 저장소)에만 두고 이 저장소·이슈·노트에 쓰지 않는다. `BACKOFFICE_TOTP_ENCRYPTION_KEY`의 Owner 오프라인 사본도 같다.
3. 비밀번호·passkey 단계를 마쳐 계정이 생기면 `BackofficeBootstrapOwnerUsed` critical 경보가 온다(정상, 그 뒤 TOTP 확인과 복구 code
   저장이 이어진다). 경보 시각과 등록 시각이 맞는지 본다.
4. 첫 초대 전 선행(Owner 2026-11-22 Q4): [앱 밖 owner 명령](#앱-밖-owner-명령)의 document를 만들고 시험 실행의 거절까지 확인하기 전에는 다른 운영자를
   초대하지 않는다. 그 전에 앱 밖에서 owner를 회수하는 길은 [Break-glass](#break-glass)의 master 경계뿐이다.

## 앱 밖 owner 명령

앱 안의 절차로 풀 수 없을 때만 Owner가 자기 관리 권한으로 Systems Manager > Run Command에서 `dormduri-backoffice-owner-recovery`를
백오피스 host에 보낸다(parameter `action`과 대상 `email`). 배포 role과 운영자 permission set은 이 document를 보낼 수 없다. 규칙은
[운영자 접근 정책 OA-R13·OA-R14](../../../docs/policies/operator-access.md#7-비밀번호-변경과-재설정-앱-밖-owner-명령)다.

먼저 앱 안의 길을 쓴다.

| 상황                                                              | 길                                                               |
| ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| 로그인할 수 있고 비밀번호를 바꾸려 함                             | 내 보안 설정의 비밀번호 변경                                     |
| 비밀번호를 잊었고 다른 활성 owner가 있음                          | 그 owner가 운영자 계정 화면에서 재설정 code를 낸다               |
| owner 역할 회수에 다른 승인 계정이 결정할 수 있음                 | 권한 요청의 역할 회수                                            |
| 비밀번호를 잊었고 자기 밖의 활성 owner가 없음                     | `issue-password-reset`                                           |
| 여러 owner 가운데 한 계정이 탈취됐거나 승인 절차로 회수할 수 없음 | `revoke-owner`, 이어서 남은 owner가 앱 안에서 그 계정을 비활성화 |

1. `issue-password-reset`: 15분 일회용 code JSON 한 줄이 그 command의 표준 출력(SSM 결과)에만 나온다. host log와 docker log에는 남지
   않는다. 본인이 로그인 화면의 `재설정 코드로 비밀번호 바꾸기`에서 쓴다. Code는 비밀번호만 바꾸므로 로그인에는 passkey(또는 TOTP·복구
   code의 복구 로그인)가 그대로 필요하다. 앞에 낸 대기 code는 취소된다.
2. `revoke-owner`: 대상 계정의 owner 역할만 회수하고 session을 끝낸다. 다른 역할과 비밀번호·passkey는 남으므로 탈취가 의심되면 남은
   owner가 바로 그 계정을 비활성화한다(자격 증명이 지워진다).
3. 결과는 표준 출력의 `RESULT` 줄로 본다. 성공은 `RESULT=succeeded`다. 거절(exit 2)은 아무것도 바꾸지 않은 것이고 이유는
   `refused-no-active-account`(없거나 비활성인 계정), `refused-not-an-owner`, `refused-last-owner`(회수하면 활성 owner가 없음),
   `refused-another-owner-active`(앱 안에서 다른 owner가 낸다) 가운데 하나다. exit 75는 배포나 다른 명령이 host lock을 쥔 것이라 끝난
   뒤 다시 보낸다.
4. 성공한 명령은 감사 기록에 system 행위자의 `앱 밖 owner 회수`나 `비밀번호 재설정 코드 발급` 줄로 남고, 백오피스 API가 켜져 있으면 몇
   분 안에 `BackofficeOutOfBandOwnerAction` critical 경보가 온다. 경보 시각과 보낸 시각이 맞는지 본다. `maintenance` 중에 보낸 명령의
   경보는 API가 다시 뜬 뒤에 온다. 재설정 code를 쓰는 화면도 그때 열린다.

시험 실행(document를 만들거나 바꾼 뒤): 이 명령이 든 묶음을 배포한 뒤, 활성 owner가 하나일 때 `revoke-owner`를 그 owner의 email로
보내 exit 2와 `refused-last-owner`를 확인한다. 거절은 아무것도 바꾸지 않고 감사 행과 경보도 남기지 않는다. Owner가 둘 이상이면 이
시험이 실제 회수가 되므로 보내지 않고, `issue-password-reset`을 owner 한 명의 email로 보내 `refused-another-owner-active`를 확인한다.

## 조회 비밀 확인

코드 메일 조회는 메일 주소를 사용자 API와 같은 HMAC 비밀로 바꿔 찾는다. 비밀이 다르면 오류 없이 늘 요청이 없는 것처럼 보이므로,
deploy document가 rollout 뒤 API container에서 `dist/cli/lookup-key-check.js`를 돌린다. 백오피스 key version으로 쓰인 가장 최근 로그인
성공 기록 하나의 저장된 값을, 그 회원의 메일로 다시 계산한 값과 견준다. 읽기 전용이고 메일·회원 id·값을 내지 않는다. 결과는 SSM 출력의
`LOOKUP_KEY` 줄이다.

| 결과         | 뜻                                           | 할 일                                                                                                  |
| ------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `match`      | 두 API의 비밀이 같음                         | 없음                                                                                                   |
| `unverified` | 그 key version으로 쓰인 로그인 기록이 없음   | 배포는 이어진다. 묶음의 key version이 사용자 API와 같은지 보고, 사용자 Web에 로그인한 뒤 다시 배포한다 |
| `skipped`    | 이 명령이 없는 옛 image로 되돌림             | 없음                                                                                                   |
| `mismatch`   | 비밀이 다름. `SMOKE lookup-key`로 되돌아감   | 백오피스 묶음의 두 key를 사용자 API 값과 같게 고치고 다시 배포한다                                     |
| `failed`     | 확인하지 못함. `SMOKE lookup-key`로 되돌아감 | 설정 오류면 이름이 host log에 있다. 아니면 DB 접속과 읽기 권한을 본다                                  |

`AUTH_PERSISTENCE_HMAC_SECRET`·`AUTH_PERSISTENCE_HMAC_KEY_VERSION`을 백오피스 묶음에 처음 넣거나 바꿀 때:

1. 그 commit의 API 배포를 먼저 승인한다(읽기 권한 행을 적용한다).
2. 백오피스 deploy 승인 전에 `/dormduri/production/backoffice` 묶음의 두 key를 사용자 API가 쓰는 값과 같게 넣는다. 값은 화면·저장소·기록에
   내지 않는다.
3. 같은 때 그 commit의 `dormduri-backoffice-deploy` document를 새 버전으로 만들고 기본으로 둔다. 2와 3 가운데 하나만 한 동안의
   deploy·rollback은 `secret-invalid`로 멈추고 돌고 있는 백오피스는 그대로다.
4. 사용자 Web에 자기 계정으로 한 번 로그인해 견줄 기록을 만든 뒤 백오피스 deploy를 승인하고 `LOOKUP_KEY` 줄을 본다.

두 key가 없던 앞 판 document로 되돌릴 때는 두 key를 묶음에서 먼저 뺀다. 비밀을 바꿀 때는 두 묶음을 같은 release에서 함께 바꾸고 key
version을 올린다. 바꾼 뒤 7일 동안은 앞 비밀로 쓰인 코드 요청이 조회에 나오지 않으므로 바꾼 날을 단계 이슈에 남긴다.

## 대기 실행

- `backoffice-cd`는 concurrency group `backoffice-host-production`을 쓴다. 실행 중인 run과 대기 자리가 하나씩이고, 새 run이 오면
  대기 중인 run이 취소된다(API 단계 배포의 [대기 실행](./api-stage-deploy.md#대기-실행)과 같은 규칙).
- schema gate는 기다리지 않는다. 같은 승격이 schema를 바꿨는데 api가 거절·실패·건너뜀이면 gate가 멈춘다. API를 배포한 뒤 그
  run을 Re-run failed jobs로 다시 돌리거나 다음 승격이 받는다([상위 배포 workflow](./production-release-readiness.md#상위-배포-workflow)
  재실행).
- 승인 대기 중인 run보다 더 새 백오피스 배포 입력 run이 있으면 옛 run을 거절한다. 잘못 승인해도 "더 새 변경" 확인이 host에
  보내기 전에 멈춘다.

## 재배포, rollback, 백오피스 내림

Actions > Backoffice CD > Run workflow에서 branch `main`을 고르고 `action`과 digest 넷을 넣는다. 묶음은 `deploy-backoffice-*`
Release 단계 기록의 `images`나 `previous_safe`에서 복사한다. Dispatch는 build·schema gate·attestation 생성을 하지 않고, 앱 image
digest 셋의 attestation source commit이 같고 그 commit의 백오피스 배포 기록 묶음이 입력과 같을 때만 진행한다. 관측 설정 image 줄이
없는 옛 기록의 묶음은 앱 image만 되돌리고 관측 설정은 지금 serving 것을 유지하므로 관측 설정
digest에 가장 최근 deploy·rollback Release의 `images` 관측 설정 줄을 넣는다(다른 값이면 기록 대조와 host가 거부한다).

| `action`      | 넣는 묶음                                                                 | 결과                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rollback`    | 가장 최근 `deploy-backoffice-*` deploy·rollback Release의 `previous_safe` | 그 묶음으로 되돌린다. secret은 지금 값을 다시 꺼내 새 release로 설치하고 compose는 그 묶음의 release 것, Alloy는 그 묶음의 관측 설정(관측 설정 줄 없는 옛 묶음은 지금 것)을 쓴다 |
| `deploy`      | 기록이 있는 아무 묶음                                                     | 그 묶음을 다시 올린다. 지금 묶음과 다르면 지금 묶음이 새 `previous_safe`가 된다                                                                                                  |
| `maintenance` | 기록이 있는 묶음(보통 지금 묶음)                                          | 세 service를 내린다(운영자 접속 닫힘). Alloy는 남아 `BackofficeNotReady`가 온다. 끝내려면 지금 묶음을 `deploy`로 다시 올린다                                                     |

DB migration은 되돌리지 않는다. 옛 백오피스 image가 새 schema와 맞지 않으면 rollback 대신 고친 코드로 다시 배포한다.

## 실패 대응

- 멈춘 run은 run 요약의 "Backoffice CD stopped" 절에 단계별 결과를 남긴다. Host가 바뀐 run(자동 되돌림·내림 포함)은 그 절과
  host `RESULT=` 줄을 7일 안에 단계 이슈 댓글로 옮긴다.
- `docker-engine-below-28`·`docker-firewall-backend`·`docker-daemon-config`(exit 2): host는 그대로다. Docker 설정을
  [Docker Engine 하한](#docker-engine-하한) 안으로 되돌린 뒤 다시 보낸다. 보호를 끄는 설정을 두고 배포하지 않는다. `docker info`가
  firewall backend를 알리지 않는 판도 `docker-firewall-backend`로 멈추므로 그때는 Engine을 올린다.
- `sts`: image를 받기 전에 host role credential 확인(`aws sts get-caller-identity`)이 실패했다. Host는 그대로다. AWS CLI(첫 실행 전
  확인 8)와 SSM agent가 쓰는 credential 파일(`/root/.aws/credentials`)을 Run Command로 읽어(값은 출력하지 않음) 고친 뒤 그 run을
  Re-run failed jobs로 다시 돌린다(승인을 다시 받는다).
- `secret-fetch`·`secret-invalid`: Owner가 host role 정책과 묶음 key를 checklist와 대조한다. 값은 기록하지 않는다.
- `rolled-back-to-current`·`entered-maintenance`: host 안 smoke나 readiness가 실패했다. Owner가 Session Manager로 host log
  (`/opt/dormduri/state/deploy-backoffice.log`, `SMOKE` 줄)를 읽고 원인을 고친 묶음을 다시 배포한다. `SMOKE database`면 바로 앞
  줄의 env key와 LOGIN user를 보고 그 URL·비밀번호·grant 적용을 고친다.
- 결과 줄 없이 끝난 command(`TimedOut`·`Cancelled`): Owner가 host의 `/opt/dormduri/state/current`와 실행 중인 container의 image
  digest를 읽고(digest만 기록) 원하는 Release의 `images` 묶음을 `deploy`로 다시 올려 기록과 host를 맞춘다.
- schema gate 멈춤: 마지막 build 경로 API 배포가 이 commit의 schema가 아니다(같은 run의 api가 거절·실패·건너뜀). API 단계를 먼저
  고쳐 배포한 뒤 다시 돌린다.

## 경보 대응

경보는 백오피스 host Alloy → user host 수신 gateway(`obs-gateway`, 백오피스 host 사설 /32와 token만 받음) → Prometheus·Loki →
Alertmanager → Slack 고정 형식으로 온다(규칙 `infra/observability/prometheus/rules/backoffice-alerts.yml`). 사건 경보
(`increase(…[10m]) > 0`)의 울림은 사건 뒤 약 1분 안에 오고, 해제는 사건 10분 뒤 판정된 다음 Alertmanager의 5분 간격 차례에 와서
10~15분 뒤다. 10분 안에 같은 사건이 또 나면 새 울림 없이 이어진다. `@channel`은 critical 울림에만 붙어 warning은 알림 없이 온다.

| 경보                                                             | 등급             | 대응                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BackofficeRecoveryLogin`                                        | critical         | 복구 로그인(TOTP 또는 복구 code)이 본인인지 Owner가 감사 기록의 그 시각 `복구 로그인(TOTP)`·`복구 로그인(복구 코드)` 줄과 CloudTrail `StartSession`으로 바로 확인한다. 아니면 감사 기록의 `passkey 등록` 줄을 먼저 본 뒤 `maintenance`로 내려 운영자 접속을 닫는다(내린 뒤의 감사는 자기 사람 조회 user로 사유·metadata 밖 열을 읽는다). 다시 올린 뒤 본인이 passkey로 로그인해 내 보안 설정에서 비밀번호를 바꾸고 TOTP·복구 code를 새로 받는다. 로그인할 수 없으면 재설정 code로 비밀번호부터 바꾼다(다른 owner가 없으면 [앱 밖 owner 명령](#앱-밖-owner-명령)). 모르는 passkey가 남았으면 다른 owner가 그 계정을 비활성화하고, 유일한 owner면 [Break-glass](#break-glass)의 master 경계로 지운다 |
| `BackofficeBootstrapOwnerUsed`                                   | critical         | 첫 owner 등록이 계획된 것인지 본다. 아니면 백오피스를 `maintenance`로 내리고 자기 사람 조회 user로 감사 행을 읽는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `BackofficeAuditWriteFailed`                                     | critical         | 감사 쓰기 실패는 그 작업도 되돌린다. DB 연결·권한을 보고 고칠 때까지 권한 변경을 멈춘다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `BackofficeAccountLocked`                                        | warning          | 로그인 실패가 본인 것인지 그 시각의 CloudTrail `StartSession`과 감사 기록(`로그인` `실패` 다섯, `계정 잠금`, 잠긴 동안의 `거부`)으로 확인한다. 잠긴 15분 동안 그 계정은 화면에 들어갈 수 없으므로 감사는 자기 사람 조회 user로 읽거나 잠금이 풀린 뒤 화면에서 본다. 본인이면 15분 뒤 다시 로그인한다. 아니면 누군가 운영자 터널까지 들어와 로그인을 시도한 것이므로(비밀번호나 2단계 인증을 아는지는 알 수 없다) `maintenance`로 내리고 운영자 permission set 할당을 본다. 비밀번호가 알려졌다고 보이면 다시 올린 뒤 내 보안 설정에서 바꾼다                                                                                                                                                       |
| `BackofficeOutOfBandOwnerAction`                                 | critical         | [앱 밖 owner 명령](#앱-밖-owner-명령)으로 owner 역할이 회수됐거나 재설정 code가 나갔다. Owner가 보낸 것인지 CloudTrail `SendCommand`와 감사 기록의 system 행위자 줄(`앱 밖 owner 회수`·`비밀번호 재설정 코드 발급`)로 바로 확인한다. 아니면 `maintenance`로 내려 code를 쓰지 못하게 하고(15분 뒤 만료) Owner 관리 권한의 할당과 session을 본다                                                                                                                                                                                                                                                                                                                                                     |
| `BackofficeOutOfBandOwnerActionJobStale`                         | warning          | 위 경보의 원천을 10분 넘게 읽지 못했다. 백오피스 API log와 DB 연결을 본다. 다시 읽으면 멈춘 동안(7일 안)의 명령도 울린다. 더 오래 멈췄으면 월 점검(OA-R8)에서 감사 기록의 system 행위자 줄을 직접 본다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `BackofficePasswordResetIssued`                                  | warning          | Owner가 앱 안에서 재설정 code를 냈다. 감사 기록의 `비밀번호 재설정 코드 발급` 줄에서 낸 owner와 대상을 보고 두 사람에게 확인한다. 의도하지 않았으면 대상 계정을 비활성화하거나 새 code를 내 앞 code를 취소하고(code는 15분 뒤 만료), 낸 owner 계정의 session과 로그인 기록을 본다                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `BackofficeRoleChanged`·`BackofficeSelfApproval`                 | warning          | 감사 화면에서 그 변경과 승인 사유를 확인한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `BackofficePermissionDeniedBurst`                                | warning          | 10분에 5번 이상 권한 밖 기능을 시도했다. 감사 화면과 log에서 그 계정을 보고 의도하지 않았으면 session을 끊는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `BackofficeBulkTargetView`                                       | warning          | 한 운영자가 지난 1시간에 개인정보가 든 대상(문의·신고·회원 상세)을 서로 다른 것으로 30건 넘게 열었다. 같은 대상은 여러 번 읽어도 한 건이고(열어 둔 문의는 새 글이 올 때마다 화면이 다시 읽는다), 찾은 회원이 없는 회원 찾기와 코드 메일 조회도 한 번을 한 건으로 센다. 감사 화면의 `대상 열람` 줄로 그 운영자와 대상·업무 목적을 본다. 대상 id가 없는 줄이 그 찾기와 조회이고, 이 줄이 잇따르면 메일이나 닉네임을 차례로 넣어 본 것인지 확인한다. 업무와 맞지 않으면 그 운영자의 session을 끊고 역할 회수를 요청한다                                                                                                                                                                               |
| `BackofficeNotReady`·`BackofficeApiMetricsDown`                  | critical         | host log와 container 상태를 본다. 배포 직후면 직전 묶음으로 `rollback`한다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `BackofficeTelemetryAbsent`                                      | critical         | 백오피스 host·Alloy·user host gateway 가운데 무엇이 멈췄는지 본다(gateway health, 관측 묶음 두 key, 백오피스 host 상태)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `BackofficeRetentionFailed`·`BackofficeRetentionStalled`         | warning          | 관리자 기록 정리가 실패하거나 3시간 성공하지 않았다. DB 연결과 `backoffice_retention` 권한을 본다. 다음 실행이 밀린 것을 따라잡는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `BackofficeSuspensionEndStale`                                   | warning          | 끝난 이용 정지를 푸는 작업이 30분 넘게 성공하지 않았다. 정지가 끝난 회원의 로그인은 기한에 열리지만, 그동안 탐색·매칭에서 참여가 계속 숨고 계정 상태와 변경 기록이 고쳐지지 않는다. 백오피스 API log의 `backoffice_enforcement_job_failed`와 DB 연결을 본다. 다음 실행이 밀린 것을 모두 푼다                                                                                                                                                                                                                                                                                                                                                                                                       |
| `BackofficeContentDeletionStale`                                 | warning          | 임시조치 글의 삭제 작업이 3시간 넘게 성공하지 않았다. 글은 가려진 채로 남아 있다. 같은 log와 DB 연결을 본다. 다음 실행이 밀린 것을 따라잡는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `BackofficeHostDiskUsageHigh`·`BackofficeHostMemoryAvailableLow` | warning·critical | 백오피스 host image·log 정리, container memory 표([readiness](./components/backoffice/readiness.md))와 대조                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## 운영 경보 대응

운영 처리 요청은 백오피스 API 수집기가 1분마다 대기 문의·미검토 신고의 수와 가장 오래 기다린 시간을 열 SELECT로 읽어 낸 지표에서
온다(규칙 `infra/observability/prometheus/rules/operations-alerts.yml`, 기준 값은 `apps/backoffice-api/src/operations/operations-thresholds.ts`).
`channel="operations"` 경보는 운영 channel(`#dormduri-operations`)로 간다. 관측 묶음에 운영 webhook key(`SLACK_OPERATIONS_WEBHOOK_URL`)가
없으면 장애 channel로 가고, key를 더한 다음 배포부터 운영 channel로 갈라진다. 접수에서 Slack까지는 약 2분이고 경보는 모두 warning이라
`@channel`이 붙지 않는다. 알림에는 수와 시간만 있고 문의·신고·회원 정보는 없으므로, 내용은 백오피스 첫 화면의 운영 요약과 각 업무 화면에서
본다.

| 경보                                 | 대응                                                                                                                                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HighRiskReportUnreviewed`           | 미검토 고위험 신고가 생겼다. 신고 화면에서 고위험 신고를 먼저 검토한다. 검토하면(신고가 접수 상태를 벗어나면) 다음 수집에서 풀린다                                                                                                                |
| `HighRiskReportAdded`                | 위 경보가 울리는 동안 고위험 신고가 더 들어왔다. 새 접수가 3분 안 간격으로 이어지면 5분마다 다시 오고, 새 접수가 3분 없으면 풀림 알림 없이 풀린다                                                                                                 |
| `HighRiskReportWaitExceeded`         | 고위험 신고가 4시간 넘게 검토되지 않았다. 담당자를 정해 바로 검토한다                                                                                                                                                                             |
| `ReportCaseWaitExceeded`             | 위험도와 상관없이 신고가 24시간 넘게 검토되지 않았다. 신고 queue를 오래된 순으로 처리한다                                                                                                                                                         |
| `SupportTicketWaitExceeded`          | 운영자 답을 24시간 넘게 기다리는 문의가 있다. `사건 처리`의 `문의`가 오래 기다린 순으로 보이니 위에서부터 답한다                                                                                                                                  |
| `SupportPrivacyRequestDueSoon`       | 처리 기한(받은 날부터 10일)이 3일 안으로 남았거나 지난 개인정보 요청이 있다. `문의`에서 `개인정보 요청` 분류를 골라 기한이 가까운 요청부터 [개인정보 요청 처리](#개인정보-요청-처리)대로 답한다. 그 요청을 해결하거나 닫으면 다음 수집에서 풀린다 |
| `BackofficeOperationsCollectorStale` | 장애 channel로 온다. 수집기가 10분 넘게 성공하지 않아 위 경보가 빠질 수 있다. 백오피스 API log의 `backoffice_operations_collector_failed`(오류 종류만)와 DB 연결을 본다                                                                           |

백오피스 API를 배포하거나 다시 시작하는 동안에는 지표가 잠깐 비거나 0이 되어, 울리던 운영 경보가 풀림 알림을 보낸 뒤 다음 수집에서 다시
울릴 수 있다. 배포 중에 온 풀림 알림은 처리되었다는 뜻이 아니므로, 배포가 끝나면 백오피스 첫 화면의 운영 요약에서 대기가 남았는지 본다.

### 개인정보 요청 처리

열람·정정·삭제·처리정지 요청은 받은 날부터 10일 안에 결과를 답변 메시지로 알린다
([support-communication.md SC-R4](../../../docs/policies/support-communication.md)). 답변에는 다음을 적는다.

| 경우                                 | 답변에 적는 것                                          |
| ------------------------------------ | ------------------------------------------------------- |
| 처리했다                             | 무엇을 열람하게 했거나 고치고 지우고 멈췄는지           |
| 10일 안에 열람하게 할 수 없다        | 늦어지는 이유. 이유가 없어지면 바로 열람하게 한다       |
| 열람을 제한하거나 요구를 받지 않는다 | 받지 않는 이유와 이의를 제기하는 방법(문의의 이의 신청) |

열람이 늦어진다고 알린 요청은 해결로 바꾸지 않는다. 해결하면 기한 표시와 경보에서 빠지므로, 열람하게 한 뒤에 해결한다. 늦어진다고
답한 뒤 14일 동안 회원 글이 없으면 그 문의도 저절로 닫히고(SC-R2), 닫히면 더 답할 수 없으며 기한 표시와 경보에서도 빠진다. 14일 안에
열람하게 할 수 없으면 그 전에 진행 상황을 다시 답한다. 다시 답하면 14일을 새로 센다.

이용이 정지된 회원의 탈퇴 요청은 회원이 실행 전까지 철회할 수 있다([IE-R8](../../../docs/policies/incident-enforcement.md)). 로그인해서 보낸
요청은 그 문의에서 실행하고, 회원이 철회했으면 문의가 닫혀 실행되지 않는다. 학교 이메일로 온 요청은 회원의 `제재 이력`에서 실행하는데, 실행하기 전에
같은 주소에서 철회한다는 메일이 왔는지와 회원이 문의에서 철회했는지 확인한다. 메일을 받은 뒤에 철회한 것이 있으면 실행하지 않는다.

문의에는 요청한 회원의 다른 개인정보나 다른 회원의 정보를 옮겨 적지 않는다.

## FAQ 고치기

고객센터와 랜딩의 FAQ는 백오피스 `콘텐츠`의 `FAQ`에서 고친다([support-communication.md SC-R6](../../../docs/policies/support-communication.md)).

1. 기능·기간·대상을 적은 질문과 답은 그 규칙을 소유한 정책 문서의 줄, 실제 화면의 이름과 맞춰 본다. 다르면 정책 문서를 따른다. 회원
   개인정보와 개별 신고·문의의 결과는 쓰지 않는다.
2. 새 FAQ는 초안으로 저장하고 보일 곳의 순서를 정한 뒤 게시한다. 게시 중인 FAQ는 고치면 바로 공개된 내용이 바뀐다. 게시, 게시 중인 FAQ
   고치기, 내리기는 passkey로 다시 확인한다.
3. 회원 화면에는 길어야 30초 뒤에 반영된다. 고객센터(`/support/faq`)와, 랜딩에도 보이는 FAQ면 랜딩을 새로 열어 확인한다.

잘못 게시했으면 고치거나 내린다. 내린 FAQ는 초안으로 남고, 내린 뒤에도 30초까지는 앞 내용이 보일 수 있다.

## 비상 절차

- 백오피스 host는 sshd(`ssh.socket`·`ssh.service`)를 끄고 mask했고 Lightsail 방화벽 규칙이 없다. SSM agent 연결이 끊기면 host 안으로
  들어갈 길이 없다. 그때는 그 host를 고치지 않고 Owner가 console에서 새 host로 바꾼다(식별자는 기록하지 않는다).
  1. 같은 Region·가용 영역에 Lightsail Linux 2 GB(Ubuntu 24.04, dual-stack, 고정 IP·자동 snapshot 없음)를 만든다.
  2. User host와 같은 Docker·AWS CLI v2(snap `aws-cli --classic`, `/usr/local/bin/aws`)·unattended-upgrades 설치를 하고 기본 SSH
     key 등록과 password 인증을 끈다. Docker는 [Docker Engine 하한](#docker-engine-하한) 안이어야 한다.
  3. 한 번만 쓰는 hybrid activation으로 SSM에 host role `dormduri-backoffice-host-ssm`을 등록하고 activation을 지운다. Session
     Manager로 접속되는지 본다.
  4. Lightsail 방화벽 규칙을 모두 지우고(IPv4·IPv6) sshd 둘을 disable·mask한다. SSM이 Online인지 다시 본다.
  5. 새 node에 tag `dormduri-deploy-target=backoffice-app`을 붙이고 옛 node에서 뗀다.
  6. RDS security group의 백오피스 host `/32`를 새 사설 IP로 바꾸고, 관측 secret 묶음의 `BACKOFFICE_HOST_PRIVATE_IP`를 바꿔
     `api-cd`로 지금 API 묶음을 다시 올린다(수신 gateway가 새 주소만 받는다).
  7. 마지막 `deploy-backoffice-*` Release의 `images` 묶음을 `deploy`로 올린다. Secret은 새 host가 다시 꺼내고 운영자 계정은 DB에
     있으므로 다시 등록하지 않는다.
  8. 새 host가 정상이면 옛 host를 지운다(비용).
- 운영자 접속이 급히 막혀야 하면 `maintenance`를 보낸다(Owner가 Run Command로 직접 보내도 된다).

## Break-glass

- CD가 동작하지 않으면 Owner가 Run Command로 `dormduri-backoffice-deploy`를 대상 tag로 직접 보낼 수 있다. 묶음은 Release 기록에
  있는 것만 쓴다. 이 실행은 Release를 남기지 않으므로 이슈 댓글에 동작과 묶음을 적고, CD가 돌아오면 지금 묶음을 `deploy`로 다시
  올린다.
- Owner 역할 회수와 비밀번호 재설정은 [앱 밖 owner 명령](#앱-밖-owner-명령)으로 한다. 그 밖에 앱 밖에서 계정·역할을 바꾸는 길은 RDS master뿐이다. master 사용은
  [DB operator scripts](../../database/README.md#권한-내역과-break-glass)의 기록 규칙을 따르고 #883에 댓글로 남긴다. 유일한 owner가
  passkey·TOTP·복구 code를 모두 잃으면 재설정 code로 비밀번호를 바꿔도 로그인할 수 없고 `revoke-owner`도 마지막 owner를 거절하므로,
  master로 그 계정 자격 증명을 지우는 것 말고는 길이 없다(`bootstrap-owner`는 활성 계정이 있으면 거부한다). 그래서 복구 code를
  오프라인에 두는 절차를 먼저 지킨다.
