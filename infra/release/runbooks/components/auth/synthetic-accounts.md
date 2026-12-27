# Auth 합성 계정, 배포 smoke와 cron 점검

운영 Auth 흐름을 사람 대신 확인하는 합성 계정 넷의 만들기·회전·점검 절차다. 계정 종류 '합성'은 회원 목록·매칭 후보·지표·보존
처리에서 빠지고 보안 사건 감시에는 남는다. 이 문서는 메일 주소·비밀번호·hash·계정 id·AWS 식별자를 담지 않으며, 절차를 따른 기록에도
그 값을 쓰지 않는다.

## 계정과 비밀이 있는 곳

| slot          | 쓰는 곳                                                             | 계정 종류        | 메일 주소와 비밀번호 원문                                                                                                  |
| ------------- | ------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `web-smoke`   | Web CD 외부 smoke의 Auth 단계(`.github/actions/cd-external-smoke`)  | 합성(무인)       | environment `production`의 secret `DORMDURI_AUTH_SMOKE_WEB_EMAIL`·`DORMDURI_AUTH_SMOKE_WEB_PASSWORD`                       |
| `api-smoke`   | API CD 외부 smoke의 Auth 단계                                       | 합성(무인)       | environment `production-api`의 secret `DORMDURI_AUTH_SMOKE_API_EMAIL`·`DORMDURI_AUTH_SMOKE_API_PASSWORD`                   |
| `cron`        | 매시 합성 로그인 점검(`.github/workflows/auth-synthetic-check.yml`) | 합성(무인)       | environment `auth-synthetic-check`의 secret `DORMDURI_AUTH_SYNTHETIC_CHECK_EMAIL`·`DORMDURI_AUTH_SYNTHETIC_CHECK_PASSWORD` |
| `owner-check` | Owner의 운영 화면 점검(다른 회원 data가 없는 화면만)                | 합성(Owner 점검) | Owner 비밀번호 관리자                                                                                                      |

- 무인 셋은 재동의 gate에서 빠지고 Owner 점검 계정은 gate에 남는다(재동의 화면을 Owner가 보고 동의한다).
- Owner 점검 계정은 사용자 Web의 로그인 화면에서 그 메일 주소와 비밀번호로 로그인한다. 로그인 화면은 메일 형식만 보고, 학교 메일 제한은
  가입과 비밀번호 찾기의 인증 코드 요청에 있다. 그래서 이 계정으로 비밀번호 찾기는 할 수 없다. 이메일 인증으로 하는 비밀번호 변경은
  합성 계정에 허용한 route가 아니라서 할 수 없다([account.md](../../../../../docs/policies/account.md) AC-R19).
- 메일 주소는 SES mailbox simulator success 주소에 계정마다 다른 무작위 label을 붙인 것이다: `success+<label>@simulator.amazonses.com`,
  label은 소문자·숫자·`-` 20~32자. 주소 형식이 공개돼도 label을 짐작할 수 없어야 하므로(공개된 주소로 누가 로그인 잠금을 일으키면 배포
  smoke가 실패한다) 비밀번호 관리자의 무작위 생성으로 만든다. Simulator로 가는 메일은 받는 사람이 없고 SES 일일 한도·평판·suppression
  밖이다.
- 비밀번호 원문은 위 표의 자리에만 둔다. AWS·host·SSM 기록·evidence·이슈에는 원문이 없고, SSM 명령에는 hash만 간다.

## 계정 만들기

