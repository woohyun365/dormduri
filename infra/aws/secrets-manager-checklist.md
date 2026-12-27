# AWS Secrets Manager checklist

이 문서는 API·백오피스 production secret을 AWS Secrets Manager에 묶음으로 저장하고, Lightsail host(user host·백오피스 host)의
배포 document가 host credential로 꺼내 read-only 파일로 설치하는 운영 checklist다. 실제 secret 원문은 이 문서, Git commit, issue, CI log,
`.artifacts/`에 남기지 않는다.

## 책임 용어

- **Secret origin**: 원본과 version을 소유하는 AWS Secrets Manager(아래 묶음 넷과 RDS가 관리하는 master secret).
- **Secret reader**: user host의 host role. SSM이 hybrid managed node에 주는 1시간 임시 credential이며, release plane 안의
  API 배포 document(`dormduri-api-deploy`)와 관측 배포가 묶음을 꺼낼 때, 그리고 operator의 restore drill Run Command가 복원
  DB용 secret을 user host 임시 파일로 쓸 때만 쓴다(`infra/database/runbooks/backup-restore.md`). 백오피스 묶음은
  백오피스 host의 host role이 백오피스 배포 document(`dormduri-backoffice-deploy`)에서만 꺼낸다(아래 IAM).
- **Release principal**: GitHub protected environment가 OIDC로 받는 짧은 수명의 AWS IAM role. SSM document를 부를 뿐 secret을
  읽지 않는다.
- **Application read source**: API container에 read-only로 mount되는 release별 secret 파일.

