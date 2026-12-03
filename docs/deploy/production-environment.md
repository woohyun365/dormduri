# Production environment

이 문서는 돔두리의 지금 적용한 production 운영 환경을 resource 종류와 상태로 설명합니다. Release evidence가 아니며 실행 결과,
operator, 수집 시각은 적지 않습니다. 식별자는 [식별자 규칙](./README.md#식별자-규칙)을 따르고, 기록하지 않는 값과 두 목록 밖
resource 이름은 "Owner console"로 적습니다. 비용은 [서버 비용](./server-costs.md)이 소유합니다.

- 마지막 확인일: 2026-10-31(이 문서를 만들 때 적용 기록과 대조한 날짜). GitHub 행(environment·secret)은 2026-11-03에 원격 조회로
  다시 확인했습니다(required reviewer, deployment branch `main`, secret 이름). 지금 상태와 DB·secret·DB 경보 행은 2026-11-10에
  API 단계 resource 적용 기록과 GitHub Release 목록으로 대조했습니다. 2026-11-20 API 단계 첫 배포 뒤 지금 상태·배포 전달·권한·
  Registry·DB 경보·관측·GitHub 행을 GitHub Release 목록과 원격 조회(environment·secret 이름)로 다시 확인했습니다. 2026-11-23
  백오피스 단계 첫 배포 뒤 지금 상태·Host·배포 전달·권한·Registry·DB·DB network·Secret·관측·GitHub·감사 trail 행과 Budgets를
  단계 기록 Release와 읽기 전용 조회(Lightsail·ECR·Secrets Manager·CloudTrail·Budgets, environment·secret 이름)로 대조했습니다.
  2026-11-27 Legal 단계 배포 뒤 지금 상태 행을 단계 기록 Release 셋과 공개 확인으로 대조했습니다. Legal 단계는 resource를
  만들거나 지우지 않았습니다(`dormduri-web-deploy` document는 새 version만). 2026-11-29 관측 도구 접속을 옮긴 뒤 관측 행과
  계정 절의 permission set 줄을 Owner 적용 기록(session document 셋 hash = 원본 sha256, 저장된 inline 정책 = 원본, 할당·
  provisioning 성공)과 읽기 전용 조회(document 종류·고정 port·매개변수)로 대조했습니다. 2026-12-03 백오피스 관측 설정 ECR
  repository를 만들고 백오피스 role 셋의 inline 정책에 그 repository를 더한 뒤 권한·Registry 행을 Owner 적용 기록(적용 전·뒤
  대조)과 읽기 전용 조회(role 신뢰·inline·관리 정책, repository의 tag 변경 금지·암호화·보존 규칙)로 대조했습니다.
- 다시 볼 때: resource를 만들거나 지우거나 상태를 바꿀 때([이 문서를 고치는 때](#이-문서를-고치는-때)), 저장소 공개 상태를 바꾸기
  전, 그리고 [날짜 snapshot 재확인](../README.md#날짜-snapshot-재확인)의 월 1회 점검 때.

## 지금 상태

- 단계: API 단계·백오피스 단계·Legal 단계(Landing 공개, API는 공개 주소 없이 ingress private listener로 Web BFF에서만 받음, 공개
  `/api/**`는 JSON 503. 백오피스는 공개 주소 없이 운영자 SSM 포트 포워딩으로만 열림. 공개 `/privacy`·`/terms`는 백오피스에서 승인한
  게시 판을 API에서 읽어 보이고, API가 답하지 못하면 Web이 마지막으로 받은 판을 보임). 가입·로그인은 닫혀 있습니다. 상위 배포
  workflow가 부르는 Web CD·API CD·Backoffice CD로 배포하며, 단계마다 마지막 배포 기록은 GitHub Release 목록에서 그 단계 tag
  (`deploy-web-*`·`deploy-api-*`·`deploy-backoffice-*`)의 가장 최근 Release입니다. 절차와 기록 위치는 [Web 단계 배포](../../infra/runbooks/release/web-stage-deploy.md),
  [API 단계 배포](../../infra/runbooks/release/api-stage-deploy.md),
  [백오피스 단계 배포](../../infra/runbooks/release/backoffice-stage-deploy.md)입니다.
- DB: API, 배포 때의 migrate one-off, 백오피스 API가 managed PostgreSQL(RDS)에 붙습니다. Migration은 API CD만 rollout 전에
  적용합니다. Backoffice CD는 API 배포를 기다리지 않고, schema gate가 그 commit의 schema를 마지막 build 경로 API 배포 기록과
  대조해 다르면 멈춥니다.
- 관측: user host에 관측 stack 다섯(Prometheus·Loki·Alloy·Alertmanager·Grafana)이 API 묶음으로 돌고 경보는 Slack channel
  하나로 갑니다. 백오피스 host Alloy는 log·지표를 user host 수신 gateway로 보냅니다. Web Sentry는 끕니다. 흐름은
  [Observability topology](../architecture/platform/observability-topology.md)입니다.
- 저장소에 상위 배포 workflow(`.github/workflows/deploy.yml`), Web CD workflow(`web-cd.yml`), API CD workflow(`api-cd.yml`),
  Backoffice CD workflow(`backoffice-cd.yml`)와 인증서 확인 workflow(`web-tls-check.yml`)가 있고, 모두 `main`에서 실행합니다.
  `main` push는 상위 배포 workflow가 받아 배포 계획이 고른 CD를 api → backoffice → web 순서로 부르고, 기록된 묶음의
  `deploy`·`rollback`·`maintenance`는 각 CD를 직접 dispatch합니다.

## 지금 구성

| 영역        | 지금 구성                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 확인하는 곳(Owner console 메뉴)                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Region      | 서울 `ap-northeast-2`. 외부 가용성 alarm과 그 알림 SNS 주제는 health check 지표가 있는 `us-east-1`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 각 console 오른쪽 위 Region 선택                                                      |
| 도메인·DNS  | `dormduri.com`을 Route 53에서 등록(자동 갱신, transfer lock). Public hosted zone 하나에 apex·`www` A record(host static IP), CAA, SES DKIM record. Canonical Web host는 apex이고 `www`는 apex로 redirect                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Route 53 > Registered domains, Hosted zones                                           |
| Host        | Lightsail instance 하나(서울, Ubuntu 24.04 LTS, Linux 4 GB bundle: 2 vCPU·80 GB SSD·4 TB 전송). Static IP 하나 연결, firewall은 80·443만 열림(22 닫힘), 수동 snapshot 하나. 자동 snapshot은 끈 채 두고 위험한 변경 직전에 수동 snapshot을 찍으며, host는 새 instance와 CD 재배포로 복구한다(Owner 2026-11-05). Instance·static IP·snapshot 이름은 Owner console. 백오피스 host: Lightsail instance 하나(서울, user host와 같은 가용 영역, Ubuntu 24.04 LTS, Linux 2 GB bundle: 2 vCPU·60 GB SSD·3 TB 전송, dual-stack). Static IP·snapshot 없음, firewall 규칙 없음(IPv4·IPv6 모두 닫힘), sshd 끔·mask. 장애 때는 새 host로 바꾼다                                 | Lightsail > Instances, Networking, Snapshots                                          |
| 배포 전달   | 두 host를 Systems Manager hybrid managed node로 등록하고 배포 대상 tag(`dormduri-deploy-target=user-app`·`backoffice-app`)로 지정. Command document는 user host의 `dormduri-web-deploy`·`dormduri-api-deploy`, 백오피스 host의 `dormduri-backoffice-deploy`(배포)·`dormduri-backoffice-bootstrap-owner`(첫 owner 등록 code, Owner 관리 권한만). 배포 동작 `deploy`·`rollback`·`maintenance`, digest 파라미터, host마다 같은 host lock. 배포는 SSH를 쓰지 않음                                                                                                                                                                                                      | Systems Manager > Fleet Manager, Documents                                            |
| 권한        | GitHub OIDC identity provider, host용 role 둘(user host: ECR pull과 Secrets Manager 묶음 셋 읽기, 백오피스 host: 백오피스 repository 넷 pull과 백오피스 묶음 하나 읽기), Web·API·백오피스 서비스마다 GitHub publish role·deploy role. Long-lived access key 없음. 이름은 Owner console                                                                                                                                                                                                                                                                                                                                                                             | IAM > Identity providers, Roles                                                       |
| Registry    | ECR 비공개 repository `dormduri/web`·`dormduri/ingress`·`dormduri/api`·`dormduri/api-migrate`·`dormduri/observability-config`·`dormduri/backoffice-api`·`dormduri/backoffice-web`·`dormduri/backoffice-ingress`·`dormduri/backoffice-observability-config`(서울). Rehearsal image는 지움                                                                                                                                                                                                                                                                                                                                                                           | Amazon ECR > Private registry > Repositories                                          |
| TLS         | Let's Encrypt 인증서 하나(apex·`www`), certbot의 HTTP-01 webroot 갱신, CAA, HSTS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 공개 HTTPS 응답의 인증서 만료일                                                       |
| 외부 가용성 | Route 53 HTTPS health check 하나(apex `/`, SNI) → `us-east-1` CloudWatch alarm 하나 → SNS 주제의 email 구독. 이름과 받는 주소는 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Route 53 > Health checks, CloudWatch(`us-east-1`) > Alarms, SNS(`us-east-1`) > Topics |
| 메일        | SES(서울) domain identity `dormduri.com`(Easy DKIM), 구성 세트 `dormduri-production`과 SNS event destination(BOUNCE·COMPLAINT·DELIVERY_DELAY·REJECT·RENDERING_FAILURE) → SNS 주제의 email 구독. Event destination·주제 이름, 주제 region과 받는 주소는 Owner console. 계정은 sandbox, 요금 plan Essentials                                                                                                                                                                                                                                                                                                                                                         | Amazon SES > Identities, Configuration sets, Account dashboard, Amazon SNS > Topics   |
| DB          | RDS for PostgreSQL 18.6 `db.t4g.micro` Single-AZ 하나(host와 같은 가용 영역). gp3 20 GB(storage autoscaling 상한 50 GB), 저장 암호화(`aws/rds`), public access 끔, 삭제 방지, 자동 백업 14일·PITR, 전용 parameter group([RDS setup checklist](../../infra/aws/rds-setup-checklist.md)의 값), Database Insights Standard, PostgreSQL log를 CloudWatch Logs로(보존 731일). Master user는 RDS가 Secrets Manager에서 관리. Instance·parameter group 이름과 endpoint는 Owner console                                                                                                                                                                                    | RDS > Databases                                                                       |
| DB network  | Lightsail VPC peering(Lightsail 망 ↔ default VPC), DB subnet group, security group은 5432를 두 host(user host·백오피스 host)의 사설 주소 둘(/32)에서만 받음. 사람 조회는 운영자 permission set의 SSM 포트 포워딩으로 백오피스 host를 거침. ID·주소 범위는 Owner console                                                                                                                                                                                                                                                                                                                                                                                            | Lightsail > Account > Advanced, VPC > Peering connections, EC2 > Security groups      |
| Secret      | Secrets Manager 묶음 넷(`/dormduri/production/api/runtime`·`api/migration`·`observability`·`backoffice`)과 RDS 관리 master secret. User host role은 앞의 셋, 백오피스 host role은 `backoffice` 하나만 읽음([Secrets Manager checklist](../../infra/aws/secrets-manager-checklist.md))                                                                                                                                                                                                                                                                                                                                                                              | Secrets Manager > Secrets                                                             |
| DB 경보     | 서울 CloudWatch alarm 다섯(`CPUUtilization`, `CPUSurplusCreditsCharged`, `FreeStorageSpace`, `FreeableMemory`, `DatabaseConnections` ≥ `max_connections` × 0.8) → SNS 주제의 email 구독. 관측 묶음의 Slack webhook은 Alertmanager가 쓰고 DB 경보는 email로 받음. 이름과 받는 주소는 Owner console                                                                                                                                                                                                                                                                                                                                                                  | CloudWatch > Alarms(서울)                                                             |
| 관측        | API 묶음의 관측 다섯(Prometheus·Loki·Alloy·Alertmanager·Grafana), 설정 image `dormduri/observability-config`. 공개 port 없음(host loopback bind), Owner는 관측 permission set의 SSM port forwarding(user host 관측 port 하나씩을 고정한 session document 셋 `dormduri-obs-*`)으로 Grafana·Prometheus·Alertmanager에 접속. 백오피스 host Alloy(설정 image `dormduri/backoffice-observability-config`)가 log·지표를 user host 수신 gateway(`obs-gateway`, 백오피스 host 사설 /32와 token만 받음)로 보냄. 보존 Prometheus 15일·Loki 30일·Alertmanager 120h. 경보는 Slack channel 하나([운영 관측](../../infra/runbooks/operations/observability/production-stack.md)) | Systems Manager > Session Manager·Documents, Slack workspace                          |
| GitHub      | Environment `production`·`production-api`·`production-backoffice`(각각 required reviewer Owner, deployment branch `main`, admin bypass off), repository secret `AWS_PUBLISH_ROLE_ARN`·`AWS_API_PUBLISH_ROLE_ARN`·`AWS_BACKOFFICE_PUBLISH_ROLE_ARN`(publish role ARN), environment secret `AWS_DEPLOY_ROLE_ARN`(`production`)·`AWS_API_DEPLOY_ROLE_ARN`(`production-api`)·`AWS_BACKOFFICE_DEPLOY_ROLE_ARN`(`production-backoffice`)(deploy role ARN), Landing 방문 통계 token repository secret `CLOUDFLARE_WEB_ANALYTICS_TOKEN`                                                                                                                                    | GitHub 저장소 Settings > Environments, Secrets and variables > Actions                |
| 감사 trail  | CloudTrail trail 하나(모든 Region, 관리 이벤트, global service event, log 파일 무결성 검증) → 비공개 S3 bucket(현재 버전 731일 만료). 운영자 SSM 세션 시작 기록이 여기 남음(운영자 접근 정책 `docs/policies/operator-access.md`의 OA-R7·OA-R8). 이름은 Owner console                                                                                                                                                                                                                                                                                                                                                                                               | CloudTrail > Trails, S3 > Buckets                                                     |
| 보존 기간   | Actions run log·run 요약 보존 7일(public 저장소 최대 90일). 남길 것은 7일 안에 단계 이슈 댓글로 옮긴다([Web 단계 배포](../../infra/runbooks/release/web-stage-deploy.md#workflow-구성))                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | GitHub 저장소 Settings > Actions > General > Artifact and log retention               |
| 방문 통계   | Cloudflare Web Analytics site `dormduri.com` 하나(DNS를 옮기지 않는 manual setup, 무료). Landing(`/`)만 build 때 넣은 token으로 script를 불러온다. 계정 이름은 Owner console                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Cloudflare dashboard > Web Analytics                                                  |

- 운영자의 host 접근은 Systems Manager Session Manager를 기본으로 씁니다. User host의 SSH는 break-glass로만 쓰고, Owner가
  Lightsail browser SSH 허용 규칙을 잠시 켠 뒤 끝나면 지웁니다(22는 평소 닫힘). 백오피스 host에는 SSH 길이 없고(sshd 끔·mask),
  SSM이 끊기면 새 host로 바꿉니다([백오피스 단계 배포](../../infra/runbooks/release/backoffice-stage-deploy.md#비상-절차)).
- SES SNS event destination에는 메일마다 생기는 Deliveries를 넣지 않았습니다. 알림 본문에는 event 종류와 관계없이 받는 사람
  주소가 담깁니다. Delivery는 API 단계 auth release 준비 때 구성 세트 CloudWatch event destination(주소 없는 지표)으로
  더합니다([SES setup checklist](../../infra/aws/ses-setup-checklist.md#delivery-지표-cloudwatch-event-destination)).
- Sandbox 해제(production access)는 공개 Landing URL이 생긴 뒤 요청합니다.

## 계정과 비용 알림

- AWS Organizations와 IAM Identity Center(서울 organization instance)를 씁니다. Root와 Identity Center 사용자는 MFA를 켭니다.
- 사람과 agent는 Identity Center의 단기 credential만 씁니다. Agent는 읽기 전용 permission set을 씁니다. 백오피스 화면과 사람 DB
  조회는 백오피스 host 포워딩만 허용하는 운영자 permission set을 씁니다. 관측 도구는 user host의 관측 port 셋만 여는 관측
  permission set을 씁니다. Long-lived access key를 만들지 않고, GitHub workflow가 AWS를
  쓸 때는 OIDC로 받은 단기 role credential(publish role·deploy role)만 씁니다.
- AWS Budgets에 월 $80 budget 하나와 알림 넷(실제 비용 50%·80%·100%, 예측 비용 100%)을 둡니다. 알림을 받으면
  [서버 비용](./server-costs.md#청구서-확인)의 확인 절차를 따릅니다.
- 비용이 드는 resource 생성·구매·삭제와 권한 부여는 Owner가 console에서 하거나 행동마다 Owner 승인을 받습니다. 부하 test나 관측
  long run처럼 일시적인 resource는 종료 시간을 정하고 정리를 확인합니다.
- 확인하는 곳: AWS Organizations, IAM Identity Center > Users·Permission sets, Billing and Cost Management > Budgets

## 이후 단계에서 정할 입력

지금 Legal 단계까지 정하지 않은 입력입니다. 각 단계의 준비 작업이 그 단계가 올리거나 바꾸는 구성요소의 입력을 정하고, 그 입력이
정해지면 그 단계의 CD를 구성할 수 있습니다. DB change ownership은 DB를 들이는 단계의 준비 작업이 그 단계 CD 전에 정합니다.
정해진 입력은 이 문서의 지금 구성 표로 옮깁니다. DB change ownership(migration principal과 실행 순서:
[DB operator scripts](../../infra/db/README.md#release-order)), network와 principal(DB network·권한 행), secret 전달
([Secrets Manager checklist](../../infra/aws/secrets-manager-checklist.md)), 관측 stack의 위치·접근 경로·경보 채널과 Web Sentry
끔([Observability topology](../architecture/platform/observability-topology.md#지금-단계))은 API 단계 준비에서, BackOffice의 host·배포·권한
경계([Production runtime topology](../architecture/platform/production-runtime-topology.md))는 백오피스 단계 준비에서 정했습니다. 단계 범위 원칙은
[Production runtime safety](../policies/production-runtime-safety.md) `PRS-R48`이 소유합니다.

| 입력                 | 정할 내용                                                                                                        | 관련 문서                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| API public host      | API를 공개할 host, CORS·realtime origin·cookie 범위 최종값, health·readiness·metrics의 공개·비공개 경계          | [Production release readiness](../../infra/runbooks/release/production-release-readiness.md) |
| API release·rollback | release·rollback SLO와 evidence 보존 기간(rollout 방식과 readiness 실패 때 중단 기준은 API 배포 document가 정함) | [Release rollback](../../infra/runbooks/incidents/release-rollback.md)                       |

## 이 문서를 고치는 때

- Resource를 만들거나 지우거나 상태를 바꾸는 작업은 같은 PR이나 바로 뒤 문서 PR에서 이 문서를 고칩니다. 비용 항목이 바뀌면
  [서버 비용](./server-costs.md)도 함께 고칩니다.
- 배포·rollback·점검 mode 절차는 이 문서에 쓰지 않고 [`infra/runbooks/`](../../infra/runbooks/README.md)에 둡니다.
