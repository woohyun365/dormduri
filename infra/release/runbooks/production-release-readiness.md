# Production release readiness

## 책임과 현재 상태

이 문서는 미래 production release를 시작하는 단일 진입점이다. 준비 입력과 실행 순서를
소유하지만 실제 결과나 최종 `GO` 판정을 소유하지 않는다.

- Repository handoff: `READY`
- Release target: `PENDING_TARGET`
- Final decision owner:
  [production-release-evidence.md](./production-release-evidence.md)

`PENDING_TARGET`는 실패나 repository blocker가 아니다. 최종 판정에 필요한 입력이 아직 다 모이지 않았다는
뜻이다. Provider, account, domain, registry처럼 실제 배포 시점에만 정할 수 있는 입력이 아직 없거나, 일부
구성요소만 올린 [단계 배포](#단계-배포)가 진행 중인 경우다.

## 단계 배포

단계 배포는 최종 판정 전에 일부 구성요소만 production에 올리거나 바꾸는 rollout이다(예: Web 단계 → API 단계 →
기능 단계). 적용 범위의 정책 원본은
[Production runtime safety](../../../docs/policies/production-runtime-safety.md) `PRS-R54`다.

- 이 문서와 component readiness의 중단 조건·검증 순서는 그 단계가 올리거나 바꾸는 구성요소에 적용한다. DB,
  migration, role grant, DB credential, backup/restore 항목은 DB를 들이는 단계부터 적용한다. 최종 release에는 모든
  항목을 적용한다.
- 그 단계에 들지 않는 component와 항목은 단계 기록에 `해당 없음(<이유>)`으로 적는다(예: DB가 없는 단계의
  backup/restore는 `해당 없음(DB 없음)`). `ACCEPTED_RISK`로 적지 않는다.
- 단계 배포는 최종 판정을 선언하지 않는다. 단계 기록이 하나 이상 있고 최종 판정 전이면 aggregate state는 `COLLECTING`,
  final decision은 `PENDING_TARGET`다.
- 단계 기록의 형식, 위치와 식별자 범위는
  [단계 배포 기록](./production-release-evidence.md#단계-배포-기록)을 따른다.

### 상위 배포 workflow

`main` push는 상위 배포 workflow [`deploy.yml`](../../../.github/workflows/deploy.yml) 하나가 받는다. 서비스별 CD
(`api-cd.yml`·`backoffice-cd.yml`·`web-cd.yml`)는 push를 직접 받지 않고 이 workflow가 build 경로로 부른다. 서비스별
environment 승인·deploy role·job 구조, CD 자체 `workflow_dispatch`(기록된 묶음의 `deploy`·`rollback`·`maintenance`)와 외부
smoke 실패 뒤 되돌림은 그대로다([결정 기록 `infra.ci.deploy-authority`](../../../docs/architecture/decisions/infra.md#infracideploy-authority)).
부르는 job은 environment를 갖지 않고 CD마다 그 CD의 publish role secret(`web-cd`는 Web Analytics token도)과 deploy role secret을
이름으로 넘긴다. Deploy role secret은 environment secret이라 값은 부른 CD에서 그 environment를 가진 deploy job만 승인 뒤 받고,
넘기지 않으면 호출된 CD에서 빈 값이 되어 deploy job이 role assume 전에 멈춘다(GitHub 문서
[reusable workflow의 input과 secret](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow),
[environment secret](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#environment-secrets)).
CD 셋은 그 secret을 `workflow_call`에 `required: true`로 선언한다. 이 선언은 호출이 그 secret을 넘겨야 한다는 것만 정하고 넘긴 값이
비었는지는 보지 않는다([`on.workflow_call.secrets.<secret_id>.required`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_callsecretssecret_idrequired)).
2026-12-03 재승격 run에서 environment 없는 부르는 job이 이름으로 넘긴 deploy role secret을 세 CD의 deploy job이 승인 뒤 받아 role을
assume했고, 부르는 job에서 값이 빈 secret을 넘긴 호출도 `required: true`가 시작을 막지 않았다([#1094 관측 댓글](https://github.com/woohyun365/dormduri/issues/1094#issuecomment-7371023840)).

- 계획(`plan` job, `infra/release/scripts/deploy-plan.mjs`): 서비스마다 지금 serving 중인 배포 기록(마지막 deploy·rollback
  Release의 source commit)부터 이 commit까지 그 서비스의 배포 입력 경로가 바뀌었으면 그 CD를 부른다. 기록이 없거나 비교할 수
  없으면 부른다. 가장 최근 기록이 `maintenance`(서비스가 내려가 있음)인 단계도 배포 입력이 바뀐 승격에서만 부르고(부르면 배포
  판정이 배포한다), 입력 변경 없이 다시 올리려면 그 CD의 dispatch `deploy`로 지금 묶음을 다시 올린다(build 없음, 각 단계
  runbook의 `maintenance` 행). 서비스별 배포 입력 경로 목록은 그 script가 원본이고 이 workflow의 `on.push.paths`는 그 합집합이다.
- 순서: `api`(호출된 `api-cd`의 deploy가 migrate 뒤 rollout) → `backoffice` → `web`. 뒤 서비스는 앞 서비스가 실패·거절·건너뜀이어도
  돈다. 백오피스는 schema gate가 이 commit의 `packages/database/prisma`를 마지막 build 경로 API 배포 기록과 대조해 다르면
  멈춘다([백오피스 단계 배포](./backoffice-stage-deploy.md#workflow-구성)).
- 배포 판정(부른 CD의 build job): build·image secret scan 뒤, publish role·push 전에 lockfile 밖 배포 입력 파일의 serving 기록
  대비 차이와 image runtime manifest(`infra/release/scripts/runtime-manifest.mjs`)를 본다. Runtime manifest는 API·migrate·백오피스
  API가 외부 runtime package 목록이고, Web 둘은 build마다 새로 정해지는 값(BUILD_ID·preview key 셋·server action 암호 key)을
  자리표시로 바꾼 standalone 출력이며, 사용자 Web은 release build 인자만 고정한 비교용 build(`web-comparison`, push하지 않음)로
  잰다. 둘 다 같으면 push·deploy·tag·record를 건너뛰고 승인 요청이 없다. 기준 기록이나 그 manifest 줄이 없거나 가장 최근 기록이
  `maintenance`면 배포한다. 정규화가
  모자라면 배포 쪽으로 틀린다. 판정과 이유는 run 요약에 서비스마다 남는다.
- 승격 뒤 승인: 승격 PR을 merge하면 승인 요청이 api → backoffice → web 순서로 온다. 각 runbook의 Owner 확인(document 갱신 등)은
  그 서비스 승인 전에 한다. 승인 요청이 오지 않은 서비스는 계획이나 배포 판정이 건너뛴 것이다(run 요약의 이유를 본다).
- 강제 배포·계획만 보기: Actions > Deploy > Run workflow에서 branch `main`을 고르고 `mode`를 `plan`(계획만 run 요약에 적고 아무
  CD도 부르지 않음)이나 `deploy`(`services`에 공백으로 나눠 적은 서비스를 runtime이 같아도 build 경로로 배포)로 둔다. 그 commit의
  image를 이미 push한 서비스(그 commit의 build 경로 실행이 배포를 시도함)는 `sha-<commit>` tag immutability로 push에서 멈추므로
  그 실행을 Re-run failed jobs로 다시 돌린다.
- 직렬화: 상위 workflow의 push와 강제 배포 dispatch는 workflow 단위 group `deploy-plan`에 실행 하나·대기 하나로 줄 선다(대기
  실행은 더 새 실행으로 바뀐다). 그래서 강제 배포는 대기 중인 push 실행을 바꾸고, 그 승격의 다른 서비스 변경은 다음 push 실행이나
  강제 배포가 받는다(계획이 serving 기록부터 비교하므로 빠진 변경을 다시 본다). 계획만 보기 dispatch는 run마다 따로인 group이라
  대기 중인 실행을 바꾸지 않는다.
  CD를 부르는 job이 host group(`api`·`web`은 `user-host-production`, `backoffice`는 `backoffice-host-production`)을 잡아 호출된 CD
  실행 전체(build·deploy·tag·record)가 CD 자체 dispatch 실행과 같은 줄에 선다. 호출 job이 대기 중 취소되면 그 서비스는 배포되지
  않은 채 run 요약에 남고 다음 승격이나 강제 배포가 받는다.
- Tag와 기록: build 경로의 배포 tag는 `deploy-<stage>-<UTC YYYYMMDD>-b<상위 workflow run 번호>`(image tag는
  `deploy-<UTC YYYYMMDD>T<HHmm>-b<run>`)이고 CD dispatch는 `b` 없이 CD run 번호다. 다른 실행의 Release가 이미 그 tag를 쓰면 record
  job이 멈춘다. 단계 기록에 실행 경로와 runtime manifest 줄이 있다([단계 배포 기록](./production-release-evidence.md#단계-배포-기록)).
- 재실행: 상위 workflow run의 Re-run failed jobs는 실패한 job과 그것에 기대는 뒤 job을 다시 돌린다(GitHub
  [Re-running workflows and jobs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)). 이미
  이 commit을 배포한 뒤 서비스는 serving 기록이 이 commit이라 다시 판정해 건너뛴다(판정이 배포로 나오면 이미 있는 `sha-<commit>`
  tag로 push에서 멈추고 host는 바뀌지 않는다). 호출된 CD 안에서 성공한 build job이 다시 도는지는 문서에 문장이 없어 첫 실행에서
  본다.

## 미래 배포 담당자와 Codex의 읽기 순서

1. 이 문서에서 필수 입력과 중단 조건을 확인한다.
2. [Infrastructure target readiness](./components/infrastructure-target/readiness.md)에서
   hosting, registry, ingress, observability backup 입력을 닫는다.
3. [Observability collector readiness](./components/observability-collector/readiness.md)에서
   Alloy Docker socket 유지 여부와 대체 수집 방식을 결정한다.
4. [API Secrets Manager readiness](./components/api-secrets-manager/readiness.md)와
   [Lightsail runtime readiness](./components/lightsail-runtime/readiness.md)에서 secret origin, release
   principal, mounted-file runtime을 닫는다.
5. 아래 component owner의 readiness와 실행 runbook을 따른다.
6. 각 component 결과를 실제 값으로 기록한다. Component evidence 문서는 template이므로 값을 채우지 않고, 그 형식으로
   [실제 값의 기록 위치](./production-release-evidence.md#실제-값의-기록-위치)에 남긴다. Secret 원문과 기록하지 않는
   식별자는 적지 않는다.
7. 모든 component 결과를
   [production-release-evidence.md](./production-release-evidence.md)의 형식으로 모으고 한 번만 최종 판정한다. 단계 배포는
   그 단계의 결과를 단계 기록으로 쌓고 판정하지 않는다.

## 사용자에게 받아야 하는 입력

| 범위               | 필요한 입력                                                                    |
| ------------------ | ------------------------------------------------------------------------------ |
| Hosting            | provider, region, User App 4GiB topology, 월 예산, 운영자 접근 경계            |
| Database           | PostgreSQL 18 target, private network, backup/PITR, migration owner            |
| Registry           | registry, publish principal, pull principal, retention, attestation 검증 방식  |
| Public ingress     | canonical Web/API host, DNS owner, TLS 발급·갱신 owner, reverse proxy topology |
| Observability      | 운영 접근 경로, disk budget, retention, backup 또는 허용 손실, alert route     |
| External providers | SES, Sentry, Slack account/project/channel과 최소 권한 owner                   |
| Release control    | release operator, risk owner, rollback owner, previous safe digest             |

값을 추측하거나 임의의 cloud resource를 만들지 않는다. 입력이 없거나 아직 어느 단계 배포에도 들지 않은
component는 `PENDING_TARGET`로 유지한다.

## Mandatory component owners

| Component                                     | Readiness / 실행 owner                                                                           | Evidence owner                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Hosting·registry·ingress·observability backup | [Infrastructure target readiness](./components/infrastructure-target/readiness.md)               | [Infrastructure target evidence](./components/infrastructure-target/evidence.md)     |
| API secret origin·OIDC release principal      | [API Secrets Manager readiness](./components/api-secrets-manager/readiness.md)                   | [API Secrets Manager evidence](./components/api-secrets-manager/evidence.md)         |
| Lightsail mounted secret runtime              | [Lightsail runtime readiness](./components/lightsail-runtime/readiness.md)                       | [Lightsail runtime evidence](./components/lightsail-runtime/evidence.md)             |
| Log collector trust boundary                  | [Observability collector readiness](./components/observability-collector/readiness.md)           | [Observability collector evidence](./components/observability-collector/evidence.md) |
| Collector incident·migration                  | [Collector troubleshooting](../../observability/runbooks/observability-collector.md)             | 해당 incident record와 collector evidence                                            |
| Web Sentry                                    | [Sentry readiness](./components/web-sentry/readiness.md)                                         | [Sentry evidence](./components/web-sentry/evidence.md)                               |
| API Sentry                                    | [API Sentry readiness](./components/api-sentry/readiness.md)                                     | [API Sentry evidence](./components/api-sentry/evidence.md)                           |
| Database backup·restore                       | [Backup/restore drill](../../database/runbooks/backup-restore.md)                                | drill evidence identifier                                                            |
| Prometheus·Loki·Grafana·Alertmanager          | [Observability operations](../../observability/runbooks/production-stack.md)                     | target evidence와 dashboard/alert evidence identifier                                |
| Password Reset                                | [Password Reset evidence](./components/auth/password-reset-evidence.md)                          | 같은 문서의 결과 형식                                                                |
| Signup·credential lifecycle                   | [Credential lifecycle evidence](./components/auth/registration-credential-evidence.md)           | 같은 문서의 결과 형식                                                                |
| Stress·capacity                               | [API stress release runbook](../../../docs/runbooks/observability/api-stress-release-runbook.md) | secret-free stress artifact identifier                                               |
| Slack alert delivery                          | [Slack delivery setup](../../observability/runbooks/slack-delivery.md)                           | delivery smoke identifier                                                            |
| Slack alert incident                          | [Slack alert troubleshooting](../../observability/runbooks/observability-alert-delivery.md)      | incident record identifier                                                           |
| Rollback                                      | [Incident rollback guide](./release-rollback.md)                                                 | previous digest와 target rehearsal identifier                                        |
| Future BackOffice                             | [BackOffice deployment handoff](./components/backoffice/readiness.md)                            | BackOffice 구현 후 별도 component evidence owner 추가                                |

## Repository baseline 재검증

```bash
pnpm infra:check
pnpm api:check
pnpm api:build
pnpm web:check
pnpm web:build
```

실제 target에서는 component runbook에 있는 migration, role grant, restore, ingress, health,
metrics, log, alert, managed provider smoke를 별도로 수행한다. Local rehearsal 결과를 target
evidence로 복사하지 않는다.

## 중단 조건

다음 조건에서는 배포 실행을 멈추고 aggregate evidence를 `BLOCKED`로 둔다.

- release SHA와 immutable image digest의 연결을 증명할 수 없다.
- production secret 원문이 artifact, image, log, evidence에 노출된다.
- target network, TLS, DB backup/restore, rollback owner 중 하나가 결정되지 않았다.
- migration, role grant, readiness, public metrics guard 또는 필수 component smoke가 실패했다.
- collector가 신뢰 경계를 넘어 Docker socket을 사용하거나 관측 장애가 제품 요청을 막는다.

단계 배포에는 그 단계가 올리거나 바꾸는 구성요소에 위 중단 조건을 모두 적용한다. DB backup/restore, migration, role
grant는 DB를 들이는 단계부터 적용한다. 최종 release에는 모두 적용한다. 단계 배포가 중단 조건에 걸리면 그 단계의 되돌림
방법으로 되돌리고 멈춘 조건과 되돌림 결과를 그 실행의 run 요약에 남긴다. 이때 aggregate state를 `BLOCKED`로 바꾸지
않고(앞선 단계 기록이 있으면 `COLLECTING`, 없으면 `PENDING_TARGET`) final decision은 `PENDING_TARGET`로 둔다.

실제 target 입력을 아직 받지 못했거나 단계 배포가 진행 중이라 최종 판정 입력이 다 모이지 않은 경우에는 중단 실패가
아니라 `PENDING_TARGET`다.

## Evidence 작성 원칙

- 실제 값과 결과는 component·aggregate evidence 형식으로
  [실제 값의 기록 위치](./production-release-evidence.md#실제-값의-기록-위치)에 남긴다. Tracked evidence 문서는
  template이며 값을 채우지 않는다.
- 공개 저장소이므로 [식별자 규칙](../../README.md#식별자-규칙)이 기록하지 않는 값은 적지 않고
  "Owner console"이라고 적는다.
- URL credential, token, cookie, authorization header, verification code, HMAC material을 남기지 않는다.
- operator, UTC timestamp, commit SHA, immutable digest, risk owner, rollback owner를 기록한다.
- component 문서는 전체 release의 `GO`를 선언하지 않는다.
