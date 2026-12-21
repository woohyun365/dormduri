# AWS target checklists

`infra/aws`는 배포 target으로 고른 AWS에서 운영자와 release 담당 세션이 확인할 **release-gated 입력 목록**과
setup checklist를 소유한다. 지금 적용한 구성과 계정·비용 알림은
[`infra/README.md#production-environment`](../README.md#production-environment)가 설명한다. 현재 resource를 생성하거나
AWS SDK/CLI를 실행하는 IaC 디렉터리가 아니다.

Web 단계 CD가 쓰는 계정 resource와 관측 도구 접속의 정책 원본도 여기 둔다. Account·repository ID 같은 값은 `<ACCOUNT_ID>`,
`<GITHUB_OWNER_ID>`, `<GITHUB_REPO_ID>` placeholder로 두고 Owner가 console에서 채운다(파일에 실제 값을 쓰지 않는다).

- `iam/host-role.trust.json`·`iam/host-role.ecr-pull.json`: Lightsail host를 SSM hybrid managed node로 등록하는 service
  role(trust `ssm.amazonaws.com`)과 그 role이 다섯 ECR repository(`dormduri/web`·`ingress`·`api`·`api-migrate`·
  `observability-config`)에서 image를 받는 권한
- `iam/host-role.secrets-read.json`: 같은 host role이 Secrets Manager 묶음 셋(`/dormduri/production/api/runtime`·
  `api/migration`·`observability`)만 읽는 권한(`secrets-manager-checklist.md`)
- `iam/publish-role.trust.json`·`iam/publish-role.permissions.json`: GitHub Actions가 image를 ECR에 올리는 OIDC role
- `iam/deploy-role.trust.json`·`iam/deploy-role.permissions.json`: GitHub Actions가 SSM document를 부르는 OIDC role(provenance
  검증과 SBOM 확인을 위한 두 repository의 manifest 읽기 포함)
- `iam/api-publish-role.*`·`iam/api-deploy-role.*`: API 묶음(`api-cd`)이 쓰는 같은 모양의 두 OIDC role. 세 API repository만
  다루고, deploy role은 environment `production-api`에서만 `dormduri-api-deploy` document를 부른다. 어느 OIDC role도 secret을
  읽지 않는다
- `iam/backoffice-publish-role.*`·`iam/backoffice-deploy-role.*`: 백오피스 묶음(`backoffice-cd`)이 쓰는 같은 모양의 두 OIDC role.
  네 백오피스 repository(`dormduri/backoffice-api`·`backoffice-web`·`backoffice-ingress`·`backoffice-observability-config`)만
  다루고, deploy role은 environment
  `production-backoffice`에서만 `dormduri-backoffice-deploy` document를 tag `dormduri-deploy-target=backoffice-app` node에 부른다.
  첫 owner 등록 code document(`dormduri-backoffice-bootstrap-owner`)와 앱 밖 owner 명령 document
  (`dormduri-backoffice-owner-recovery`)는 어느 OIDC role도 부르지 못한다
- `iam/backoffice-host-role.ecr-pull.json`·`iam/backoffice-host-role.secrets-read.json`: 백오피스 host role
  (`dormduri-backoffice-host-ssm`, trust는 `host-role.trust.json`과 같음)이 네 백오피스 repository에서 image를 받고 Secrets Manager
  `/dormduri/production/backoffice` 하나만 읽는 권한. User host role과 서로의 repository·secret에 닿지 않는다
- `iam/api-ses-send-role.trust.json`·`iam/api-ses-send-role.permissions.json`·`iam/host-role.ses-assume.json`: API SES 발신 전용
  role `dormduri-api-ses-send`(user host role만 assume, `dormduri.com` From 주소·구성 세트 하나로 SendEmail과 배포 전 메일 설정
  확인의 읽기 셋)와 user host role의 그 assume 권한. user host role 이름은 `<USER_HOST_ROLE_NAME>` placeholder다
  ([SES checklist IAM](ses-setup-checklist.md#iam))
- `iam/github-oidc-sub-template.json`: 저장소의 GitHub OIDC `sub` claim 설정. 여섯 OIDC role trust가 이 형식으로 대조한다
- `ecr/lifecycle-policy.json`: 아홉 ECR repository에 같이 쓰는 image 보존 규칙
- 백오피스 관측 설정 repository(`dormduri/backoffice-observability-config`, Alloy 설정과 Alloy image 판 조각을 담는 FROM scratch
  image): 그 image를 처음 싣는 승격 PR을 merge하기 전에 Owner가 다른 repository와 같게 만든다(tag
  immutability, `ecr/lifecycle-policy.json`). 같은 시점에 백오피스 publish·deploy·host role에 위 정책 원본의 그 repository 줄을
  더한다. 없으면 승격 뒤 첫 `backoffice-cd` build가 push에서 멈춘다(host는 바뀌지 않음)
- `ssm/dormduri-obs-grafana.json`·`ssm/dormduri-obs-prometheus.json`·`ssm/dormduri-obs-alertmanager.json`·
  `iam/observability-forward.permissions.json`: 관측 도구 접속. Session document 셋은 user host loopback의 Grafana(3001)·
  Prometheus(9090)·Alertmanager(9093) port를 하나씩 고정해 포워딩하고 port·host 매개변수가 없다. 관측 permission set의
  inline 정책은 tag `dormduri-deploy-target=user-app` node에 이 document 셋으로만 session을 열고
  (`ssm:SessionDocumentAccessCheck`로 기본 shell을 막음), node 조회와 자기 session의 data channel·종료·재개만 더한다

- `rds-setup-checklist.md`: PostgreSQL 18, private network, backup/PITR, SSL, connection budget
- `secrets-manager-checklist.md`: Secrets Manager 묶음, host role secret reader, secret을 읽지 않는 OIDC release principal,
  mounted-file application read source와 rotation 입력

API secret과 Lightsail host 준비 상태는 각각
[`api-secrets-manager/readiness.md`](../release/runbooks/components/api-secrets-manager/readiness.md),
[`lightsail-runtime/readiness.md`](../release/runbooks/components/lightsail-runtime/readiness.md)에서 닫는다.

- `ses-setup-checklist.md`: region, verified identity, sandbox 해제, mail smoke 입력

체크박스는 준비 항목이며 **실제 target evidence가 아니다**. 실제 provider, operator, 수집 시각과 결과는
[`infra/release/runbooks/components/infrastructure-target/evidence.md`](../release/runbooks/components/infrastructure-target/evidence.md)의
형식으로 [실제 값의 기록 위치](../release/runbooks/production-release-evidence.md#실제-값의-기록-위치)에 남긴다. Resource
identifier 같은 식별자는 [식별자 규칙](../README.md#식별자-규칙)을 따른다.
