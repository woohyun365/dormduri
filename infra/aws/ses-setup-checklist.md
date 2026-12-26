# AWS SES setup checklist

이 문서는 돔두리 API의 인증/비밀번호 재설정 메일을 AWS SES로 발송하기 전에 운영자가 확인해야 하는 체크리스트다. App code는 `EMAIL_PROVIDER=ses`와 SESv2 `SendEmail` adapter를 사용하고, 실제 AWS resource 생성/도메인 DNS 변경/production access 요청은 운영자가 명시적으로 수행한다.

지금 적용한 SES 구성(identity, 구성 세트, event destination, sandbox 상태, 요금 plan)은 [Production environment](../README.md#production-environment)의 메일 행이 소유하고, 이 문서는 준비·시험 절차와 release 조건을 소유한다. 이 문서와 그 실행 기록은 [식별자 규칙](../README.md#식별자-규칙)을 따른다. 아래 주소·account·ARN은 placeholder이고 실제 값은 private env와 Owner console에만 둔다.

## Required env

API env에는 아래 값이 있어야 한다(user host는 `SES_CREDENTIALS_FILE`도, 아래 [IAM](#iam)). Local은 private `.env.api`가 모두 준다. User host는 발신·답장 주소 둘(`SES_FROM_EMAIL`·
`SES_REPLY_TO_EMAIL`)을 runtime secret 묶음 key로 받고([Secrets Manager 점검](secrets-manager-checklist.md)), 나머지는 API compose
조각(`infra/user-host/api/compose.yml`, 값은 `infra/user-host/api/.env.api.lightsail.example`과 같음)이 준다. 주소 값은 Git에 쓰지
않는다.

```bash
EMAIL_PROVIDER=ses
SES_REGION=ap-northeast-2
SES_FROM_EMAIL=no-reply@example.com
SES_FROM_NAME=돔두리
SES_REPLY_TO_EMAIL=support@example.com
SES_CONFIGURATION_SET=dormduri-production
```

- `SES_FROM_EMAIL`은 SES verified identity 범위에 포함되어야 한다.
- Application config에서는 `SES_CONFIGURATION_SET` key를 뺄 수 있지만(key를 두고 값을 비우면 env schema가 거부한다) production release에는 bounce·complaint·reject·delivery delay·rendering failure event destination과 Delivery CloudWatch event destination이 연결된 구성 세트를 둔다. delivery는 메일마다 생기므로 사람 메일함으로 보내지 않고 받는 사람 주소가 없는 CloudWatch 지표로 본다([Delivery 지표](#delivery-지표-cloudwatch-event-destination)).
- secret 값은 Git commit, Docker image layer, application log, metric label에 남기지 않는다.

## 요금 plan

- SES 요금은 plan 단위다. 2026-07-21부터 새 계정(과 2025-06-01 이후 SES 사용 기록이 없는 계정·Region 조합)의 기본 plan은 Essentials이고 고정 월요금이 없다. 보낸 메일 수만큼 단가가 붙는다.
- Mailbox simulator로 보낸 메일도 일반 수신자에게 보낸 메일과 같은 단가로 청구된다.
- SNS event destination의 알림은 SNS 요금이 따로 붙는다.
- 구성 세트의 CloudWatch event destination은 지표마다 CloudWatch 요금이 붙는다. SES 기본 계정 지표는 무료다.
- 단가와 실제 월 금액은 [서버 비용](../README.md#server-costs)이 소유한다. 근거: [SES pricing](https://aws.amazon.com/ses/pricing/)(2026-10-31 확인).

## Identity / DKIM / sandbox

1. SES region을 production API region과 맞춘다. 초기 기준은 `ap-northeast-2`다. Identity와 sandbox 상태는 Region마다 따로다.
2. SES에서 domain identity를 생성한다. 돔두리는 `dormduri.com` domain identity를 쓴다.
3. Domain identity의 Easy DKIM DNS record를 DNS provider(Route 53 hosted zone)에 등록한다.
4. Identity verification 상태와 DKIM 상태가 성공인지 확인한다.
5. Sandbox 상태에서는 확인된 주소·domain과 mailbox simulator에만 보낼 수 있다. 실제 사용자 발송 전 SES production access를 요청한다.
6. 고정 outbound IP는 SES email sending 자체의 필수 조건이 아니다.

## 결과 알림: SNS event destination

구성 세트의 SNS event destination이 결과 event를 SNS 주제로 보내고, 운영자는 그 주제의 email 구독으로 받는다. Event destination·주제 이름, 주제 Region과 구독 주소는 Owner console에 있다.

1. SNS 주제는 **Standard**로 만든다. SES는 FIFO 주제를 지원하지 않는다.
2. 주제 접근 정책에 SES의 `sns:Publish`를 허용하고 `AWS:SourceAccount`와 `AWS:SourceArn`(구성 세트 ARN)으로 좁힌다. `<...>`는 placeholder다.

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": { "Service": "ses.amazonaws.com" },
         "Action": "sns:Publish",
         "Resource": "arn:aws:sns:<topic-region>:<account-id>:<topic-name>",
         "Condition": {
           "StringEquals": {
             "AWS:SourceAccount": "<account-id>",
             "AWS:SourceArn": "arn:aws:ses:<ses-region>:<account-id>:configuration-set/dormduri-production"
           }
         }
       }
     ]
   }
   ```

3. 주제를 AWS KMS로 암호화하면 customer managed key를 쓰고, 그 key 정책에 `ses.amazonaws.com`의 `kms:GenerateDataKey*`·`kms:Decrypt`를 허용한다. 이 권한이 없으면 SES가 주제에 publish하지 못한다.
4. 구성 세트에 SNS event destination을 더하고 event 종류로 Bounce, Complaint, Reject, Delivery delay, Rendering failure를 고른다. Delivery는 메일마다 생기므로 고르지 않고 아래 [Delivery 지표](#delivery-지표-cloudwatch-event-destination)로 본다.
5. 주제에 email 구독을 만들면 확인 메일이 온다. 구독을 확인해야 알림이 오므로 SNS console에서 구독 상태가 confirmed인지 본다.
6. 연결은 아래 [Auth mail sandbox smoke](#auth-mail-sandbox-smoke)의 simulator 발송으로 확인한다.

알림 본문(JSON)에는 event 종류와 관계없이 원래 메일의 받는 사람 주소(`mail.destination`)가 담기고, bounce·complaint·delivery delay 알림은 수신자별 주소도 담는다. 구독 주소는 Owner가 고른 운영자 메일함이다. Incident evidence·이슈·PR에는 주소를 옮기지 않고 bounded outcome만 적는다([인증 정책](../../docs/policies/authentication.md#abuseauditsecurity-eventmail-monitoring-baseline)). 이 메일함의 보존 기간은 받은 뒤 30일이고 월 1회 점검에서 지운다([보유기간 정책](../../docs/policies/data-retention.md) `DR-R8`). 처리방침의 위탁·국외 이전 표에는 처리방침 둘째 개정 초안(`apps/api/prisma/seed-data/reference/legal/privacy-policy-second-revision.draft.json`, #289)이 적고, 백오피스 승인으로 시행된다.

근거: [SNS event destination](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-add-event-destination-sns.html), [Configuring SNS notifications](https://docs.aws.amazon.com/ses/latest/dg/configure-sns-notifications.html), [SNS encryption key](https://docs.aws.amazon.com/sns/latest/dg/sns-key-management.html#compatibility-with-aws-services), [SNS event 본문](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html)(2026-10-31 확인).

## Delivery 지표: CloudWatch event destination

Delivery는 메일마다 생기므로 사람 메일함으로 보내지 않고, 같은 구성 세트의 CloudWatch event destination으로 받는 사람 주소가 없는 지표만 남긴다. 지금 구성에는 없다. Owner가 가입·로그인을 열기 전에 더하고(지표 비용은 그때 확인), 같은 때 아래 [Feedback forwarding](#feedback-forwarding과-받는-곳)을 끈다. 지금 상태는 [Production environment](../README.md#production-environment) 메일 행이 소유한다.

1. 구성 세트에 CloudWatch event destination을 더하고 event 종류로 Delivery만 고른다.
2. Dimension은 하나만 둔다. Value source는 Message Tag, dimension 이름은 SES auto-tag `ses:configuration-set`, 기본값은 `dormduri-production`이다. CloudWatch에는 dimension 값과 count만 가고 받는 사람 주소는 가지 않는다.
3. Event 종류·dimension 이름·값의 조합마다 지표가 하나 생기고 지표마다 CloudWatch 요금이 붙는다. 위 구성은 지표 하나다.
4. SES 기본 계정 지표는 구성 세트 event publishing이 아니고, simulator 발송이 거기에 세어지는지는 공식 문서에 없다. 그래서 release 근거로 쓰지 않는다.
5. 더한 뒤 [Auth mail sandbox smoke](#auth-mail-sandbox-smoke)로 simulator `success` 주소에 변경 알림 한 통을 보내고, CloudWatch의 Delivery 지표(위 2번 dimension `ses:configuration-set`=`dormduri-production`)가 1 늘었는지 본다. 가입·로그인을 연 뒤에는 배포 smoke의 변경 알림 발송이 같은 지표에 보인다.

근거: [CloudWatch event destination](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-add-event-destination-cloudwatch.html)(2026-10-31 확인).

## Feedback forwarding과 받는 곳

- SES identity의 email feedback forwarding은 기본으로 켜져 있다. 켜져 있으면 SES가 bounce·complaint 알림 메일을 보낸 쪽 주소로 보낸다. App은 `SendEmail`에 feedback 주소(`FeedbackForwardingEmailAddress`)를 주지 않으므로 그 주소는 From 주소(`SES_FROM_EMAIL`)다.
- From 주소가 받는 메일함이 없는 발신 전용 주소이면 forwarding된 알림은 아무도 읽지 못한다. 그래서 결과 알림의 원본은 위 SNS event destination이다.
- Forwarding을 끄려면 bounce·complaint를 SNS나 event publishing으로 받고 있어야 하고, event publishing이면 모든 발송에 그 구성 세트가 붙어야 한다(위 Required env). 받는 방법이 하나도 없으면 SES는 forwarding을 꺼도 From 쪽 주소로 알림을 보낸다.
- Forwarding은 끈다. 결과 알림의 원본은 SNS event destination이고 모든 발송에 구성 세트가 붙는다(위 Required env). 끄는 때는 [Delivery 지표](#delivery-지표-cloudwatch-event-destination)를 더할 때다.
  1. SES console > Identities > `dormduri.com` > Notifications 탭의 Email feedback forwarding을 Edit에서 끈다.
  2. [Auth mail sandbox smoke](#auth-mail-sandbox-smoke)로 simulator `bounce` 주소에 변경 알림 한 통을 보내고 SNS 구독 메일함에 Bounce 알림이 오는지 본다.
- Custom MAIL FROM은 `bounce.dormduri.com`이다(2026-12-09 적용, 상태 `SUCCESS`). SES 기본 MAIL FROM은 `amazonses.com` 아래 domain이라 SPF가 From domain과 정렬되지 않기 때문이다. MAIL FROM domain은 확인된 identity의 하위 domain이고 메일을 보내거나 받는 데 쓰지 않는다.
  - Hosted zone record: `bounce.dormduri.com` MX `10 feedback-smtp.ap-northeast-2.amazonses.com`(MX는 정확히 하나), TXT `"v=spf1 include:amazonses.com ~all"`.
  - MX 실패 동작은 `USE_DEFAULT_VALUE`다. MX를 찾지 못해도 `amazonses.com` MAIL FROM으로 보내 인증 메일이 막히지 않는다.
- DMARC는 `_dmarc.dormduri.com` TXT `"v=DMARC1; p=quarantine"`이다(2026-12-09 `p=none`으로 시작, 2026-12-19 올림). 정렬되지 않은 메일은 받는 쪽이 스팸으로 다루게 한다. DMARC는 SPF와 DKIM 중 하나만 From domain과 정렬돼도 통과하고, From 주소가 `dormduri.com`이면 Easy DKIM 서명 domain과 정렬된다. 보고 주소(`rua`)는 `dormduri.com`에 받는 메일함이 없어 두지 않고, apex는 envelope로 쓰지 않아 SPF를 두지 않는다. 올리기 전 근거는 받은 메일 한 통의 header(SPF·DKIM·DMARC 모두 pass, DKIM domain이 From과 정렬, 2026-12-15)와 적용 직전 SES의 DKIM·MAIL FROM 상태 `SUCCESS`다. 올린 뒤 받은 메일의 header는 아직 보지 않았다. 베타 뒤에도 `quarantine`을 유지하고, `reject`로 올릴지는 출시 준비 때 Owner가 정한다.
- 바꾸면 이 절과 [Production environment](../README.md#production-environment) 메일 행을 함께 고친다.

근거: [Email feedback forwarding](https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity-using-notifications-email.html), [SendEmail API v2](https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendEmail.html)(2026-10-31 확인), [Custom MAIL FROM](https://docs.aws.amazon.com/ses/latest/dg/mail-from.html), [DMARC](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html)(2026-12-08 확인).

## IAM

User host API container는 SES 발신 전용 role의 임시 credential만 쓴다. Lightsail host에는 EC2 instance profile이 없고 container에는
AWS credential env·장기 key가 없다. SDK 기본 credential chain에 맡기면 container가 host 밖의 credential을 집거나 아무것도 찾지 못해,
발신이 우리 account의 구성 세트·발신 domain과 어긋난 채 실패할 수 있다(`CONFIG_INVALID`·`ACCESS_DENIED`). 그래서 credential
경로를 아래 하나로 고정한다.

- 정책 원본(`<ACCOUNT_ID>`·`<USER_HOST_ROLE_NAME>`은 Owner가 console에서 채운다, `infra/aws/scripts/policy-templates.mjs`가
  계약을 검사한다):
  - [`iam/api-ses-send-role.trust.json`](iam/api-ses-send-role.trust.json): 발신 전용 role `dormduri-api-ses-send`는 user host
    role(SSM hybrid activation에 등록한 role) 하나만 assume한다.
  - [`iam/api-ses-send-role.permissions.json`](iam/api-ses-send-role.permissions.json): `ses:SendEmail`은 From 주소가
    `*@dormduri.com`일 때 구성 세트 `dormduri-production`으로만(sandbox의 받는 쪽 identity 확인 때문에 identity는 `*`이고 From 조건으로
    좁힌다), 읽기는 배포 전 메일 설정 확인이 부르는 `ses:GetAccount`·`ses:GetConfigurationSet`·`ses:GetEmailIdentity`(발신 domain)만.
  - [`iam/host-role.ses-assume.json`](iam/host-role.ses-assume.json): user host role에 더하는 inline 정책. 발신 전용 role assume 하나다.
- 갱신: SSM document `dormduri-api-ses-credentials`(원본 `infra/user-host/api/ses-credentials/`)가 갱신 script와 systemd timer(15분마다)·부팅
  unit(Docker보다 먼저 갱신)을 설치하고 한 번 갱신한다. 갱신은 1시간짜리 credential을 credential_process JSON으로
  `/opt/dormduri/secrets/api/ses-credentials/credentials.json`에 원자적으로 바꿔 쓰고, API는 `SES_CREDENTIALS_FILE`로 SDK 호출마다
  다시 읽는다([User host](../user-host/README.md)).
- 배포 전 확인: API 배포 document는 rollout 전에 새 API image로 `ses-preflight-cli`를 compose의 `api` service 그대로 실행한다.
  `MAIL_CONFIG check=credentials`(운영에서 credential 파일이 없으면 실패), `check=account`(발송 정지면 실패,
  `productionAccess`는 sandbox 여부), `check=configuration-set`(없거나 발송을 끈 구성 세트면 실패), `check=sender-domain`(발신
  domain identity가 발송 확인 전이면 실패) 가운데 하나라도 실패하면 `RESULT=failed reason=mail-config`로 migrate 전에 멈춘다. 실패
  줄은 `category`·`providerError`·`httpStatus`·`hint`만 담고 provider 원문은 담지 않는다.

Owner 절차(처음 한 번, 그리고 위 정책 원본이나 갱신 document를 바꾼 판이 merge된 뒤):

1. IAM에서 role `dormduri-api-ses-send`를 만들고 trust 정책과 permissions 정책을 원본대로 붙인다.
2. User host role에 `host-role.ses-assume.json`을 inline 정책으로 더한다.
3. Systems Manager > Documents에서 `main`의 `infra/user-host/api/ses-credentials/dormduri-api-ses-credentials.json`으로 document
   `dormduri-api-ses-credentials`(형식 JSON)를 만들거나 새 버전을 기본으로 둔다. 파일 sha256과 AWS document Hash가 같은지 본다.
4. Run Command로 그 document를 user host(tag `dormduri-deploy-target=user-app`)에 보낸다. 출력의 `RESULT=succeeded action=install`을
   본다. `reason=refresh`면 1·2를 다시 본다(오류 이름과 작업 이름은 host의 root 전용 `/opt/dormduri/state/ses-credentials.log`에 `aws-error` 줄로 남는다).
5. 그 뒤 API 배포(`api-cd`)의 `MAIL_CONFIG` 줄이 모두 `result=ok`인지 본다.

IAM deny·잘못된 credential·credential 파일 문제는 app security event와 outbox에 `ACCESS_DENIED` category로만 남는다. Dispatcher의
provider 실패 log에는 SES 오류 이름(영숫자 code 모양만, 아니면 `Other`)·HTTP status·정해진 목록의 `hint`만 더해지고 provider 원문·주소·
식별자는 남지 않는다(AU-R38, [Auth mail delivery](../../docs/runbooks/auth-session.md#auth-mail-delivery)).

## Local/unit smoke

실제 AWS network 없이 메일 본문(HTML·글자), payload mapping과 provider selection을 검증한다.

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts \
  src/user/auth/mail/auth-mail-render.spec.ts \
  src/user/auth/mail/auth-mail-legal-notice.spec.ts \
  test/architecture/domains/user/auth-mail-theme-tokens.spec.ts \
  src/user/auth/adapters/email/ses-email-sender.service.spec.ts \
  src/platform/mail/ses-email-error.spec.ts \
  src/user/auth/adapters/email/email-sender.provider.spec.ts \
  src/user/auth/adapters/email/monitored-email-sender.service.spec.ts \
  --maxWorkers=50%
```

## Auth mail sandbox smoke

운영 credential과 verified sender가 준비된 뒤에만 수행한다.

1. Private `.env.api` 또는 shell에 `EMAIL_PROVIDER=ses`, `SES_REGION`, `SES_FROM_EMAIL`, `SES_CONFIGURATION_SET`, `AUTH_SES_SMOKE_RECIPIENT`를 설정한다.
2. `pnpm --dir apps/api auth:ses:smoke -- --dry-run`으로 설정 경계를 먼저 확인한다.
3. Sandbox 계정이면 수신자로 SES mailbox simulator 주소(`success`·`bounce`·`complaint` 뒤에 `@simulator.amazonses.com`)를 쓰고, `--dry-run` 없이 실행한다. 기본은 비밀번호 변경 알림 한 통이다.
4. 출력에는 recipient, 보낸 code나 raw provider error를 남기지 않고 메일 종류별 접수 여부와 bounded category만 기록한다.

`--kind`는 보낼 메일을 고른다: `changed`(기본, 비밀번호 변경 알림), `signup`(가입 인증 코드), `reset`(비밀번호 재설정 인증 코드), 쉼표로 여럿, 또는 `all`(셋). 가입·재설정 메일의 코드는 화면 확인용 임의 6자리이고 어떤 인증 기록에도 없다. `--recipient <주소>`는 `AUTH_SES_SMOKE_RECIPIENT` 대신 그 주소로 보낸다. 5. SES API 접수 뒤 결과 event를 확인한다. Simulator 주소마다 생기는 event와 release 구성(SNS event destination 5종, Delivery CloudWatch event destination)에서 보이는 곳은 아래와 같다. Delivery CloudWatch event destination을 더하기 전에는 Delivery를 확인할 곳이 없다.

| Simulator 수신자 | 생기는 event             | 확인하는 곳                                                               |
| ---------------- | ------------------------ | ------------------------------------------------------------------------- |
| success          | Delivery 1               | 구성 세트 CloudWatch Delivery 지표                                        |
| bounce           | Bounce 1                 | SNS 구독 email                                                            |
| complaint        | Delivery 1 + Complaint 1 | Complaint는 SNS 구독 email, Delivery는 구성 세트 CloudWatch Delivery 지표 |

합성 계정(배포 smoke·cron 점검·Owner 점검)의 메일 주소도 simulator `success` 주소(`success+<label>@simulator.amazonses.com`)라 배포 smoke의 비밀번호 변경 알림은 배포마다 위 success 행처럼 Delivery 1로 보인다([합성 계정 runbook](../release/runbooks/components/auth/synthetic-accounts.md)).

Simulator 발송도 일반 발송과 같은 단가로 청구되고, 일일 발송 한도(sending quota)에는 세지 않는다. 초당 최대 발송률에는 묶인다. Simulator는 bounce 주소를 suppression list에 넣지 않고, bounce·complaint 비율과 reputation 지표에도 반영하지 않는다. Reject는 simulator 주소가 없다.

6. 실제 받는 메일함 시험은 simulator로 확인한 뒤 한다. 가입·로그인을 열기 전 Owner 확인은 Owner 학교 메일로 세 종류를 보낸다: `pnpm --dir apps/api auth:ses:smoke -- --kind all --recipient <Owner 주소>`. 받은편지함 도착, 스팸함 여부, 표시(코드 카드, 누르는 link 없음, 미리보기 줄에 코드 없음)를 보고, 받은 메일 header의 SPF·DKIM·DMARC 결과를 본다. 주소는 기록하지 않는다. Sandbox에서는 그 받는 주소를 SES email identity로 만들고 확인 메일의 link로 확인한 뒤 보낸다. 시험이 끝나면 그 email identity를 지운다. 남겨 두면 그 주소를 From으로 쓸 수 있다.
7. 실패 시 category 기준으로 대응한다.
   - `CONFIG_INVALID`: env/identity/config set 이름 확인.
   - `ACCESS_DENIED`: IAM/credential/role 확인.
   - `MESSAGE_REJECTED`: sender identity, sandbox 수신자, account paused/suspended 상태 확인.
   - `THROTTLED`: send quota/rate 확인.
   - `TRANSIENT`: AWS/network 일시 장애로 재시도/관측.

근거: [Mailbox simulator](https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html#send-email-simulator), [Sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html), [Email address identity](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html), [Monitoring sending activity](https://docs.aws.amazon.com/ses/latest/dg/monitor-sending-activity.html)(2026-10-31 확인).

## Release gate

- `EMAIL_PROVIDER=stub`은 production에서 허용하지 않는다.
- `SES_FROM_EMAIL`은 verified identity여야 한다.
- Production access 해제 전에는 실제 사용자 발송을 release complete로 보지 않는다.
- Production access 뒤 SES console 계정 dashboard의 초당 최대 발송률(maximum send rate)이 두 dispatcher가 1초에 보낼 수 있는 최대 수를 더한 값보다 큰지 본다. 인증 메일 dispatcher의 수는 tick마다 집는 수(`AUTH_MAIL_DISPATCHER_BATCH_SIZE`)를 tick 간격(`AUTH_MAIL_DISPATCHER_INTERVAL_MS`)으로 나눈 값이고 production compose(`infra/user-host/api/compose.yml`)에서 초당 10통이다. 문의 메일 dispatcher는 주기(20초)마다 5통까지만 보내므로 1초에 많아야 5통이다. 둘을 더하면 초당 15통이다. 개정 안내 메일은 초당 5통씩 처리 가능해지지만, 배포나 장애로 API가 멈춘 사이 처리 가능 시각이 지난 메일은 다시 뜬 dispatcher가 자기 최대 수로 보낸다. 발송률이 더한 값보다 낮으면 release 전에 인증 메일이 tick마다 집는 수를 낮춰 더한 값을 발송률 아래로 맞춘다. 낮추지 않으면 SES가 넘친 발송을 throttle하고, 넘친 인증 메일은 `THROTTLED`로 `FAILED`가 되어 다시 보내지 않는다(문의 메일은 간격을 늘려 다시 보낸다).
- Production release에는 bounce·complaint·reject·delivery delay·rendering failure event destination과 Delivery CloudWatch event destination이 연결된 구성 세트를 둔다. 이 구성 세트가 없으면 release complete로 보지 않는다. delivery는 메일마다 생기므로 사람 메일함으로 보내지 않고 받는 사람 주소가 없는 CloudWatch 지표로 본다.
- 구성 세트에 열기·클릭 추적(open·click tracking)을 켜지 않는다. 인증 메일에는 누르는 link가 없고, 개정 안내 메일의 link 하나는 공개 문서 판 주소, 문의 메일의 link 하나는 로그인해야 열리는 문의 상세 주소 그대로다. App은 발송 입력에 추적 설정을 두지 않는다(`ses-email-sender.service.spec.ts`).
- 상세 command와 secret-free evidence 형식은 `infra/release/runbooks/components/auth/password-reset-evidence.md`를 따른다.