Auth 열기 승격 전, 합성 계정 one-off가 든 API 묶음이 배포된 뒤 한다. 그 묶음을 싣는 승격의 API CD 전에 AWS document
`dormduri-api-deploy`를 `main`의 생성본으로 갱신한다(이 변경이 그 생성본에 one-off service를 더한다. 갱신하지 않으면 API CD가
document 해시 대조에서 멈춘다. [API 단계 배포](../../api-stage-deploy.md)의 확인 4).
합성 계정은 춘천캠퍼스 단과대 학적으로 만들므로 단과대 reference data가 있어야 한다. 빈 DB에서는 `reference` 단계를 지난 API
`deploy`가 성공하고 [Reference data 확인](../../api-stage-deploy.md#reference-data-확인)의 읽기를 마친 뒤 만든다(없으면 `create`가
단과대 FK에서 `reason=one-off`로 실패한다).

1. **합성 계정이 아직 없는지 본다.** 자기 사람 조회 user(`dormduri_ro_<별칭>`)로 SSM 포트 포워딩해 읽기 전용 transaction에서
   본다([사람 조회 경로](../../../../database/runbooks/backup-restore.md)의 3과 같은 접속).

   ```sql
   BEGIN READ ONLY;
   SELECT kind, count(*) FROM "UserAccount" WHERE kind <> 'MEMBER' GROUP BY kind;
   ROLLBACK;
   ```

   행이 하나라도 나오면 만들지 않고 멈춘다(회원 계정을 합성 종류로 바꾸는 경로는 없다). 같은 메일 계정이 있으면 one-off가
   `EMAIL_TAKEN`으로 거부한다.

2. **AWS document를 만든다.** Owner가 자기 관리 권한으로 `main`의 `infra/user-host/api/ssm/dormduri-api-synthetic-account.json`을
   Systems Manager > 문서(Documents) > 문서 생성(Create document) > 명령 또는 세션(Command or Session), 이름
   `dormduri-api-synthetic-account`, 형식 JSON으로 만든다. 이미 있으면 새 버전으로 갱신하고 그 버전을 기본으로 둔다. 문서 세부의
   해시(Hash)가 그 파일의 `shasum -a 256`과 같아야 한다. CD role은 이 document를 보낼 수 없다(정책 template이 deploy role의
   SendCommand를 자기 배포 document 하나로 묶는다).
