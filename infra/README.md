# Infrastructure

`infra/`는 실행 가능한 runtime·database·observability 구성과 이를 검증·운영하는 도구·test·handoff를 구성 요소별로 소유한다.
제품 정책은 `docs/policies/`, 장기 topology 결정은 `docs/architecture/platform/`, 저장소 전체 도구는 `scripts/`가 소유하고, app
image의 Dockerfile과 image 입력은 그 app의 `apps/<app>/docker/`가 소유한다.

## 구성 요소

| 구성 요소          | 책임                                                                                                        | 소유하지 않는 것                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `user-host/`       | user host 묶음(Web·API compose 조각, ingress, SSM document 둘, API host script·env 예시), CD·배포 계약 도구 | app image(`apps/<app>/docker/`), provider host, registry                               |
| `backoffice-host/` | 백오피스 host 묶음(compose, ingress, Alloy 관측 설정 image, SSM document), 그 계약 도구                     | 백오피스 app image, 백오피스 화면·API                                                  |
| `observability/`   | Prometheus·Loki·Grafana·Alloy·Alertmanager configuration asset, 관측 검사 도구와 계약 test                  | 제품 기능 incident 대응(`docs/runbooks/`), release 판정, managed Sentry 저장소         |
| `aws/`             | AWS setup checklist, release-gated 입력, CD의 IAM·ECR 정책 template과 그 검사                               | IaC, 지금 적용한 구성의 설명([운영 환경과 비용](#운영-환경과-비용)), release 완료 증거 |
| `database/`        | migration·role grant·credential smoke operator script와 그 계약 test                                        | DB 생성, credential 발급, backup 승인                                                  |
| `rehearsal/`       | API rehearsal 후보(`compose.api.yml`·`nginx/`)와 그 위에만 합성하는 local overlay, full-stack rehearsal     | 실제 release evidence, production DB 성능                                              |
| `release/`         | 배포 계획·배포 기록·runtime manifest·공개 기록 scanner, release evidence 계약 test                          | 승인·배포 실행(CD workflow), 제품 정책                                                 |
| `tooling/`         | infra 정적·runtime 검사, Compose 합성 순서, image inventory·runtime hardening 원본                          | 구성 요소별 계약(그 구성 요소의 test)                                                  |

구성 요소 안은 다음처럼 둔다.

- host·image에 싣는 설정과 host script는 구성 요소 root에 둔다(예: `user-host/ingress/`, `database/*.sh`).
- 저장소에서 돌리는 생성·검사·rehearsal 도구와 그 옆 unit test는 `scripts/`, app code 없이 저장소 파일만 읽는 계약 spec은 `test/`,
  그 구성 요소의 기술 절차 runbook은 `runbooks/`([Runbook](#runbook))에 둔다. App code를 import하는 계약은 그 app의 test에 남는다(`apps/api/test/README.md`의 `test/operations`).
- 구성 요소마다 Nx project `infra-<구성 요소>`(`project.json`, tag `scope:infra`·`type:tooling`)가 있고 그 `ci:test` target이 구성
  요소의 Vitest project 하나를 돈다(`infra/vitest.config.ts`). `tooling`은 정적·runtime 검사 target(`ci:check:static`·
  `ci:check:runtime`)도 둔다.

`tooling/image-inventory.json`은 외부 image와 그 pin을 소유한 owner 파일 목록이다. Tag와 digest는 owner 파일(Dockerfile·Compose·
workflow)이 갖고 Renovate가 갱신한다. inventory 검사는 저장소 어디에 있든 Dockerfile·Compose·workflow·action 파일을 모두 읽으므로, `nx.json`의
`imageSurfaces` input이 그 파일의 변경에 `infra-tooling`의 `ci:test`·`ci:check:static`을 고르게 한다. `tooling/runtime-hardening.json`,
`tooling/compose-profiles.json`은 각각 runtime hardening, Compose 합성 순서의 machine-readable source of truth다.

## Test

```sh
pnpm --dir infra test                                    # 구성 요소 test 전부(Vitest projects)
pnpm --dir infra exec vitest run --project <구성 요소>  # 구성 요소 하나(CI `infra-<구성 요소>:ci:test`와 같음)
pnpm --dir infra lint                                    # 계약 spec lint(type-checked, API와 같은 기준)
pnpm --dir infra typecheck
```

- CI는 `infra-tests` 행이 구성 요소 test와 `infra` package의 lint·typecheck를, `infra-checks` 행이 `tooling`의 정적·container
  config 검사를 돈다. 이 행을 고르는 경로와 계약 spec이 읽는 저장소 파일의 목록은
  [CI surface ownership](../docs/development/ci/ci-surface-ownership.md#infra-계약-입력)이다.
- Test는 저장소 root를 자기 파일 위치에서 계산하므로 어느 디렉터리에서 돌려도 같다.
- 계약 spec이 저장소 파일을 새로 읽으면 같은 PR에서 `nx.json`의 `infraContractReads` named input을 갱신한다.
  `scripts/ci/lanes/target-inputs.test.mjs`가 spec의 경로 literal에서 읽기를 계산해 그 input과 양쪽으로 대조한다.
- `infra` package가 의존하는 project는 lint 설정 package `@repo/eslint-config`뿐이다(`package.json` devDependency). 최상위
  `e2e/`에 의존하는 project가 없는지는 e2e project의 `ci:graph-boundary` target이 graph로 검사한다
  (`scripts/ci/lanes/project-graph-boundary.mjs`).
- `pnpm infra:check:static`은 구성 요소 test 전부와 정적 검사를 local에서 함께 돈다. `pnpm infra:rehearsal:lightsail-secrets`는
  API의 secret 전달 spec과 함께 `release`의 release surface 검사(`release/test/release-surface-secrets.spec.ts`)를 실행한다.

## 시작 위치

- 로컬 환경 선택·자원·검증 경계: [`rehearsal/runbooks/local-environments.md`](./rehearsal/runbooks/local-environments.md)
- 로컬 full-stack 검증: [`rehearsal/README.md`](./rehearsal/README.md)
- user host 배포 구성과 runtime candidate: [`user-host/README.md`](./user-host/README.md), 백오피스 host: [`backoffice-host/README.md`](./backoffice-host/README.md)
- 관측 configuration: [`observability/README.md`](./observability/README.md)
- DB operator script: [`database/README.md`](./database/README.md)
- 실제 배포 준비: [`release/runbooks/production-release-readiness.md`](./release/runbooks/production-release-readiness.md)
- 지금 적용한 운영 환경과 서버 비용: [운영 환경과 비용](#운영-환경과-비용)

## Runbook

기술 절차 runbook(배포·rollback·복구, 반복 운영, 장애 대응, local rehearsal)은 그 절차가 다루는 구성 요소의 `runbooks/`에 둔다.
구성 요소에 속하지 않는 제품·서비스 운영 절차는 [`docs/runbooks/`](../docs/runbooks/README.md)가 소유한다. 제품 정책과
architecture 결정은 `docs/`에 두며 runbook은 실행 순서와 secret-free evidence 경계만 기록한다.

### 읽기 순서

1. Production release는 [`release/runbooks/production-release-readiness.md`](./release/runbooks/production-release-readiness.md)에서 시작한다.
2. 실제 결과와 최종 판정은 [`release/runbooks/production-release-evidence.md`](./release/runbooks/production-release-evidence.md)의 형식으로 그 문서의 [실제 값의 기록 위치](./release/runbooks/production-release-evidence.md#실제-값의-기록-위치)에 남긴다.
3. 일상 운영 절차는 그 구성 요소의 runbook(`database/runbooks/`, `observability/runbooks/`)에서 찾는다.
4. 장애 대응은 alert annotation이 가리키는 runbook을 따른다. 관측·배포 장애는 구성 요소 runbook(`observability/runbooks/`,
   `release/runbooks/release-rollback.md`), 제품 기능 경보(로그인·session, 공개 법적 문서 읽기)는 `docs/runbooks/`다.
5. Local evidence는 [`rehearsal/runbooks/`](./rehearsal/runbooks/full-stack.md)의 절차로 만들며 실제 target evidence로 대체하지 않는다.

### 책임 구조

| 자리                      | 책임                                                                                | 상태/결과 소유 여부                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `release/runbooks/`       | 단계 배포, 배포 준비 입력, component evidence, aggregate decision, release rollback | 형식 소유, 실제 값은 [기록 위치](./release/runbooks/production-release-evidence.md#실제-값의-기록-위치) |
| `database/runbooks/`      | DB backup·restore 반복 운영 절차                                                    | 운영 기록 identifier만 연결                                                                             |
| `observability/runbooks/` | 관측 stack 운영, Slack 전달, 관측 경보·수집 장애 대응                               | incident record는 외부 운영 기록에 남김                                                                 |
| `rehearsal/runbooks/`     | account-free local 검증과 cleanup                                                   | local evidence만 소유                                                                                   |

### 주요 진입점

- Web 단계 배포·재배포·rollback·점검 mode: [`release/runbooks/web-stage-deploy.md`](./release/runbooks/web-stage-deploy.md)
- API 단계 배포·재배포·rollback·API 내림: [`release/runbooks/api-stage-deploy.md`](./release/runbooks/api-stage-deploy.md)
- Legal 단계 배포 순서·document 갱신·API 중단 시험·rollback: [`release/runbooks/legal-stage-deploy.md`](./release/runbooks/legal-stage-deploy.md)
- API 묶음 배포 순서와 실패 처리: [`infra/database/README.md` Release order](./database/README.md#release-order), Web·API·DB 되돌림 경계:
  [`release/runbooks/release-rollback.md`](./release/runbooks/release-rollback.md#user-host의-webapidb-경계)
- DB backup·restore: [`database/runbooks/backup-restore.md`](./database/runbooks/backup-restore.md)
- Production observability: [`observability/runbooks/production-stack.md`](./observability/runbooks/production-stack.md)
- Slack delivery 설정: [`observability/runbooks/slack-delivery.md`](./observability/runbooks/slack-delivery.md)
- 관측 alert 장애 대응: [`observability/runbooks/observability-alert-delivery.md`](./observability/runbooks/observability-alert-delivery.md)
- API·관측 연결 rehearsal: [`rehearsal/runbooks/api-observability.md`](./rehearsal/runbooks/api-observability.md)
- Full-stack local rehearsal: [`rehearsal/runbooks/full-stack.md`](./rehearsal/runbooks/full-stack.md)

### 파일 배치 원칙

- readiness와 evidence는 같은 component owner 디렉터리에 둔다.
- alert annotation은 그 경보를 다루는 실제 대응 문서를 가리킨다. 구성 요소 경보는 그 구성 요소 `runbooks/`, 제품 기능 경보는
  `docs/runbooks/`의 문서다.
- provider 계정이나 secret 값을 Markdown에 기록하지 않는다.
- 단순 설명 문서는 `docs/architecture` 또는 `docs/policies`가 소유한다.
- 새 runbook은 `infra/` 바로 아래가 아니라 그 절차의 구성 요소 `runbooks/`(구성 요소에 속하지 않는 제품·서비스 운영 절차는
  `docs/runbooks/`)에 둔다.

## 운영 환경과 비용

이 절은 지금 적용한 production 운영 환경의 설명과 그 환경의 서버·도메인·메일 비용을 소유합니다. 배포·rollback·복구
절차는 [Runbook](#runbook)의 구성 요소 runbook, 실행 가능한 runtime 구성은 [구성 요소](#구성-요소)가
소유하고 이 절은 그 문서를 링크만 합니다.

### 소유 범위

같은 값을 두 문서가 따로 갱신하지 않도록 아래처럼 나눕니다.

| 내용                                                                                                 | owner                                                                                                                           |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 지금 적용한 구성의 설명(resource 종류·상태·확인하는 console 위치)                                    | [운영 환경](#production-environment)                                                                                            |
| 지금 청구되는 항목의 단가 근거, 실제 월 금액, 청구서 확인                                            | [서버 비용](#server-costs)                                                                                                      |
| Release gate가 판정에 쓰는 target 입력(container resource 값, 이후 단계 planning budget)과 실행 결과 | [Infrastructure target readiness](./release/runbooks/components/infrastructure-target/readiness.md)와 같은 디렉터리의 evidence  |
| Runtime topology와 관측 도구 선택                                                                    | [Production runtime topology](../docs/architecture/platform/production-runtime-topology.md)와 같은 디렉터리의 architecture 문서 |
| 배포·rollback·복구 절차                                                                              | [구성 요소 runbook](#runbook)                                                                                                   |

이 절은 release evidence가 아닙니다. 실행 결과, operator, 수집 시각은 release evidence가 소유하고 여기에는 적지
않습니다.

### 식별자 규칙

이 저장소는 공개 저장소입니다. 이 절과 운영 기록은 아래 규칙을 따릅니다.

- 기록할 수 있는 값: 공개 도메인·host 이름, Region, Lightsail bundle 이름, ECR repository 이름(registry host 제외), image
  digest, commit SHA, workflow run URL, tag·Release 이름, SSM document 이름
- 기록하지 않는 값: AWS account ID(registry host와 ARN, IAM role·user·access key unique ID(`AROA…` 등)에 든 값 포함), IP 주소, instance·managed node ID, activation code·ID,
  access portal URL, email 주소, ACME account URI, secret과 인증 code. Git 밖 plan·evidence·log를 포함한 모든 기록(run 요약,
  PR·Issue·Release 본문, attestation, workflow artifact)에 적용합니다. 이런 값이 필요한 자리에는 "Owner console"이라고 적습니다.
- 두 목록 어디에도 없는 resource 이름(IAM role·permission set·SNS 주제·alarm·health check·event destination 이름 등)은 공개되는
  기록(tracked 문서, PR·Issue·Release 본문, run 요약, attestation, workflow artifact)에 적지 않고 resource 종류와 "Owner
  console"로 적습니다. 예외는 저장소의 설정·workflow 파일에 값으로 들어가는 이름입니다: SES 구성 세트 이름(application env
  `SES_CONFIGURATION_SET`의 값), GitHub environment 이름(workflow가 참조하는 값).
- GitHub 소유자·저장소 숫자 ID는 공개 API로 조회되지만 사람이 쓰는 기록에는 적지 않습니다. GitHub이 만드는 attestation 인증서와
  provenance에는 이 값이 들어가므로 attestation은 이 항목의 예외입니다.

문서를 commit하기 전에 금지 종류(숫자 12자리, `arn:aws:`, `AROA`·`AKIA` 같은 unique ID 접두 뒤 대문자열, `dkr.ecr`, `mi-`·`i-` 뒤 hex, IPv4, email, `/acme/acct/`, UUID 형식
activation ID)가 없는지 확인합니다. 두 목록 밖 resource 이름은 pattern으로 찾을 수 없으므로 리뷰가 봅니다.

### Production environment

이 절은 돔두리의 지금 적용한 production 운영 환경을 resource 종류와 상태로 설명합니다. Release evidence가 아니며 실행 결과,
operator, 수집 시각은 적지 않습니다. 식별자는 [식별자 규칙](#식별자-규칙)을 따르고, 기록하지 않는 값과 두 목록 밖
resource 이름은 "Owner console"로 적습니다. 비용은 [서버 비용](#server-costs)이 소유합니다.

- 마지막 확인일: 2026-10-31(이 문서를 만들 때 적용 기록과 대조한 날짜). GitHub 행(environment·secret)은 2026-11-03에 원격 조회로
  다시 확인했습니다(required reviewer, deployment branch `main`, secret 이름). 지금 상태와 DB·secret·DB 경보 행은 2026-11-10에
  API 단계 resource 적용 기록과 GitHub Release 목록으로 대조했습니다. 2026-11-20 API 단계 첫 배포 뒤 지금 상태·배포 전달·권한·
  Registry·DB 경보·관측·GitHub 행을 GitHub Release 목록과 원격 조회(environment·secret 이름)로 다시 확인했습니다. 2026-11-23
  백오피스 단계 첫 배포 뒤 지금 상태·Host·배포 전달·권한·Registry·DB·DB network·Secret·관측·GitHub·감사 trail 행과 Budgets를
  단계 기록 Release와 읽기 전용 조회(Lightsail·ECR·Secrets Manager·CloudTrail·Budgets, environment·secret 이름)로 대조했습니다.
  GitHub 행의 Sentry 업로드 environment·secret은 2026-12-15 원격 조회(이름·개수)로 확인했습니다.
  2026-11-27 Legal 단계 배포 뒤 지금 상태 행을 단계 기록 Release 셋과 공개 확인으로 대조했습니다. Legal 단계는 resource를
  만들거나 지우지 않았습니다(`dormduri-web-deploy` document는 새 version만). 2026-11-29 관측 도구 접속을 옮긴 뒤 관측 행과
  계정 절의 permission set 줄을 Owner 적용 기록(session document 셋 hash = 원본 sha256, 저장된 inline 정책 = 원본, 할당·
  provisioning 성공)과 읽기 전용 조회(document 종류·고정 port·매개변수)로 대조했습니다. 2026-12-03 백오피스 관측 설정 ECR
  repository를 만들고 백오피스 role 셋의 inline 정책에 그 repository를 더한 뒤 권한·Registry 행을 Owner 적용 기록(적용 전·뒤
  대조)과 읽기 전용 조회(role 신뢰·inline·관리 정책, repository의 tag 변경 금지·암호화·보존 규칙)로 대조했습니다.
- 다시 볼 때: resource를 만들거나 지우거나 상태를 바꿀 때([이 절을 고치는 때](#이-절을-고치는-때)), 저장소 공개 상태를 바꾸기
  전, 그리고 [날짜 snapshot 재확인](../docs/README.md#날짜-snapshot-재확인)의 월 1회 점검 때.

#### 지금 상태

- 단계: API 단계·백오피스 단계·Legal 단계(Landing 공개, API는 공개 주소 없이 ingress private listener로 Web BFF에서만 받음, 공개
  `/api/**`는 JSON 503. 백오피스는 공개 주소 없이 운영자 SSM 포트 포워딩으로만 열림. 공개 `/privacy`·`/terms`는 백오피스에서 승인한
  게시 판을 API에서 읽어 보이고, API가 답하지 못하면 Web이 마지막으로 받은 판을 보임). 가입·로그인은 닫혀 있습니다. 상위 배포
  workflow가 부르는 Web CD·API CD·Backoffice CD로 배포하며, 단계마다 마지막 배포 기록은 GitHub Release 목록에서 그 단계 tag
  (`deploy-web-*`·`deploy-api-*`·`deploy-backoffice-*`)의 가장 최근 Release입니다. 절차와 기록 위치는 [Web 단계 배포](./release/runbooks/web-stage-deploy.md),
  [API 단계 배포](./release/runbooks/api-stage-deploy.md),
  [백오피스 단계 배포](./release/runbooks/backoffice-stage-deploy.md)입니다.
- DB: API, 배포 때의 migrate one-off, 백오피스 API가 managed PostgreSQL(RDS)에 붙습니다. Migration은 API CD만 rollout 전에
  적용합니다. Backoffice CD는 API 배포를 기다리지 않고, schema gate가 그 commit의 schema를 마지막 build 경로 API 배포 기록과
  대조해 다르면 멈춥니다.
- 관측: user host에 관측 stack 다섯(Prometheus·Loki·Alloy·Alertmanager·Grafana)이 API 묶음으로 돌고 경보는 Slack channel
  하나로 갑니다. 백오피스 host Alloy는 log·지표를 user host 수신 gateway로 보냅니다. Sentry(Web·API)는 처리방침 둘째 개정 시행 뒤 그 설정을
  담은 승격 배포부터 켭니다. Web은 `web-cd.yml` build 인자, API는 secret 묶음의 선택 key `SENTRY_DSN`입니다. 흐름은
  [Observability topology](../docs/architecture/platform/observability-topology.md)입니다.
- 저장소에 상위 배포 workflow(`.github/workflows/deploy.yml`), Web CD workflow(`web-cd.yml`), API CD workflow(`api-cd.yml`),
  Backoffice CD workflow(`backoffice-cd.yml`)와 인증서 확인 workflow(`web-tls-check.yml`)가 있고, 모두 `main`에서 실행합니다.
  `main` push는 상위 배포 workflow가 받아 배포 계획이 고른 CD를 api → backoffice → web 순서로 부르고, 기록된 묶음의
  `deploy`·`rollback`·`maintenance`는 각 CD를 직접 dispatch합니다.

#### 지금 구성

| 영역        | 지금 구성                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 확인하는 곳(Owner console 메뉴)                                                       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Region      | 서울 `ap-northeast-2`. 외부 가용성 alarm과 그 알림 SNS 주제는 health check 지표가 있는 `us-east-1`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 각 console 오른쪽 위 Region 선택                                                      |
| 도메인·DNS  | `dormduri.com`을 Route 53에서 등록(자동 갱신, transfer lock). Public hosted zone 하나에 apex·`www` A record(host static IP), CAA, SES DKIM record, SES MAIL FROM `bounce.dormduri.com`의 MX·SPF TXT record, `_dmarc` TXT record. Canonical Web host는 apex이고 `www`는 apex로 redirect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Route 53 > Registered domains, Hosted zones                                           |
| Host        | Lightsail instance 하나(서울, Ubuntu 24.04 LTS, Linux 4 GB bundle: 2 vCPU·80 GB SSD·4 TB 전송). Static IP 하나 연결, firewall은 80·443만 열림(22 닫힘), 수동 snapshot 하나. 자동 snapshot은 끈 채 두고 위험한 변경 직전에 수동 snapshot을 찍으며, host는 새 instance와 CD 재배포로 복구한다(Owner 2026-11-05). Instance·static IP·snapshot 이름은 Owner console. 백오피스 host: Lightsail instance 하나(서울, user host와 같은 가용 영역, Ubuntu 24.04 LTS, Linux 2 GB bundle: 2 vCPU·60 GB SSD·3 TB 전송, dual-stack). Static IP·snapshot 없음, firewall 규칙 없음(IPv4·IPv6 모두 닫힘), sshd 끔·mask. 장애 때는 새 host로 바꾼다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Lightsail > Instances, Networking, Snapshots                                          |
| 배포 전달   | 두 host를 Systems Manager hybrid managed node로 등록하고 배포 대상 tag(`dormduri-deploy-target=user-app`·`backoffice-app`)로 지정. Command document는 user host의 `dormduri-web-deploy`·`dormduri-api-deploy`, 백오피스 host의 `dormduri-backoffice-deploy`(배포)·`dormduri-backoffice-bootstrap-owner`(첫 owner 등록 code, Owner 관리 권한만). 배포 동작 `deploy`·`rollback`·`maintenance`, digest 파라미터, host마다 같은 host lock. 배포는 SSH를 쓰지 않음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Systems Manager > Fleet Manager, Documents                                            |
| 권한        | GitHub OIDC identity provider, host용 role 둘(user host: ECR pull과 Secrets Manager 묶음 셋 읽기, 백오피스 host: 백오피스 repository 넷 pull과 백오피스 묶음 하나 읽기), Web·API·백오피스 서비스마다 GitHub publish role·deploy role. Long-lived access key 없음. 이름은 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | IAM > Identity providers, Roles                                                       |
| Registry    | ECR 비공개 repository `dormduri/web`·`dormduri/ingress`·`dormduri/api`·`dormduri/api-migrate`·`dormduri/observability-config`·`dormduri/backoffice-api`·`dormduri/backoffice-web`·`dormduri/backoffice-ingress`·`dormduri/backoffice-observability-config`(서울). Rehearsal image는 지움                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Amazon ECR > Private registry > Repositories                                          |
| TLS         | Let's Encrypt 인증서 하나(apex·`www`), certbot의 HTTP-01 webroot 갱신, CAA, HSTS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 공개 HTTPS 응답의 인증서 만료일                                                       |
| 외부 가용성 | Route 53 HTTPS health check 하나(apex `/`, SNI) → `us-east-1` CloudWatch alarm 하나 → SNS 주제의 email 구독. 이름과 받는 주소는 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Route 53 > Health checks, CloudWatch(`us-east-1`) > Alarms, SNS(`us-east-1`) > Topics |
| 메일        | SES(서울) domain identity `dormduri.com`(Easy DKIM, MAIL FROM `bounce.dormduri.com`·MX 실패 때 기본 MAIL FROM, DMARC `p=none`), 구성 세트 `dormduri-production`과 SNS event destination(BOUNCE·COMPLAINT·DELIVERY_DELAY·REJECT·RENDERING_FAILURE) → SNS 주제의 email 구독. 열기·클릭 추적 없음. Identity feedback forwarding은 아직 끄지 않음. Event destination·주제 이름, 주제 region과 받는 주소는 Owner console. 계정은 sandbox, 요금 plan Essentials                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Amazon SES > Identities, Configuration sets, Account dashboard, Amazon SNS > Topics   |
| DB          | RDS for PostgreSQL 18.6 `db.t4g.micro` Single-AZ 하나(host와 같은 가용 영역). gp3 20 GB(storage autoscaling 상한 50 GB), 저장 암호화(`aws/rds`), public access 끔, 삭제 방지, 자동 백업 14일·PITR, 전용 parameter group([RDS setup checklist](./aws/rds-setup-checklist.md)의 값), Database Insights Standard, PostgreSQL log를 CloudWatch Logs로(보존 731일). Master user는 RDS가 Secrets Manager에서 관리. Instance·parameter group 이름과 endpoint는 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | RDS > Databases                                                                       |
| DB network  | Lightsail VPC peering(Lightsail 망 ↔ default VPC), DB subnet group, security group은 5432를 두 host(user host·백오피스 host)의 사설 주소 둘(/32)에서만 받음. 사람 조회는 운영자 permission set의 SSM 포트 포워딩으로 백오피스 host를 거침. ID·주소 범위는 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Lightsail > Account > Advanced, VPC > Peering connections, EC2 > Security groups      |
| Secret      | Secrets Manager 묶음 넷(`/dormduri/production/api/runtime`·`api/migration`·`observability`·`backoffice`)과 RDS 관리 master secret. User host role은 앞의 셋, 백오피스 host role은 `backoffice` 하나만 읽음([Secrets Manager checklist](./aws/secrets-manager-checklist.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Secrets Manager > Secrets                                                             |
| DB 경보     | 서울 CloudWatch alarm 다섯(`CPUUtilization`, `CPUSurplusCreditsCharged`, `FreeStorageSpace`, `FreeableMemory`, `DatabaseConnections` ≥ `max_connections` × 0.8) → SNS 주제의 email 구독. 관측 묶음의 Slack webhook은 Alertmanager가 쓰고 DB 경보는 email로 받음. 이름과 받는 주소는 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | CloudWatch > Alarms(서울)                                                             |
| 관측        | API 묶음의 관측 다섯(Prometheus·Loki·Alloy·Alertmanager·Grafana), 설정 image `dormduri/observability-config`. 공개 port 없음(host loopback bind), Owner는 관측 permission set의 SSM port forwarding(user host 관측 port 하나씩을 고정한 session document 셋 `dormduri-obs-*`)으로 Grafana·Prometheus·Alertmanager에 접속. 백오피스 host Alloy가 log·지표를 user host 수신 gateway(`obs-gateway`, 백오피스 host 사설 /32와 token만 받음)로 보냄. 보존 Prometheus 15일·Loki 30일·Alertmanager 120h. 경보는 Slack channel 하나([운영 관측](./observability/runbooks/production-stack.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Systems Manager > Session Manager·Documents, Slack workspace                          |
| GitHub      | Environment `production`·`production-api`·`production-backoffice`(각각 required reviewer Owner, deployment branch `main`, admin bypass off)와 Sentry source map 업로드 전용 `sentry-upload`(승인자 없음, deployment branch `main`, Web·API CD의 upload job만 참조, environment secret `SENTRY_AUTH_TOKEN`·`SENTRY_ORG`·`SENTRY_WEB_PROJECT`·`SENTRY_API_PROJECT`), repository secret `AWS_PUBLISH_ROLE_ARN`·`AWS_API_PUBLISH_ROLE_ARN`·`AWS_BACKOFFICE_PUBLISH_ROLE_ARN`(publish role ARN), environment secret `AWS_DEPLOY_ROLE_ARN`(`production`)·`AWS_API_DEPLOY_ROLE_ARN`(`production-api`)·`AWS_BACKOFFICE_DEPLOY_ROLE_ARN`(`production-backoffice`)(deploy role ARN), Landing 방문 통계 token repository secret `CLOUDFLARE_WEB_ANALYTICS_TOKEN`, Web Sentry DSN repository secret `SENTRY_WEB_DSN`; Auth 합성 계정(Owner가 넣음, [합성 계정 runbook](release/runbooks/components/auth/synthetic-accounts.md)): environment secret `DORMDURI_AUTH_SMOKE_WEB_EMAIL`·`DORMDURI_AUTH_SMOKE_WEB_PASSWORD`(`production`)·`DORMDURI_AUTH_SMOKE_API_EMAIL`·`DORMDURI_AUTH_SMOKE_API_PASSWORD`(`production-api`), cron 점검 전용 Environment `auth-synthetic-check`(승인자 없음, deployment branch `main`, environment secret `DORMDURI_AUTH_SYNTHETIC_CHECK_EMAIL`·`DORMDURI_AUTH_SYNTHETIC_CHECK_PASSWORD`·`DORMDURI_AUTH_SYNTHETIC_CHECK_SLACK_WEBHOOK_URL`)와 repository variable `DORMDURI_AUTH_SYNTHETIC_CHECK_ENABLED` | GitHub 저장소 Settings > Environments, Secrets and variables > Actions                |
| 감사 trail  | CloudTrail trail 하나(모든 Region, 관리 이벤트, global service event, log 파일 무결성 검증) → 비공개 S3 bucket(현재 버전 731일 만료). 운영자 SSM 세션 시작 기록이 여기 남음(운영자 접근 정책 `docs/policies/operator-access.md`의 OA-R7·OA-R8). 이름은 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | CloudTrail > Trails, S3 > Buckets                                                     |
| 보존 기간   | Actions run log·run 요약 보존 7일(public 저장소 최대 90일). 남길 것은 7일 안에 단계 이슈 댓글로 옮긴다([Web 단계 배포](./release/runbooks/web-stage-deploy.md#workflow-구성))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | GitHub 저장소 Settings > Actions > General > Artifact and log retention               |
| 방문 통계   | Cloudflare Web Analytics site `dormduri.com` 하나(DNS를 옮기지 않는 manual setup, 무료). Landing(`/`)만 build 때 넣은 token으로 script를 불러온다. 계정 이름은 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Cloudflare dashboard > Web Analytics                                                  |

- 운영자의 host 접근은 Systems Manager Session Manager를 기본으로 씁니다. User host의 SSH는 break-glass로만 쓰고, Owner가
  Lightsail browser SSH 허용 규칙을 잠시 켠 뒤 끝나면 지웁니다(22는 평소 닫힘). 백오피스 host에는 SSH 길이 없고(sshd 끔·mask),
  SSM이 끊기면 새 host로 바꿉니다([백오피스 단계 배포](./release/runbooks/backoffice-stage-deploy.md#비상-절차)).
- SES SNS event destination에는 메일마다 생기는 Deliveries를 넣지 않았습니다. 알림 본문에는 event 종류와 관계없이 받는 사람
  주소가 담깁니다. Delivery는 가입·로그인을 열기 전에 구성 세트 CloudWatch event destination(주소 없는 지표)으로 더하고,
  같은 때 identity feedback forwarding을 끕니다([SES setup checklist](./aws/ses-setup-checklist.md#delivery-지표-cloudwatch-event-destination),
  [Feedback forwarding](./aws/ses-setup-checklist.md#feedback-forwarding과-받는-곳)).
- Sandbox 해제(production access)는 공개 Landing URL이 생긴 뒤 요청합니다.

#### 계정과 비용 알림

- AWS Organizations와 IAM Identity Center(서울 organization instance)를 씁니다. Root와 Identity Center 사용자는 MFA를 켭니다.
- 사람과 agent는 Identity Center의 단기 credential만 씁니다. Agent는 읽기 전용 permission set을 씁니다. 백오피스 화면과 사람 DB
  조회는 백오피스 host 포워딩만 허용하는 운영자 permission set을 씁니다. 관측 도구는 user host의 관측 port 셋만 여는 관측
  permission set을 씁니다. Long-lived access key를 만들지 않고, GitHub workflow가 AWS를
  쓸 때는 OIDC로 받은 단기 role credential(publish role·deploy role)만 씁니다.
- AWS Budgets에 월 $80 budget 하나와 알림 넷(실제 비용 50%·80%·100%, 예측 비용 100%)을 둡니다. 알림을 받으면
  [서버 비용](#청구서-확인)의 확인 절차를 따릅니다.
- 비용이 드는 resource 생성·구매·삭제와 권한 부여는 Owner가 console에서 하거나 행동마다 Owner 승인을 받습니다. 부하 test나 관측
  long run처럼 일시적인 resource는 종료 시간을 정하고 정리를 확인합니다.
- 확인하는 곳: AWS Organizations, IAM Identity Center > Users·Permission sets, Billing and Cost Management > Budgets

#### 이후 단계에서 정할 입력

지금 Legal 단계까지 정하지 않은 입력입니다. 각 단계의 준비 작업이 그 단계가 올리거나 바꾸는 구성요소의 입력을 정하고, 그 입력이
정해지면 그 단계의 CD를 구성할 수 있습니다. DB change ownership은 DB를 들이는 단계의 준비 작업이 그 단계 CD 전에 정합니다.
정해진 입력은 이 문서의 지금 구성 표로 옮깁니다. DB change ownership(migration principal과 실행 순서:
[DB operator scripts](./database/README.md#release-order)), network와 principal(DB network·권한 행), secret 전달
([Secrets Manager checklist](./aws/secrets-manager-checklist.md)), 관측 stack의 위치·접근 경로·경보 채널
([Observability topology](../docs/architecture/platform/observability-topology.md#지금-단계))은 API 단계 준비에서, BackOffice의 host·배포·권한
경계([Production runtime topology](../docs/architecture/platform/production-runtime-topology.md))는 백오피스 단계 준비에서 정했습니다. 단계 범위 원칙은
[Production runtime safety](../docs/policies/production-runtime-safety.md) `PRS-R48`이 소유합니다.

| 입력                 | 정할 내용                                                                                                        | 관련 문서                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| API public host      | API를 공개할 host, CORS·realtime origin·cookie 범위 최종값, health·readiness·metrics의 공개·비공개 경계          | [Production release readiness](./release/runbooks/production-release-readiness.md) |
| API release·rollback | release·rollback SLO와 evidence 보존 기간(rollout 방식과 readiness 실패 때 중단 기준은 API 배포 document가 정함) | [Release rollback](./release/runbooks/release-rollback.md)                         |

#### 이 절을 고치는 때

- Resource를 만들거나 지우거나 상태를 바꾸는 작업은 같은 PR이나 바로 뒤 문서 PR에서 이 문서를 고칩니다. 비용 항목이 바뀌면
  [서버 비용](#server-costs)도 함께 고칩니다.
- 배포·rollback·점검 mode 절차는 이 절에 쓰지 않고 [구성 요소 runbook](#runbook)에 둡니다.

### Server costs

이 절은 [운영 환경](#production-environment)이 쓰는 서버·도메인·메일 비용(AWS)을 소유합니다. 항목마다 공식 가격표의 단가
근거와 실제 월 금액을 두고, 청구서를 확인하는 주기를 정합니다. 개인 구독과 개발 도구 비용은 다루지 않습니다. 이후 단계(API 관측
stack 다음 단계)의 planning budget은
[Infrastructure target readiness](./release/runbooks/components/infrastructure-target/readiness.md)가 소유합니다.

- 마지막 확인일: 2026-10-31(공식 단가). RDS·Secrets Manager·서울 CloudWatch 행은 2026-11-10에, 백오피스 host·CloudTrail·trail
  bucket 단가는 2026-11-22에 확인했습니다(단가 칸에 적음). ECR 행의 양은 2026-12-03 백오피스 관측 설정 repository를 더한 뒤 고쳤습니다(단가 그대로). 실제 월 금액 칸은 행마다 청구서 확인일(첫 청구서 전에는 확인 예정일)을 적습니다.
- 다시 볼 때: 월 1회 [청구서 확인](#청구서-확인), Budgets 알림, 공식 단가 변경 공지, resource 추가·삭제, 그리고
  [날짜 snapshot 재확인](../docs/README.md#날짜-snapshot-재확인)의 월 1회 점검 때.

#### 기준

- 금액은 USD이고 세금은 뺍니다. 단가는 공식 가격표 값이고 청구 금액이 아닙니다.
- 공식 단가는 위 마지막 확인일에 공식 가격 페이지와 AWS Price List API(같은 날 받은 서비스별 가격 파일)로 확인했습니다.
- 실제 월 금액은 AWS 청구서(Billing and Cost Management > Bills)가 원본입니다. 첫 청구서가 나오기 전에는 금액 대신 확인
  예정일을 둡니다.
- 2026-10월 청구서는 resource를 만든 2026-10-27~29부터 월말까지의 일부 기간입니다. 첫 전체 달은 2026-11월 사용분입니다.

#### 항목

| 항목                                | 지금 쓰는 양                                                                                                               | 공식 단가(2026-10-31 확인)                                                                                                                                               | 근거                                                                                                              | 실제 월 금액                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Lightsail instance(서울)            | Linux 4 GB bundle 하나(user host), Linux 2 GB bundle 하나(백오피스 host, 2026-11-22부터)                                   | 4 GB: $24/월(시간 단가 $0.03225, 월 상한). 2 vCPU·80 GB SSD·4 TB 전송 포함. 2 GB: 2026-11-22 확인 $12/월(시간 단가 $0.01612, IPv4 포함). 2 vCPU·60 GB SSD·3 TB 전송 포함 | [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/), AWS Price List(Lightsail, 서울)                   | 4 GB: 첫 청구서 확인 예정일 2026-11-05. 2 GB: 첫 전체 달(2026-12) 확인 예정일 2027-01-05 |
| Lightsail static IP                 | 하나(user host에 연결, 백오피스 host는 없음)                                                                               | 연결 중에는 bundle에 포함. 연결되지 않은 static IP는 첫 1시간 뒤 $0.005/시간                                                                                             | [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/), AWS Price List                                    | 첫 청구서 확인 예정일 2026-11-05                                                         |
| Lightsail 수동 snapshot             | 하나                                                                                                                       | $0.05/GB-월                                                                                                                                                              | [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/)                                                    | 첫 청구서 확인 예정일 2026-11-05                                                         |
| Lightsail 데이터 전송               | bundle 포함량 안                                                                                                           | 포함량 초과분 $0.13/GB(서울), 들어오는 전송 무료                                                                                                                         | AWS Price List(Lightsail, 서울)                                                                                   | 첫 청구서 확인 예정일 2026-11-05                                                         |
| Route 53 도메인 `.com`              | `dormduri.com` 하나(자동 갱신)                                                                                             | 등록·갱신 $16.00/년(2026-07-01부터)                                                                                                                                      | [Route 53 pricing](https://aws.amazon.com/route53/pricing/)의 도메인 가격표                                       | 첫 청구서 확인 예정일 2026-11-05                                                         |
| Route 53 hosted zone                | public hosted zone 하나                                                                                                    | $0.50/월(처음 25개)                                                                                                                                                      | [Route 53 pricing](https://aws.amazon.com/route53/pricing/)                                                       | 첫 청구서 확인 예정일 2026-11-05                                                         |
| Route 53 DNS query                  | standard query                                                                                                             | $0.40/백만 건(월 첫 10억 건)                                                                                                                                             | [Route 53 pricing](https://aws.amazon.com/route53/pricing/)                                                       | 첫 청구서 확인 예정일 2026-11-05                                                         |
| Route 53 health check               | HTTPS health check 하나                                                                                                    | Basic: AWS endpoint $0.50/월(같은 계정 AWS endpoint 50개까지 무료), 그 밖 endpoint $0.75/월. HTTPS 선택 기능: AWS endpoint $1.00/월, 그 밖 $2.00/월                      | [Route 53 pricing](https://aws.amazon.com/route53/pricing/)                                                       | 첫 청구서 확인 예정일 2026-11-05                                                         |
| CloudWatch alarm(`us-east-1`)       | standard resolution alarm 하나                                                                                             | $0.10/alarm metric-월, 무료 등급 10개                                                                                                                                    | [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/)                                                  | 첫 청구서 확인 예정일 2026-11-05                                                         |
| SNS email 알림                      | 주제 셋: 외부 가용성 경보(`us-east-1`), SES event 알림(SES 구성 세트의 event destination), RDS 경보(서울). 모두 email 구독 | 월 첫 1,000건 무료, 이후 $2.00/100,000건. API 요청은 월 첫 100만 건 무료, 이후 $0.50/백만 건. 서울과 `us-east-1` 단가가 같음                                             | AWS Price List(SNS, 서울·`us-east-1`), [SNS pricing](https://aws.amazon.com/sns/pricing/)                         | 첫 청구서 확인 예정일 2026-11-05                                                         |
| ECR 비공개 repository 저장(서울)    | repository 아홉(Web 둘·API 셋·백오피스 넷, lifecycle policy로 옛 image 정리)                                               | $0.10/GB-월. 새 고객은 1년 동안 월 500 MB 무료. 같은 region의 AWS 서비스로 가는 전송은 무료                                                                              | [ECR pricing](https://aws.amazon.com/ecr/pricing/)                                                                | 첫 청구서 확인 예정일 2026-11-05                                                         |
| RDS for PostgreSQL instance(서울)   | `db.t4g.micro` Single-AZ 하나(PostgreSQL 18)                                                                               | 2026-11-10 확인: $0.025/시간(730시간이면 $18.25). CPU credit을 넘겨 쓴 양 $0.075/vCPU-시간                                                                               | AWS Price List(RDS, 서울), [RDS for PostgreSQL pricing](https://aws.amazon.com/rds/postgresql/pricing/)           | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| RDS 저장 gp3(서울)                  | 20 GB, storage autoscaling 상한 50 GB                                                                                      | 2026-11-10 확인: $0.131/GB-월(20 GB $2.62, 50 GB $6.55). 늘어난 저장은 줄일 수 없음                                                                                      | AWS Price List(RDS, 서울), [RDS for PostgreSQL pricing](https://aws.amazon.com/rds/postgresql/pricing/)           | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| RDS 백업 저장(서울)                 | 자동 백업 14일과 PITR                                                                                                      | 2026-11-10 확인: 무료 할당을 넘는 양 $0.095/GB-월                                                                                                                        | AWS Price List(RDS, 서울), [RDS for PostgreSQL pricing](https://aws.amazon.com/rds/postgresql/pricing/)           | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| Secrets Manager(서울)               | secret 다섯: API 묶음 둘, 관측 묶음 하나, 백오피스 묶음 하나(2026-11-23부터), RDS가 관리하는 master                        | 2026-11-10 확인: $0.40/secret-월, API 요청 $0.05/1만 건                                                                                                                  | AWS Price List(Secrets Manager, 서울), [Secrets Manager pricing](https://aws.amazon.com/secrets-manager/pricing/) | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| CloudWatch Logs(서울)               | RDS PostgreSQL log 내보내기, log group 보존 731일                                                                          | 2026-11-10 확인: 수집 $0.76/GB(Standard log class), 보관 $0.0314/GB-월                                                                                                   | AWS Price List(CloudWatch, 서울), [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/)                | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| CloudWatch alarm(서울)              | standard resolution alarm 다섯(RDS)                                                                                        | 2026-11-10 확인: $0.10/alarm metric-월. `us-east-1` 하나와 합해 여섯이라 무료 등급 10개 안                                                                               | AWS Price List(CloudWatch, 서울), [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/)                | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| SES(서울)                           | sandbox, Essentials plan                                                                                                   | Essentials: 월 요금 없음, 보낸 메일 1,000건당 $0.16(월 1,000만 건까지). Event destination의 SNS 알림은 SNS 단가                                                          | [SES pricing](https://aws.amazon.com/ses/pricing/)                                                                | 첫 청구서 확인 예정일 2026-11-05                                                         |
| Systems Manager(서울)               | hybrid managed node 둘(user host·백오피스 host), 운영자 포트 포워딩 session(백오피스 화면·사람 DB 조회)                    | Node 등록 무료. Hybrid node의 Run Command $0.002/회, Session Manager $0.05/session(2026-09-30부터)                                                                       | [Systems Manager pricing](https://aws.amazon.com/systems-manager/pricing/)                                        | 첫 청구서 확인 예정일 2026-11-05                                                         |
| CloudTrail(서울, 모든 Region trail) | trail 하나, 관리 이벤트 첫 사본(2026-11-22부터)                                                                            | 2026-11-22 확인: 관리 이벤트 첫 사본 무료, 추가 사본 $0.00002/event                                                                                                      | AWS Price List(CloudTrail), [CloudTrail pricing](https://aws.amazon.com/cloudtrail/pricing/)                      | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| S3 trail bucket(서울)               | 비공개 bucket 하나(현재 버전 731일 만료)                                                                                   | 2026-11-22 확인: Standard 저장 $0.025/GB-월, PUT $0.0045/1,000건                                                                                                         | AWS Price List(S3, 서울), [S3 pricing](https://aws.amazon.com/s3/pricing/)                                        | 첫 전체 달(2026-12) 확인 예정일 2027-01-05                                               |
| AWS Budgets                         | budget 하나, 알림 넷                                                                                                       | Budget 감시와 알림 무료(action-enabled budget 아님)                                                                                                                      | [AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)                            | 무료                                                                                     |

- AWS Organizations, IAM Identity Center, IAM role과 OIDC provider는 별도 요금이 없습니다.
- RDS Database Insights Standard mode(7일 보존)와 AWS managed KMS key(`aws/rds`, `aws/secretsmanager`)는 별도 월 요금이 없습니다.
- 가격표에 없어 첫 청구서로 확인할 것:
  - Trail bucket S3 요금은 저장보다 trail 전달 PUT 요청이 대부분일 것으로 봅니다(월 약 $0.1 안팎). 첫 전체 달 청구서의 S3 줄로
    확인합니다.
  - Route 53 가격표는 AWS endpoint를 "AWS 안에서 실행되는 resource(예: EC2 instance)"로만 설명하고 Lightsail을 언급하지 않습니다.
    Lightsail static IP 대상 health check가 AWS endpoint 단가인지 그 밖 단가인지 청구서의 health check 줄로 확인합니다.
  - Lightsail host가 ECR에서 image를 받는 전송이 같은 region 무료 전송인지 가격표에 문구가 없습니다. 첫 Web 배포 뒤 청구서로
    확인합니다.
  - SNS 무료 등급(email 월 1,000건)을 주제 region마다 따로 받는지 계정 전체로 합산하는지, SES event 알림 주제가 어느 region에
    청구되는지 청구서의 SNS 줄로 확인합니다.
  - Lightsail VPC peering을 거친 host와 RDS 사이 전송(RDS는 host와 같은 가용 영역)에 요금이 붙는지 가격표만으로 정할 수
    없습니다. 청구서의 data transfer 줄로 확인합니다.
  - 계정에 AWS Free Tier credit이 적용되면 청구 금액이 단가 합과 다를 수 있습니다. 첫 청구서의 credit 줄로 확인합니다.

#### 실제 월 금액

| 청구 월                                          | 합계                             | 서비스별 금액                    | 확인일 |
| ------------------------------------------------ | -------------------------------- | -------------------------------- | ------ |
| 2026-10(일부)                                    | 첫 청구서 확인 예정일 2026-11-05 | 첫 청구서 확인 예정일 2026-11-05 | —      |
| 2026-11(첫 전체 달)                              | 확인 예정일 2026-12-05           | 확인 예정일 2026-12-05           | —      |
| 2026-12(RDS·Secrets Manager·백오피스 첫 전체 달) | 확인 예정일 2027-01-05           | 확인 예정일 2027-01-05           | —      |

#### 청구서 확인

- 월 1회: 지난달 청구서가 발행된 뒤(Bills의 상태가 Issued) 서비스별 금액을 위 표에 적습니다. 진행 중인 달은 같은 화면에서
  Pending 상태의 예상 금액으로 봅니다.
- 연 1회: 도메인 자동 갱신 청구를 확인합니다(Route 53 > Registered domains의 만료일).
- Budgets 알림(실제 비용 50%·80%·100%, 예측 비용 100%)을 받으면 그 달 예상 금액과 서비스별 증가 항목을 바로 확인합니다.
- 공식 단가가 바뀌거나 resource를 추가·삭제하면 이 표와 확인일을 고칩니다.
- 월 1회 청구서를 확인할 때 [날짜 snapshot 재확인](../docs/README.md#날짜-snapshot-재확인) 대상 문서의 마지막 확인일도 봅니다.
- 확인하는 곳: Billing and Cost Management > Bills, Budgets

#### 기록하지 않는 것

Card number, invoice ID, billing address, tax identifier, credential value, raw billing export는 commit하지 않습니다. 금액은
서비스별 합계로만 적고 청구서 PDF·CSV 원본을 저장소에 두지 않습니다. 계정 식별자는 [식별자 규칙](#식별자-규칙)을
따릅니다.

## 불변 규칙

1. Rehearsal overlay와 stress policy를 production candidate에 자동 합성하지 않는다.
2. Container startup은 migration, role grant, fixture seed를 실행하지 않는다.
3. Provider secret과 실제 endpoint를 tracked file이나 evidence template에 기록하지 않는다.
4. Local evidence를 실제 target release evidence로 승격하지 않는다.
5. 생성 결과는 `.artifacts/` 또는 CI artifact storage에 두고 `infra/`에 쓰지 않는다.
