# 법적 문서 게시 Runbook

공개 법적 문서(이용약관·개인정보 처리방침·개인정보 수집·이용 동의·만 14세 이상 확인)의 판을 백오피스에서 만들고, 승인하고,
철회하는 절차다. 규칙은 [legal basis](../policies/legal-basis.md)(`LB-R6` 판·`LB-R10` 고지·`LB-R11` 재동의)가 소유하고, 검사와
기록은 [백오피스 API](../../apps/backoffice-api/README.md) §8, 화면은 [백오피스 Web](../../apps/backoffice-web/README.md) §8,
공개 열람은 [사용자 API legal README](../../apps/api/src/legal/README.md)가 소유한다. 이 문서는 그 규칙을 운영자가 적용하는
순서만 적는다.

## 역할과 승인

- 백오피스는 운영자 컴퓨터의 `http://localhost:4300`으로 연다(접속은
  [백오피스 배포 runbook](../../infra/release/runbooks/backoffice-stage-deploy.md#운영자-접속)).
- 초안 편집·가져오기·게시 요청·철회 요청은 `LEGAL_EDITOR`, 승인·거절은 `LEGAL_APPROVER`가 한다. `OWNER`는 둘 다 한다.
- 승인자는 요청자와 다른 사람이다. 승인 권한 계정(`LEGAL_APPROVER`·`OWNER`인 활성 계정)이 요청자 하나뿐일 때만 요청자가 사유를
  적고 자기 승인한다. 자기 승인은 감사 행에 표시되고 `BackofficeSelfApproval` 경보가 울린다(`OA-R9`). 경보는 최근 10분 안에
  자기 승인이 있었는지를 보므로, 이어서 한 여러 승인은 울림·해제 한 쌍으로 온다. 승인 수는 감사 행으로 센다.
- 요청·결정은 passkey 재인증을 요구한다. 요청은 7일 뒤 만료되고, 거절·취소·만료된 게시 요청의 초안은 다시 편집 중이 된다.
- 문서 본문, 요청 사유, 결정 사유에 사용자 개인정보를 쓰지 않는다.

## 판을 고르는 법

| 하려는 일                                                                      | 고지 등급                | 시행일                                                                  |
| ------------------------------------------------------------------------------ | ------------------------ | ----------------------------------------------------------------------- |
| 운영 전 이미 공개한 옛 본문을 남김                                             | 이전 판 기록(HISTORICAL) | 그 본문의 적용 시작, 적용 끝은 승인일(KST) 전. 다른 기록과 겹치지 않음  |
| 그 문서의 첫 운영 판                                                           | 첫 게시(INITIAL)         | 승인일(KST)과 같거나 앞. 이전 판 기록이 있으면 마지막 적용 끝의 다음 날 |
| 그 밖의 변경                                                                   | 일반(GENERAL)            | 승인 다음 날(KST)부터, 가입을 연 뒤에는 승인일 + 7일부터                |
| 약관의 불리한 변경, 처리방침의 수집 항목·목적 추가나 제3자 제공·국외 이전 추가 | 중대(SIGNIFICANT)        | 승인 다음 날(KST)부터, 가입을 연 뒤에는 승인일 + 30일부터               |

- 일반·중대 판의 공지 기간은 공유 상수 `LEGAL_NOTICE_DAYS`(`packages/shared/src/backoffice/legal/notice-period.ts`)가 정하고,
  가입을 열기 전이라 지금은 둘 다 1일이다. 가입을 여는 변경이 7일·30일로 되돌린다(`LB-R10`).
- 이전 판 기록은 첫 게시 전에만 받는다. 첫 게시 뒤에는 일반·중대 판만 게시한다.
- 한 문서에 시행 예정 판은 하나다. 다른 날로 바꾸려면 그 판을 철회한 뒤 새로 요청한다. 철회하지 않은 판과 같은 시행일은 쓸 수 없다.
- 재동의 필요는 이용약관·개인정보 수집·이용 동의·만 14세 이상 확인에만 켜고, 이용약관의 중대 변경은 늘 켠다(`LB-R11`).
- 중대 판은 회원이 있어도 승인된다. 승인 뒤 사용자 API가 그 판의 개정 안내 메일을 탈퇴하지 않은 회원 모두에게 보낸다(`LB-R10`,
  [개정 안내 메일](#개정-안내-메일)).
- 재동의 필요 판은 회원이 있어도 승인된다. 시행 뒤 동의하지 않은 회원은 다시 동의하기 전까지 재동의·로그아웃·탈퇴 말고는 서비스를
  쓸 수 없다(사용자 API 재동의 gate, [authentication.md AU-R156](../policies/authentication.md), `LB-R11`). 사용자 Web에
  재동의 화면이 없는 동안에는 회원이 있으면 재동의 필요 판을 승인하지 않는다. 시행 뒤 동의하지 않은 회원이 Web에서 동의할 곳이 없다.
- 처리방침에서 권리 침해 가능성이 낮은 사항(수탁자 목록 갱신 같은 것)은 일정 기간 모아 한 판으로 공지할 수 있다(`LB-R10`).

## 첫 게시

1. 저장소의 seed 판 목록을 가져오기 파일로 쓴다.

   ```sh
   node apps/api/prisma/seed-data/reference/export-legal-import-files.js --out <비어 있는 디렉터리>
   ```

   파일 이름은 seed 판 id(`<판 id>.import.json`, 이전 판 기록은 id에 `historical`)이다. 이미 있는 파일은 덮지 않는다.
   한 번에 보내는 초안 본문은 64 KiB까지다(지금 seed 문서는 가장 큰 것이 약 17 KB). 넘으면 화면이 보내지 않고 그 이유를
   보인다.

2. `법적 문서 > 초안`에서 `JSON 파일로 초안 만들기`로 파일 하나를 가져온다. 형식이 맞지 않으면 어느 칸인지 보이고 초안을 만들지
   않는다. 문서마다 이전 판 기록 파일을 첫 게시 파일보다 먼저 가져와 승인한다.
3. 초안 편집 화면에서 미리보기를 읽고 바꾸지 않은 채 `게시 승인 요청`을 누른다. 가져온 초안의 digest는 seed 판의 digest와 같다
   (승인 뒤 `문서 판`에서 그 판을 열면 `내용 digest` 줄에 앞 8자리가 보인다).
4. `법적 문서 > 게시 요청`에서 요청을 고른다. 앞 판(시행일이 앞선 살아 있는 판, 이전 판 기록 포함)이 없으면 본문 전체가
   보인다. 이전 판 기록을 먼저 승인한 문서의 첫 게시는 그 기록을 바로 앞 판으로 보아 조항 대조표가 보인다. 본문 전체(또는
   대조표)와 고지 등급·시행일을 읽고 확인 표시를 한 뒤 승인한다. 검사가 지금 거절하면 승인이 닫히고 그 이유가 보인다.
5. `법적 문서 > 문서 판`에서 그 문서의 판이 `시행 중`(이전 판 기록은 `이전 판`)인지 본다.

## 개정

1. `문서 판`에서 시행 중 판을 열고 `이 판으로 새 초안 만들기`를 누른다. 고지 등급(일반·중대), 제안 시행일(기본값은 그 등급의 가장 이른 시행일),
   변경 요약을 정한다. 저장소에 개정 초안 JSON이 있으면 `초안`에서 가져와도 된다. 변경 요약은 사용자 문서 화면에 그대로 보인다.
   주요 변경은 `주요 변경:` 뒤에 `…다.`로 끝나는 짧은 문장을 하나씩 쓴다. 화면은 그 문장마다 한 줄 목록으로 보인다.
2. 초안 편집 화면에서 제목·요약 항목·본문 section을 고친다. 표는 열·행을 더하고 지울 때 머리와 모든 행의 칸 수가 함께 맞춰진다.
   중대 변경 확인 줄에 해당하면 고지 등급을 중대로 바꾼다. `저장` 뒤 화면 아래의 조항 대조표에서 바뀐 조항만 바뀜·더함·지움으로
   보이는지 본다. 다른 운영자가 먼저 저장했으면 충돌 결과가 나오므로 새로 고친 뒤 다시 고친다.
3. 저장하지 않은 변경이 없을 때 `게시 승인 요청`을 누른다. 요청이 대기하는 동안 초안은 고칠 수 없다.
4. 승인자는 `게시 요청`에서 대조표, 변경 요약, 고지 등급, 시행일, 지금 검사 결과를 읽고 확인 표시 뒤 승인하거나 사유를 적어
   거절한다. 요청 뒤 초안이나 판이 바뀌었으면 결정이 충돌로 거절된다.
5. 승인하면 공지가 시작되고(DB 시각) 그 판은 `시행 예정`이다. 시행일 00:00 KST에 `시행 중`이 된다.

## 개정 안내 메일

- 사용자 API의 lifecycle sweep(production 5분 주기, task `legalRevisionNoticeSweep`)이 공지가 시작됐고 시행 전이며 철회하지
  않았고 안내 기록이 없는 중대 판을 찾는다. 판마다 한 transaction에서 그때 탈퇴하지 않은 회원마다 메일 outbox 행 하나(메일
  종류 `LEGAL_REVISION_NOTICE`)와 안내 기록 `LegalRevisionNotice` 한 행(판 id·대상 수·만든 시각)을 만든다. 기록이 있는 판은
  다시 보내지 않으므로 그 뒤 가입한 회원은 메일을 받지 않는다(공지는 문서 화면과 Landing이 계속 한다).
- 메일은 처리 가능 시각을 늦춰 넣어 아직 처리 가능 시각이 오지 않은 안내 메일 전체로 초당 5통씩 처리 가능해진다. 한 sweep이
  판 둘을 찾거나 앞 판의 메일이 아직 줄 서 있으면 새 판의 메일은 줄 선 마지막 안내 메일의 1초 뒤부터 시작한다. API가 멈춘
  사이 처리 가능 시각이 지난 메일은 다시 뜬 dispatcher가 tick마다 집는 수만큼(production 초당 20통) 보내므로 SES 발송률은
  그 수와 대조한다([SES release gate](../../infra/aws/ses-setup-checklist.md#release-gate)). 인증 메일
  dispatcher가 같은 경로로 보낸다(재시도·`api_auth_mail_dispatch_total`·경보는
  [Auth mail delivery](auth-session.md#auth-mail-delivery)). 이용약관·처리방침 메일은 새 판 주소
  (`https://dormduri.com/terms?version=<시행일>` 같은 것) link 하나를 두고, 공개 화면이 없는 개인정보 수집·이용 동의·만 14세 이상
  확인은 link 없이 같은 글을 보낸다.
- 시행일 00:00 KST까지 나가지 않은 메일, 철회한 판의 아직 나가지 않은 메일, 발송 차례가 오기 전에 탈퇴한 회원의 메일은 보내지
  않는다(`SUPERSEDED`). 탈퇴한 회원의 메일은 탈퇴 transaction이 끝내고 암호화된 사본을 지우며, dispatcher가 이미 집은 메일은
  보내기 전에 탈퇴를 확인한다. 결과가 `UNKNOWN`인 메일은 다시 보내지 않는다.
- 승인 뒤 다음 sweep이 돌면 `LegalRevisionNotice`에 그 판 행이 있고 대상 수가 그때 회원 수인지, `api_auth_mail_dispatch_total`의
  `accepted`가 대상 수만큼 늘었는지 본다. Sweep이 실패하거나 멈추면 `BackgroundJobRepeatedFailures`·`BackgroundJobStalled`
  (`exported_job="lifecycle_sweep"`)가 알린다.
- 그 지표는 메일 종류를 나누지 않는다. 마지막 메일의 차례(대상 수를 5로 나눈 초)가 지나도 `accepted`가 대상 수만큼 늘지
  않았으면 사람 조회 role(`dormduri_ro_<운영자 별칭>`, [Grant 표](../../infra/database/README.md#grant-표))로 `AuthMailOutboxEvent`
  에서 메일 종류가 `LEGAL_REVISION_NOTICE`이고 `expiresAt`이 그 판의 시행 시각인 행을 `status`별로 센다. 시행일이 같은 판이
  둘이면 두 판의 대상 수를 더해 대조한다. `PENDING`·`PROCESSING`은 아직 나가는 중이고, `SUPERSEDED`는 위의 보내지 않는 경우다.
  `FAILED`·`UNKNOWN`은 [Auth mail delivery](auth-session.md#auth-mail-delivery)로 원인을 본다. 다시 보내는 기능은 없으므로
  `status`별 수와 원인을 운영 기록에 남기고, 받지 못한 회원에게 다른 안내를 할지는 Owner가 정한다.

## 철회

- 시행일 전의 일반·중대 판만 철회한다. 시행된 판, 첫 게시, 이전 판 기록은 철회하지 않고 다음 개정으로 바꾼다.
- `문서 판`에서 시행 예정 판을 열고 `철회 요청`에 사유를 적는다. 승인자가 `게시 요청`에서 그 철회 요청을 승인하면 그 판은
  `철회`가 되고 공개 열람에서 빠진다. 철회는 되돌리지 않는다. 같은 내용이 다시 필요하면 새 초안으로 다시 요청한다.

## 마지막 성공본 확인

- 사용자 API는 DB에서 게시 판을 읽고, 성공한 묶음을 process memory에 둔다. DB 읽기 뒤 읽기 창(기본 5초,
  `LEGAL_PUBLIC_READ_REUSE_WINDOW_MS`) 동안 같은 문서 요청은 DB를 다시 읽지 않고 그 묶음으로 답한다(창은 다음 KST 00:00을
  넘지 않음). DB 읽기가 실패하면 그 묶음으로 답하고, 묶음도 없으면 503 `LEGAL_DOCUMENTS_UNAVAILABLE`이다. 묶음은 승인 없이는
  바뀌지 않으므로 그 사이 memory 응답도 맞는 판이다.
- 승인 뒤 공개 열람(`GET /api/legal/documents/:kind/page`)의 판 목록에 새 판이 시행 예정으로 보이는지 본다. 승인 직후에는 읽기
  창만큼(최대 5초) 옛 목록이 보일 수 있으니 창이 지난 뒤 다시 본다. 철회도 같다.
- `api_legal_document_reads_total`의 `source`는 `database`(DB 읽기)·`reused`(읽기 창 안 응답)·`memory`(DB 읽기 실패 뒤 memory
  응답)다. `source="reused"`는 정상이고 경보를 깨우지 않는다. `source="memory"`나 `outcome="unavailable"`이 늘면 DB 읽기가 실패하고 있다(DB 읽기가
  1.5초 안에 끝나지 않은 것도 실패, 오류 종류 `LegalDatabaseReadTimeout`). 10분 창에 하나라도 있으면 경보 `ApiLegalReadDegraded`
  (warning)가 Slack으로 온다. 같은 때의 API warn log 한 줄(실패 단계·kind·오류 code)로 원인을 보고, DB 쪽은
  [infra 구성 요소 runbook](../../infra/README.md#runbook)의 절차를 따른다.
- 사용자 Web은 `/privacy`·`/terms`가 API에서 받은 문서 응답과 판 주소의 조항 대조표 응답을 user host의 named volume
  (`dormduri-web_legal-last-success`)에 파일로 남긴다. 요청마다 API를 읽되, 같은 응답은 그 Web이 쓴 뒤 10초 안에 다시 쓰지 않아
  확인 시각 줄은 최대 10초 늦을 수 있다(응답이 다르거나, 시계가 뒤로 갔거나, 파일이 지워지거나 바뀌었으면 바로 씀). API가 문서에 답하지 못하면(연결·3초 timeout·오류 상태) 그 파일을
  '마지막으로 확인한 판'(확인 시각 줄)으로 보이고, 대조표는 API에 다시 묻지 않고 그 파일로만 보인다. 판 주소(`?version=`)는 Web
  Proxy가 먼저 2초 상한으로 묻고, 답이 없으면 page는 API를 다시 기다리지 않고 그 파일로만 답한다(API가 멈추면 첫 응답 약 2초). 문서 파일이 없으면
  '<문서 이름>을 지금 표시할 수 없습니다' 화면이다. 파일로 답할 때마다 Web log 한 줄이 남는다. Landing(`/`)의 개정 예고는 API
  답만 보이므로 파일을 남기지도 읽지도 않는다.

  ```logql
  {service="web"} | json | eventName="web_legal_last_success"
  ```

  `action="served"`는 파일로 답한 요청(`documentKind`·`versionKey`·`checkedAt`), `action="write_failed"`는 응답을 파일로 남기지
  못한 요청이다. `errorCode`가 원인이다(`EACCES`·`EPERM` 권한, `ENOSPC`·`EDQUOT` 공간, `EROFS` 읽기 전용, `ENOENT`·`ENOTDIR`
  디렉터리 없음, 그 밖은 `OTHER`). Web 배포는 두 화면이 API 게시본일 때만 새 Web을 남긴다
  ([Legal 단계 배포](../../infra/release/runbooks/legal-stage-deploy.md)).

- 결정은 `backoffice_legal_decisions_total{kind, notice_class, decision}`과 감사 기록(대상 `법적 문서 초안`·`법적 문서 판`)에 남는다.
  월 점검에서 자기 승인 행과 사유를 본다.

## 확인 항목

- 앞 판(시행일이 앞선 살아 있는 판, 이전 판 기록 포함)이 없는 판은 본문 전체를, 있는 판(개정, 이전 판 기록 뒤 첫 게시,
  앞선 이전 판 기록이 있는 이전 판 기록)은 조항 대조표를 읽고 승인했는가
- 시행일이 고지 등급의 하한을 지키고 재동의 필요가 `LB-R11`과 맞는가
- 승인한 판이 `문서 판`과 공개 열람에 같은 상태로 보이는가
- 중대 판이면 승인 뒤 다음 sweep에서 `LegalRevisionNotice`의 그 판 행과 대상 수를 확인했는가
- 자기 승인이면 사유가 있고 경보를 확인했는가