3. **계정마다(slot 넷) 반복한다.**
   1. 비밀번호 관리자에서 새 항목을 만들고 무작위 label(20~32자)과 무작위 비밀번호(32자 이상)를 만든다.
   2. Owner PC의 저장소 `apps/api`에서 `pnpm build` 뒤 `node dist/synthetic-account-cli.js hash`를 실행해 비밀번호를 두 번
      붙여 넣는다(화면에 보이지 않음). 두 입력이 같고 20자 이상이며 Auth 새 비밀번호 규칙(영문·숫자·기호, 공백 없음)을 지키면
      Auth 인자의 argon2id hash 한 줄이 나온다. 규칙 밖이면 `PASSWORD_POLICY`로 거부한다(배포 smoke가 이 비밀번호를
      change-password로 되돌려 보내기 때문). 이 명령은 DB나 환경 변수를 쓰지 않는다.
   3. Systems Manager > 명령 실행(Run Command) > 명령 실행(Run command)에서 `dormduri-api-synthetic-account`를 고르고 parameter를
      채운다: `action` `create`, `slot` 그 계정의 slot, `email` 주소, `passwordHash` hash 한 줄. 대상은 user host tag
      (`dormduri-deploy-target` = `user-app`) 하나, 출력 S3 저장은 끈다.
   4. 결과 출력에 `RESULT=succeeded action=create slot=<slot>`과 `{"event":"synthetic_account_created","slot":"<slot>"}`이
      있어야 한다. `RESULT=failed … reason=refused-<이유>`(exit 2)는 command 거부(`EMAIL_TAKEN`·`NICKNAME_TAKEN` 등),
      `app-input-PASSWORD_HASH_PARAMETERS`(exit 64)는 hash가 지금 Auth 인자와 다름, `RESULT=locked`(exit 75)은 배포가 host lock을
      잡고 있음이다. `reason=one-off`(exit 1)는 one-off가 runtime 환경(비밀 묶음)·설정·DB를 열지 못했거나 command 중 예상하지
      못한 오류가 난 것이고, host log에 `synthetic_account_failed`(열기 실패면 `stage` `open`)와 오류 이름만 남는다. 거부면 이유를
      고쳐 다시 보내고, `one-off`면 API 묶음이 `serving`인지와 runtime secret 묶음을 확인한 뒤 다시 보낸다.
   5. 무인 계정이면 GitHub > Settings > Environments > 그 environment > Environment secrets에 메일 주소와 비밀번호를 넣는다(표의
      이름). `auth-synthetic-check` environment는 아래 [cron 점검 켜기](#cron-점검-켜기)의 1이 먼저다. Owner 점검 계정은 비밀번호
      관리자에만 둔다.
4. 1의 query를 다시 실행해 `SYNTHETIC_UNATTENDED` 3, `SYNTHETIC_OWNER_CHECK` 1인지 본다.

## Auth 열기 gate 확인

Auth 열기 승격(ingress가 Auth 경로를 Web으로 넘기는 `main` 승격)은 이 확인을 gate로 쓴다.

1. 승격 run의 Web CD(ingress를 배포함) run 요약에 `Web CD Auth 단계: 통과`가 있어야 열린 것이다. `건너뜀(Auth 닫힘)`은 통과가 아니다:
   ingress가 Auth 경로를 열지 않았으니 승격 PR을 확인한다. `실패(…)`면 Web CD가 직전 쌍으로 되돌렸으므로 Auth는 열리지 않은
   상태다. 분류(인증 실패·서버 오류·시간 초과·cookie 속성·계정 secret 없음)를 보고 원인을 고친 뒤 다시 승격한다.
   그 아래 `Web CD Auth 단계 운영 화면` 줄도 함께 본다. Auth 줄이 `통과`여도 이 줄이 `실패`면 Web CD가 직전 쌍으로
   되돌렸으므로 [운영 화면 점검 실패](#운영-화면-점검-실패)를 따른다.
2. 같은 승격 run의 API CD 요약은 `API CD Auth 단계: 건너뜀(Auth 닫힘)`이 정상이다(상위 배포가 API → 백오피스 → Web 순이라 API
   CD는 아직 닫힌 ingress를 본다).
3. 열린 뒤 Owner가 Actions > API CD > Run workflow를 `action` `deploy`와 API serving 기록의 digest 셋으로 돌려(기록된 묶음
   재배포, [API 단계 배포](../../api-stage-deploy.md)) `API CD Auth 단계: 통과`를 본다(API smoke 계정의 첫 실행).
4. 첫 smoke 뒤 SES 구성 세트의 Delivery 지표가 올랐는지 본다(배포 smoke의 비밀번호 변경 알림 메일이 simulator로 나간다).

Smoke는 serving mode에서만 돈다. Web CD의 점검(`maintenance`) 요청과 API CD의 `maintenance` 요청에서는 Auth 단계를 돌리지 않는다.

## 운영 화면 점검

배포 smoke와 cron 점검은 마지막 로그아웃 앞에서 같은 module(`infra/user-host/scripts/ops-smoke.mjs`)로 아래를 본다. 회원 자료를 만들거나
바꾸지 않는다.

- 로그인한 채: 알림함 목록, 안 읽은 수, 내 문의 목록, 제재 내역
- 로그인 없이: 공지 목록과 첫 공지의 상세, FAQ 목록. 목록은 비어 있어도 통과다
- 실시간: 연결 표를 받아 알림 연결을 맺었다 끊음, 허용 밖 Origin의 거부

항목마다 실패하면 3초 뒤 한 번 더 해 보고, 한 항목이 실패해도 나머지를 모두 본다. 결과는 run 요약의 `… 운영 화면` 줄에 있다.
`다시 해 보고 통과`는 통과다. 같은 항목이 배포마다 되풀이되면 그 화면의 API 응답 시간과 오류를 본다.

경로 표(`infra/user-host/scripts/ingress-smoke.mjs`)가 연 화면이 '준비 중'을 내면, 새로 만든 Web의 배포와 cron은 실패로 본다. API 배포와
기록된 묶음을 다시 올리는 배포는 옛 ingress를 만날 수 있어 `닫혀 있어 건너뜀`으로 남기고 통과한다. 건너뛴 항목은 확인한 것이 아니다.

## 비밀번호 회전 복구

배포 smoke는 비밀번호를 무작위 값으로 바꾼 뒤 원래 값으로 되돌린다. 중간에 실패하면 그 자리에서 한 번 되돌리고, 되돌리지 못하면
run 요약에 `저장된 비밀번호와 다를 수 있음(VP-28 회전 복구)`을 남긴다. GitHub secret은 다시 읽을 수 없으므로 복구는 회전이다.

1. 비밀번호 관리자에서 그 계정의 새 무작위 비밀번호를 만든다(메일 주소는 그대로).
2. [계정 만들기](#계정-만들기) 3.2처럼 hash를 만든다.
3. Run Command로 `action` `reset-password`, `slot` `none`, 그 메일 주소, 새 hash를 보낸다. 결과에
   `RESULT=succeeded action=reset-password slot=none`이 있어야 한다. 합성이 아닌 계정은 `refused-NOT_SYNTHETIC_ACCOUNT`로
   거부된다(사람 계정의 비밀번호를 운영자가 정하는 경로는 없다).
4. 그 environment secret의 비밀번호를 새 값으로 바꾸고 다음 CD 실행(또는 dispatch)의 Auth 단계가 통과하는지 본다.

같은 절차로 Owner 점검 계정과 cron 계정의 비밀번호도 바꾼다.

## cron 점검 켜기

`auth-synthetic-check.yml`은 매시 23분에 cron 계정으로 로그인 → session 읽기 → [운영 화면](#운영-화면-점검) → 로그아웃을 본다.
한 번 실패는 GitHub 실패 알림, 바로 앞 완료 run의 점검도 실패였으면 Slack에 실패 분류 한 줄을 보낸다. 저장소 변수가 켜졌을 때만 점검하고, 꺼져 있으면 run 요약에
`스위치 꺼짐`을 적고 성공으로 끝난다. Auth 열기 gate가 통과한 뒤 켠다.

1. GitHub > Settings > Environments > New environment로 `auth-synthetic-check`를 만든다. 이미 있으면(누가 workflow를 먼저 돌려
   보호 없이 생겼을 수 있다) 아래 설정과 secret 목록이 맞는지 확인하고 고친다.
   - Required reviewers 없음(매시 run이 승인을 기다리지 않게), Deployment branches and tags: Selected branches, `main`만.
   - Admin bypass 끔.
2. 그 environment secret 셋: `DORMDURI_AUTH_SYNTHETIC_CHECK_EMAIL`, `DORMDURI_AUTH_SYNTHETIC_CHECK_PASSWORD`(cron 계정),
   `DORMDURI_AUTH_SYNTHETIC_CHECK_SLACK_WEBHOOK_URL`(운영 경보 Slack channel의 incoming webhook).
3. GitHub > Settings > Secrets and variables > Actions > Variables에 저장소 변수 `DORMDURI_AUTH_SYNTHETIC_CHECK_ENABLED` =
   `true`를 만든다. 정확히 `true`일 때만 켜진다.
4. 확인: Actions > Auth synthetic check > Run workflow를 한 번(성공), `force-failure`를 켜고 두 번 돌린다. 둘째 강제 실패 run에서만
   Slack 한 줄이 와야 한다. 강제 실패 경로는 ingress가 닫힘 응답을 내므로 그 run의 분류는 'Auth 닫힘'이다. 결과(성공 1회, 강제 실패
   2회, Slack 1회)를 날짜와 함께 기록한다(식별자 없이).

끄기는 변수를 `false`로 바꾸거나 지운다. 공개 저장소의 예약 workflow는 60일 동안 저장소 활동이 없으면 GitHub가 끈다. 늦어지거나
빠진 run과 꺼짐은 연속 실패로 세지 않는다.

## 경보 대응

- cron 실패: run 요약의 분류를 본다. `인증 실패`면 cron 계정 비밀번호를 [회전](#비밀번호-회전-복구)하고, `서버 오류`·`시간 초과`면
  공개 주소와 Web·API 상태([Login/session incident runbook](../../../../../docs/runbooks/auth-session.md))를 본다. `Auth 닫힘`은
  ingress가 Auth 경로를 닫은 것이다(되돌린 승격 확인).
- 배포 smoke 실패는 CD가 직전 묶음으로 되돌린다(다른 외부 smoke 실패와 같음). 같은 분류로 원인을 본다. 운영 화면 줄의 실패는
  [운영 화면 점검 실패](#운영-화면-점검-실패)를 따른다.
- 인증 메일 실패 1건 경보(`AuthMailFailureObserved`)는 [Auth mail delivery](../../../../../docs/runbooks/auth-session.md#auth-mail-delivery)를
  따른다. 배포 smoke의 변경 알림 메일이 발송 정지로 실패하면 배포 직후 이 경보가 운다.

### 운영 화면 점검 실패

run 요약의 운영 화면 줄에서 실패한 항목과 분류를 본다. Slack 문장에는 첫 실패의 분류 하나만 온다.

| 분류               | 뜻                                                     | 할 일                                                                                                                                                            |
| ------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `화면 닫힘`        | 경로 표가 연 화면을 ingress가 '준비 중'으로 닫음       | 배포에서는 새 Web 쌍의 ingress 설정과 경로 표가 어긋난 것이다. 설정을 고쳐 다시 승격한다. cron에서는 아래 세 경우인지 먼저 본다                                  |
| `화면 읽기 실패`   | 응답이 200이 아니거나 목록 모양이 다름                 | 그 화면을 브라우저로 열어 보고, 같은 시각 API의 오류와 Web·API 판이 서로 맞는지 본다                                                                             |
| `실시간 연결 실패` | 연결 표 발급·연결·허용 밖 Origin 거부 중 하나가 어긋남 | [실시간 socket 경로](../../api-stage-deploy.md#실시간-socket-경로)의 연결 확인으로 다시 잰다. `허용 밖 Origin 거부`가 실패했으면 API의 허용 Origin 설정부터 본다 |
| `시간 초과`        | 10초 안에 답이 없거나 점검 전체가 상한을 넘음          | 공개 주소와 Web·API 상태를 본다                                                                                                                                  |

cron은 `main`의 경로 표를 읽으므로 아래 세 경우에는 고장이 아니어도 `화면 닫힘`으로 실패하고, 두 시각 이어지면 Slack 한 줄이 온다. cron은 배포를
되돌리지 않는다.

- 새 화면을 여는 승격이 `main`에 들어간 뒤 Web 배포가 끝나기 전(승인을 기다리는 동안 포함): 배포가 끝난 뒤 다음 run이 통과하는지 본다.
- 새 화면을 여는 승격이 되돌아가 옛 ingress가 있는 동안: 승격이 되돌아간 원인을 고쳐 다시 배포할 때까지 이어진다.
- 화면을 닫으려고 옛 쌍을 올려 둔 동안: 경로 표에서도 그 화면을 닫는 변경을 승격할 때까지 이어진다.

점검이 틀렸다고 판단하면(회원 화면은 정상인데 배포가 되돌아감) 그 점검을 넣은 변경을 되돌리는 PR을 승격한다. 실패를 건너뛰려고 secret을 비우거나
workflow를 손으로 고치지 않는다.