Lightsail instance는 EC2 instance profile과 같은 workload service role을 제공하지 않는다. Host role credential은 SSM Agent가
받아 쓰는 임시 credential이고, host나 container에 `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` 같은 장기 credential을 저장하지
않는다. API의 SES 발신 credential은 Secrets Manager 묶음이 아니라 host role로 발신 전용 role을 assume한 1시간짜리 임시
credential이고, host 갱신 timer가 읽기 전용 mount 디렉터리에 바꿔 쓴다([AWS SES setup checklist](ses-setup-checklist.md#iam)).

## Source boundary

- 기본 local/test/docker path는 `SECRET_SOURCE=env`다. Private `.env.api`가 값을 직접 주입한다.
- Lightsail production path는 `SECRET_SOURCE=mounted-files`와 `SECRET_MOUNT_DIRECTORY`를 사용한다. 배포 document가 JSON 묶음을
  key별 파일로 풀어 둔다.
- `SECRET_SOURCE=aws-secrets-manager`는 EC2/ECS처럼 credential-provider chain을 안전하게 제공하는 runtime adapter 호환성을 위한
  경로이며 Lightsail production 기본값이 아니다. 이 adapter만 env key별 plain string(`SECRET_NAME_PREFIX/<ENV_KEY>`)을 읽는다.
- App-level retention/RRPD/vault payload 암호화 key rotation은 deployment secret storage와 다른 경계다.

## Secret 묶음

| Secret 이름                          | Key                                                                                                                                             | 읽는 주체                                   |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `/dormduri/production/api/runtime`   | `apps/api/docker/secret-mount.contract.json`의 `requiredFiles` 29개, 선택 `optionalFiles`(`SENTRY_DSN`)                                         | host role(API 배포 document, restore drill) |
| `/dormduri/production/api/migration` | `MIGRATION_DATABASE_URL`                                                                                                                        | host role(migrate one-off, restore drill)   |
| `/dormduri/production/observability` | `SLACK_ALERT_WEBHOOK_URL`, `GRAFANA_ADMIN_PASSWORD`, 선택 `SLACK_OPERATIONS_WEBHOOK_URL`·`BACKOFFICE_HOST_PRIVATE_IP`·`BACKOFFICE_INGEST_TOKEN` | host role(관측 배포)                        |
| `/dormduri/production/backoffice`    | `apps/backoffice-api/docker/secret-mount.contract.json`의 `requiredFiles` 12개                                                                  | 백오피스 host role(백오피스 배포 document)  |
| RDS 관리 master secret(이름은 RDS)   | master user                                                                                                                                     | 사람(break-glass)만                         |

- 각 묶음의 `SecretString`은 key를 이름으로 갖는 JSON object다. 값은 비어 있지 않은 문자열이다.
- runtime 묶음의 key 목록은 contract가 원본이고, contract는 `apps/api/src/app/config/composition/api-config.registry.ts`의 production
  required secret과 같다(`apps/api/test/operations/platform/lightsail-secret-delivery.spec.ts`).
- contract의 `requiredFiles`가 바뀐 변경을 `main`에 올리면 runtime 묶음의 key 변경, AWS document `dormduri-api-deploy` 새 버전,
  [Host 도구 document](../release/runbooks/api-stage-deploy.md#host-도구-document) 새 버전과 재전송을 같은 때(그 변경을 담은 `api-cd` 실행의 deploy 승인 전)에 한다. `optionalFiles`의 key는 그 key를 아는 host 도구를 다시
  보내고 배포 document 판이 기본이 된 뒤에만 넣는다(앞 판은 여분 key로 거부한다). 빼는 것은 언제든 되고, Sentry를 되돌릴 때는 key를 먼저 빼고 재배포한 뒤
  배포 document와 host 도구를 같은 앞 판으로 돌린다([API Sentry readiness](../release/runbooks/components/api-sentry/readiness.md)). Document의 묶음 설치는 빠진 key와 여분 key를 모두 거부하므로(아래
  Host 전달 2) 한쪽만 바뀐 동안의 deploy·rollback은 `secret-invalid`로 멈춘다(돌고 있는 API는 그대로). API는 자기 image가 요구하는
  파일만 읽으므로 이전 image가 요구하는 key가 묶음에 남아 있으면 새 document로 이전 image를 rollback해도 뜬다. 보존 key 바꾸기처럼
  이전 image의 필수 key를 빼는 변경 뒤에는 뜨지 않는다([보존 key 바꾸기](../release/runbooks/api-stage-deploy.md#보존-key-바꾸기) 되돌림).
- runtime 묶음의 `AUTH_SIGNUP_ALLOWLIST`는 베타 가입 허용 목록이다([인증 정책](../../docs/policies/authentication.md) AU-R158). 값은
  학교 이메일 주소 문자열의 JSON 배열이고, 빈 배열(`[]`)이면 아무도 가입할 수 없다. API는 가입 방식이 `allowlist`(API compose
  `AUTH_SIGNUP_MODE`)일 때만 이 목록으로 가입 code 요청과 가입 완료를 판정한다. 목록을 바꾸는 것은 Owner 일이고 아래
  [Rotation / rollback](#rotation--rollback)의 값 교체와 같다(새 version을 `AWSCURRENT`로 만든 뒤 API 배포 document를 지금 digest로
  다시 실행). Key 집합은 그대로이므로 document 새 버전은 필요 없고, 목록에서 뺀 주소로 이미 가입한 계정은 그대로다.
- runtime 묶음의 `SES_FROM_EMAIL`(SES에서 확인한 domain의 발신 주소)과 `SES_REPLY_TO_EMAIL`(공개 문의 메일함, 답장이 가는 곳)도
  같은 값 교체로 바꾼다.
- 허용 목록·메일 주소 값은 저장소·계획·증거·issue·PR에 쓰지 않는다.
- DB URL 형식: runtime 셋은 `sslmode=verify-full&sslrootcert=/etc/dormduri/rds-ca/root.pem`, migration은
  `sslmode=require&sslcert=/etc/dormduri/rds-ca/root.pem&sslaccept=strict`(`infra/database/README.md` RDS SSL / CA bundle).
- Prometheus scrape token은 runtime 묶음의 `METRICS_BEARER_TOKEN` 값을 같이 쓴다.
- 관측 묶음의 `BACKOFFICE_HOST_PRIVATE_IP`(백오피스 host 사설 IPv4)와 `BACKOFFICE_INGEST_TOKEN`(base64url 32~256자)은 둘 다 두거나
  둘 다 빼야 한다. 둘이 있으면 API 배포 document가 user host 수신 gateway의 접근 include(`gateway-access.conf`, 그 /32와 Bearer
  token만 받음)를 쓰고, 없으면 모두 거부하는 include를 쓴다. 한쪽만 있거나 형식이 틀리면 관측 단계가 실패한다(fail-open, API는
  그대로). Token은 백오피스 묶음의 `OBSERVABILITY_INGEST_TOKEN`과 같은 값이어야 한다. 바꿀 때는 두 묶음을 함께 바꾸고 `api-cd`·
  `backoffice-cd`를 차례로 다시 배포한다(그 사이 백오피스 지표·log가 401로 끊겨 `BackofficeTelemetryAbsent`가 올 수 있다).
- 관측 묶음의 `SLACK_OPERATIONS_WEBHOOK_URL`(백오피스 운영 처리 요청 channel의 Slack webhook)은 선택이다. 있으면 API 배포 document가
  그 값을, 없으면 `SLACK_ALERT_WEBHOOK_URL` 값을 `slack-operations-webhook-url`로 써서 운영 경보가 장애 channel로 간다. 이 key를 아는
  host 도구([Host 도구 document](../release/runbooks/api-stage-deploy.md#host-도구-document))가 깔린 뒤에만 넣는다(앞 판 도구는
  여분 key로 관측 묶음을 거부해 관측 단계가 실패한다, fail-open). Host 도구를 앞 판으로 돌릴 때는 key를 먼저 뺀다.
- 백오피스 묶음의 key 목록(`apps/backoffice-api/docker/secret-mount.contract.json`)을 바꾼 변경을 `main`에 올리면 묶음의 key 변경과
  AWS document `dormduri-backoffice-deploy` 새 버전을 같은 때(그 변경을 담은 `backoffice-cd` 실행의 deploy 승인 전)에 한다. 한쪽만
  바뀐 동안의 deploy·rollback은 `secret-invalid`로 멈춘다(돌고 있는 백오피스는 그대로).
- 백오피스 묶음 key: `BACKOFFICE_DATABASE_URL`(`dormduri_backoffice` LOGIN user), `BACKOFFICE_RETENTION_DATABASE_URL`
  (`dormduri_backoffice_retention`), `BACKOFFICE_DISCLOSURE_DATABASE_URL`(`dormduri_backoffice_disclosure`). 세 값은 서로 달라야
  하고 모두 runtime 셋과 같은 `sslmode=verify-full` 형식이다.
  `BACKOFFICE_TOTP_ENCRYPTION_KEY`(32 byte base64, 잃으면 모든 TOTP 재등록이라 Owner 오프라인 사본을 둔다),
  `BACKOFFICE_METRICS_BEARER_TOKEN`(32자 이상, 백오피스 Alloy가 같은 값으로 긁는다), `OBSERVABILITY_INGEST_URL`(`http://<user host
사설 IP>:9480`, 공개 저장소에 두지 않음), `OBSERVABILITY_INGEST_TOKEN`(위 관측 묶음 token과 같음),
  `RETENTION_OPEN_KEYS_JSON`(보존 봉투를 여는 용도별 개인키 목록), `RETENTION_IDENTITY_HMAC_KEY_BASE64`·
  `RETENTION_IDENTITY_HMAC_KEY_VERSION`(runtime 묶음의 같은 이름 값과 같아야 이메일로 식별 anchor를 찾는다),
  `AUTH_PERSISTENCE_HMAC_SECRET`·`AUTH_PERSISTENCE_HMAC_KEY_VERSION`(사용자 API가 쓰는 값과 같아야 메일 주소로 코드 요청을 찾는다. 백오피스
  배포의 [조회 비밀 확인](../release/runbooks/backoffice-stage-deploy.md#조회-비밀-확인)이 저장된 로그인 기록 하나와 견줘 비밀이 다르면 실패한다. Key
  version이 다르거나 견줄 기록이 없으면 `unverified`를 내고 배포가 이어지므로, 배포가 끝난 것만으로 두 값이 맞다고 보지 않고 결과가 `match`인지
  본다. 바꿀 때는 두 묶음을 같은 release에서 함께 바꾼다).
- `RETENTION_OPEN_KEYS_JSON`은 용도 이름을 key로, 그 용도의 오프라인 사본 `offline/<용도>.open-keys.json` 배열을 값으로 갖는 JSON
  object 한 줄이다. 용도 일곱(`IDENTITY`·`CHAT_BODY`·`NICKNAME_AUDIT`·`ACADEMIC_IDENTITY_AUDIT`·`SEASON_PROFILE_HISTORY`·
  `MATCH_HISTORY`·`AUTH_SECURITY_RECORD`)이 모두 있어야 하고 하나라도 빠지거나 비면 백오피스 API가 뜨지 않는다. 옛 대칭 key
  봉투가 남아 있으면 그 용도 배열에 `{"type":"legacy-aes-256-gcm","keyVersion":…,"keyBase64":…}` 항목을 더한다. 공개키를 새
  version으로 바꾸면 이 배열에 새 개인키를 더하고, 옛 항목은 그 version 행이 남아 있는 동안 지우지 않는다. Owner 기기에서 값을
  화면에 내지 않고 만든다.
- KMS: Secrets Manager의 AWS managed key `aws/secretsmanager`를 쓴다. Customer-managed CMK는 key policy, rotation, 비용,
  break-glass 운영 절차가 준비된 뒤 별도 변경으로 도입하고, 그때 host role에 그 key의 `kms:Decrypt`를 더한다.

## Host 전달

API 배포 document(`infra/user-host/api/ssm/deploy-api.sh`)가 rollout 전에 다음을 한다. 쓰는 도구 둘(`secret_bundle.py`와 contract)은
Owner가 미리 깐 host 도구이고, 배포 document와 다른 판이면 1 전에 `host-tools`로 멈춘다.

1. Host role로 `get-secret-value`를 부르고 받은 JSON은 pipe로만 넘긴다. SSM 출력과 host log에 값이 남지 않는다.
2. `secret_bundle.py`(host의 `python3`, contract를 읽음)가 `/opt/dormduri/secrets/api/releases/<release>`에 key별 파일을 쓴다.
   파일 0400, 디렉터리 0500, 소유 10001:10001이다. 이름·mode·크기·symlink·빠진 key·여분 key를 검사하고, 그 판정은 Node 구현
   (`infra/user-host/api/*-api-secret-bundle.sh`, rehearsal·fixture 경로)과 같다
   (`infra/user-host/test/secret-bundle-parity.spec.ts`).
3. 새 API container에 그 release를 read-only로 mount한다(`/run/secrets/dormduri-api`). Readiness와 host 안 smoke가 통과한 뒤에만
   `current` link를 그 release로 바꾼다.
4. 남기는 release는 `current`와 그 직전 성공 release 둘이다(contract `minimumRetainedReleases`). Readiness까지 가지 못한 release는
   그 실패 처리에서 지운다. 그래서 실패가 이어져도 돌고 있는 release는 지워지지 않는다.
5. Migration 묶음은 release 디렉터리에 두지 않는다. migrate one-off 직전에 root 전용 임시 디렉터리(0700)에
   `MIGRATION_DATABASE_URL`과 role smoke가 쓰는 runtime DB URL 셋을 0400·10001 파일로 쓰고, migrate container에만 파일 단위
   read-only로 mount한 뒤 그 단계가 끝나면 성공·실패와 관계없이 지운다. API container에는 mount하지 않는다.
6. API bootstrap이 Nest `AppModule`을 import하기 전에 mount된 required secret을 읽어 process env에 적용한다. Bootstrap failure는
   bounded code만 stderr에 남기고 secret name/value나 raw provider payload를 출력하지 않는다. Config registry validation이
   placeholder/local default를 fail-fast한다.

## IAM

- Host role: `infra/aws/iam/host-role.secrets-read.json`. 위 user host 묶음 셋의 `secretsmanager:GetSecretValue`만 허용한다(resource는
  이름 뒤에 Secrets Manager가 붙이는 6자 suffix를 받는 `-??????`). RDS 관리 master secret과 다른 secret은 읽지 못한다.
- 백오피스 host role: `infra/aws/iam/backoffice-host-role.secrets-read.json`. 백오피스 묶음 하나만 읽는다. User host 묶음은 읽지
  못하고, user host role도 백오피스 묶음을 읽지 못한다.
- GitHub OIDC role(web·api·백오피스의 publish·deploy): secret 읽기 권한이 없다. `infra/aws/scripts/policy-templates.mjs`가 정책 원본을
  대조한다.

## 만들기·값 바꾸기

값이 shell history나 process 목록에 남지 않게 0600 임시 파일을 `file://`로 넘기고 바로 지운다. 실제 운영에서는 보안 승인된
terminal을 사용한다.

```bash
umask 077
"${EDITOR:-vi}" bundle.json   # {"KEY": "value", ...} 형식으로 쓴다
aws secretsmanager put-secret-value --region ap-northeast-2 \
  --secret-id /dormduri/production/api/runtime --secret-string file://bundle.json
rm -f bundle.json
```

처음 만들 때는 같은 형식으로 `create-secret --name <secret 이름> --secret-string file://bundle.json`을 쓴다.

## Account-free dry-run

Secret inventory dry-run은 값을 읽거나 출력하지 않고, 코드 registry 기준 env key와 mount contract만 확인한다.

```bash
SECRET_SOURCE=mounted-files \
NODE_ENV=production \
SECRET_MOUNT_DIRECTORY=/run/secrets/dormduri-api \
pnpm --dir apps/api secrets:inventory
```

`.env.api.lightsail`에는 `SECRET_SOURCE=mounted-files`, `SECRET_MOUNT_DIRECTORY`, non-secret runtime key만 둔다. AWS credential은
두지 않는다.

## Rotation / rollback

- 값 교체: `put-secret-value`로 새 version을 `AWSCURRENT`로 만든 뒤 API 배포 document를 지금 digest로 다시 실행한다(`deploy`).
  Document는 `deploy`·`rollback` 모두 `AWSCURRENT`를 다시 꺼내 새 secret release로 설치한다. Auth를 연 뒤 host `previous`가
  가입 판정 전 묶음인 동안 이 다시 실행의 외부 smoke가 실패하면 CD는 되돌리지 않고 API를 내린다(`signup-gate-missing`,
  release-rollback runbook의 User host 경계 절).
- 보존 data key([data-retention.md](../../docs/policies/data-retention.md) DR-R24)는 위 값 교체만으로 바꾸지 않는다. runtime 묶음에는
  봉투를 만드는 용도별 공개키와 그 version(`RETENTION_IDENTITY_PUBLIC_KEY_BASE64`·`RETENTION_IDENTITY_KEY_VERSION`,
  `RETENTION_VAULT_<용도>_PUBLIC_KEY_BASE64`·`_KEY_VERSION` 여섯 쌍)과 식별 HMAC key·version(`RETENTION_IDENTITY_HMAC_KEY_BASE64`·
  `RETENTION_IDENTITY_HMAC_KEY_VERSION`)만 있고, 봉투를 여는 개인키는 사용자 API 묶음에 두지 않는다. 새 key는 Owner 기기에서
  `node scripts/ops/retention-keys/generate.mjs --out <새 디렉터리>`로 만든다(값을 화면에 내지 않고, `api/` 파일은 runtime 묶음 값,
  `offline/` 파일은 개인키 오프라인 사본이자 백오피스 열람 key). 공개키를 새 version으로 바꾸면 그 뒤 봉투만 새 key로 만들어지고
  이전 봉투는 그 version 개인키로만 열리므로, 옛 version 행이 남아 있는 동안(정리 작업 지표 `api_retention_backlog_total`의
  `identity_key_version`·`vault_key_version`) 그 개인키 사본을 지우지 않는다. 식별 HMAC key를 바꾸면 이미 저장한 `emailHash`·
  `anonymizedActorKey`와 대조가 끊긴다. 재가입 제한(`RegistrationBlock`, DR-R26)과 다시 가입한 계정에 이을 기록(`AccountCarryover`, DR-R27)도 이 key의 hash로만 대조하므로, 끝나지 않은 제한이나 이을 기록이 있는
  동안 key를 바꾸려면 옛 version key로도 대조하는 code를 먼저 배포한다. 회전·분실·옛 key 지우기의 순서는
  [열람·보존 runbook의 key 관리](../../docs/runbooks/rrpd-disclosure.md#5-key-관리), 옛 대칭 key에서 바꾸는 배포의 순서는
  [API 단계 배포의 보존 key 바꾸기](../release/runbooks/api-stage-deploy.md#보존-key-바꾸기)다.
- Database credential: RDS role 비밀번호 변경, 묶음 갱신, API 배포 document 실행을 같은 change window에 묶는다. 그 사이 옛
  비밀번호로 도는 container는 새 연결을 열지 못한다.
- Secret value rollback: 직전 version을 `AWSCURRENT`로 되돌린(`update-secret-version-stage`) 뒤 document를 다시 실행한다. Image
  rollback(`rollback`)은 secret 값을 되돌리지 않는다.
- Secret value rollback을 수행해도 Git history나 report에 원문을 남기지 않는다.

## Failure taxonomy

API code는 AWS error를 bounded category로만 노출한다.

| Category             | 의미                                | 운영 대응                                   |
| -------------------- | ----------------------------------- | ------------------------------------------- |
| `MISSING`            | secret name이 없거나 값이 비어 있음 | name prefix와 secret inventory 확인         |
| `ACCESS_DENIED`      | IAM/role/region/account 불일치      | role policy, task/instance profile 확인     |
| `DECRYPTION_FAILURE` | KMS decrypt 실패                    | KMS key policy와 secret encryption key 확인 |
| `THROTTLED`          | Secrets Manager API rate 제한       | retry/backoff, deploy fanout 축소           |
| `TRANSIENT`          | AWS internal/timeout 계열           | retry, AWS status 확인                      |
| `UNSUPPORTED_BINARY` | SecretBinary 사용                   | plain `SecretString`으로 재저장             |
| `INVALID_PATH`       | mount root 밖 경로 또는 잘못된 이름 | bundle generator와 contract 확인            |
| `UNSAFE_FILE`        | symlink 또는 regular file 아님      | host 설치 mode와 bundle 교체                |
| `TOO_LARGE`          | file size 상한 초과                 | 잘못된 bundle 제거 후 재materialize         |
| `UNKNOWN`            | 분류되지 않은 오류                  | raw value 없이 bounded 로그로 조사          |
