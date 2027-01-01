# 일회용 부하 시험 환경

이 디렉터리는 부하 시험 동안만 만들었다가 지우는 AWS 참조 환경을 소유한다. 운영 host·RDS와 같은 크기와 설정을 가진 사본에 부하를
보내 제한 값과 용량을 재며, 운영에는 부하를 보내지 않는다. 만들고 지우는 순서는
[`runbooks/reference-environment.md`](./runbooks/reference-environment.md)가 가진다. 부하 섞음과 판정은
[`apps/api/test/stress/reference/`](../../apps/api/test/stress/reference/README.md)가 소유한다. 운영 resource는 console로
만들고 이 template으로 만들지 않는다([infra 결정](../../docs/architecture/decisions/infra.md)).

## 구성

- `stack.template.json`: CloudFormation 묶음 하나. 참조 host(Lightsail 4 GB), DB(RDS `db.t4g.micro`), 부하 host(EC2
  `c7g.large`, 주소 128개), 보안 그룹, 부하 host role을 함께 만들고 함께 지운다.
  `Scope`가 `host`(기본값)면 참조 host만 만들고, 같은 묶음을 `all`로 바꾸면 나머지를 더한다. 새 참조 host는 CPU burst가 거의 없어
  부하 전날 먼저 만들어 채운다.
- `compose.load-test.yml`, `alertmanager.load-test.yml`: 운영 compose 조각 위에 얹는 덮어쓰기. 단독으로 띄우지 않는다.
- `reference-egress.nft`, `load-egress.nft`: 두 host에서 밖으로 나가는 연결을 막는 규칙.
- `mail-sink/server.mjs`: 가짜 메일 서버.
- `scripts/`: 두 host를 준비하고 점검하고 표본을 모으는 도구와 그 test.

## 운영과 다른 점

시험 결과를 적을 때 이 목록을 함께 적는다. Template, compose, 차단 규칙이 이 목록보다 더 달라지면 계약 test(`stack-contract`,
`compose-contract`, `egress-contract`)와 `infra/tooling/scripts/check/validate-compose.mjs`가 실패로 낸다. DB 안의 것과 host를 준비하는
방법은 test가 보지 않으므로 `scripts/reference-host.sh`를 바꿀 때 이 목록도 고친다.

| 다른 것                                     | 이유                                                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| SES 주소와 credential이 가짜                | 메일을 밖으로 보내지 않고 code를 읽는다                                                         |
| `AUTH_SIGNUP_MODE=open`                     | 가입 허용 목록이 가입 수를 막는다                                                               |
| 자체 서명 인증서                            | 운영 인증서와 개인키를 복사하지 않는다                                                          |
| API에 Sentry DSN 없음                       | 시험 오류를 운영 기록에 섞지 않는다                                                             |
| Alertmanager에 받는 곳 없음                 | 시험 경보가 Slack으로 가지 않는다                                                               |
| 백오피스 host 없음                          | 부하 대상이 아니다. 백오피스 API의 DB 연결 몫이 비므로 연결 수를 읽을 때 더한다                 |
| 자동 백업 1일, 삭제 보호 끔                 | 묶음과 함께 지운다                                                                              |
| 자동 minor upgrade 끔                       | 시험 도중 DB가 다시 시작하지 않는다                                                             |
| DB log group을 묶음이 만들고 지움           | 지운 뒤 남는 것이 없다                                                                          |
| DB가 부하 host의 연결도 받음                | 표본을 host 하나를 더 거치지 않고 읽는다                                                        |
| image와 설정을 사설 망 SSH로 넘김           | 참조 host에 AWS 권한을 주지 않는다. 운영은 SSH를 쓰지 않는다                                    |
| 가짜 메일 서버 container와 사설 port 하나   | code를 읽는다. 이 container가 쓰는 CPU·memory는 표본에 따로 나온다                              |
| 공개 법적 문서가 저장소 seed의 판           | 운영은 백오피스 승인으로 넣는다. 글의 길이가 운영과 다를 수 있어 공개 읽기 값을 볼 때 함께 본다 |
| 이용 통계가 든 처리방침 초안이 시행 중      | seed의 처리방침만으로는 API가 방문 신호를 세지 않아 부하에 그 쓰기가 빠진다                     |
| DB에 회원 data 없음                         | 운영 data를 복사하지 않는다. 시험 계정과 부하가 만든 행만 있다                                  |
| DB에 표본 전용 role `dormduri_load_sampler` | 5초마다 통계를 읽는다. 읽기 통계(`pg_monitor`) 말고는 권한이 없고 연결은 둘까지다               |
| 알림을 만드는 명령 하나와 그 DB 연결 하나   | 백오피스가 없어 알림을 쓰는 곳이 없다. 회원이 있는 단계에서만 돌고 migration role로 연결한다    |
| host의 Docker가 Ubuntu 저장소 판            | 운영 host의 판과 같은지 점검이 보지 않는다. 결과에 두 판을 적는다                               |
| 메일 credential 갱신 timer 없음             | 가짜 credential은 회차 동안 바뀌지 않는다                                                       |
| container가 밖으로 여는 연결을 거절         | DB(5432)와 이름 풀이(53)만 둔다. 실제 SES와, Web image에 든 Sentry DSN으로 나가지 않는다        |

운영 compose 조각은 고치지 않고 운영 commit의 것을 그대로 받는다. image는 운영에 배포된 digest로만 받는다.

## 참조 host

`scripts/reference-host.sh`가 참조 host에서 도는 명령을 모은다. 부하 host의 `scripts/prepare-reference.sh`가 파일을 넘기고
`setup`과 `up`을 부른다. `up`은 가짜 메일 서버 → DB role·migration·기준 data·권한 확인 → API → Web·ingress → 관측 순서이고,
한 단계라도 실패하면 그 이름을 내고 멈춘다. 긴 출력은 host log 파일에만 남는다.

- 한 번 띄운 host에는 `prepare-reference.sh`가 다시 넘기지 않는다(`FAILED step=reference-in-use-or-unreachable`). 다시 하려면 묶음을
  지우고 새 회차로 만든다.
- 공인 port는 문서용 예약 주소에서 오는 22만 허용해 사실상 모두 닫는다. 사람은 부하 host를 거쳐 들어간다.
- 부하 단계 사이에 API를 다시 만들거나(`recreate-api`, 비교용 `recreate-api-threadpool-8`) 재시작하고(`restart-api`) heap 한도를
  읽는다(`heap-limit`). 단계 실행기가 부르며, API의 counter와 로그인 한도 저장소는 process memory라 그때 0으로 돌아간다.
- API를 하나 더 띄워 바꾸는 단계는 `api-beside` → `api-check` → `api-hand-over` → `api-switch` → `api-stop-old`를 차례로 부르고, 어떻게
  끝나든 `api-single`로 API 하나와 기본 보낼 곳으로 되돌린다. 보낼 곳 바꾸기·확인·작업 넘기기·지우기는 운영 commit의
  `infra/user-host/api/ssm/rollout.sh` 함수를 그대로 부른다. 둘이 함께 있는 동안 memory를 더 쓰므로 `available-memory`로 먼저 본다.
- 회원의 알림은 `start-notifications`와 `stop-notifications`가 켜고 끈다. API image 안에서 `scripts/seed-notifications.mjs`가 제품의
  writer로 쓰고, 끝나면 초마다 쓴 수만 낸다. `clock`은 부하 host와의 시계 차이를 재는 데 쓴다.
- 배포 tag를 달지 않으므로 CD가 이 host에 배포하지 않는다.

## 회차 secret

`scripts/run-inputs.mjs`가 회차마다 새로 만들고 부하 host의 0600 파일로만 쓴다. 운영 secret·인증서·data를 복사하지 않는다. DB
master 비밀번호는 표준 입력으로만 받고, 나머지 DB 비밀번호는 SCRAM verifier로 바꿔 보내므로 SQL과 DB log에 원문이 없다. 참조
host는 띄운 뒤 넘겨받은 원본을 지운다.

## 가짜 메일 서버

그 회차의 API image 안 Node로 돈다. API가 쓰는 SESv2 요청 넷만 받고, 회차 접두 `lt<회차 id>-`가 없는 주소로 보내는 메일은
거절한다. 고정 지연 200 ms를 두며 읽기 쪽에서 바꿀 수 있다.

| port | 닿는 곳                       | 하는 일                                                                                        |
| ---- | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| 8025 | API container(API transit 망) | `SendEmail`, 메일 설정 확인의 조회 셋                                                          |
| 8026 | 참조 host 사설 주소           | 회차 token이 있을 때만: `GET /v1/run`, `GET /v1/stats`, `PUT /v1/delay`, `POST /v1/codes/read` |

`POST /v1/codes/read`는 `{ "address", "after" }`를 받아 `after`보다 뒤에 온 code만 준다. code는 memory에만 있고 log와 오류 응답에는
주소·code·token이 없다.

## 시작 전 점검

`scripts/preflight.mjs`가 부하 host에서 20가지를 본다. 하나라도 다르거나 읽지 못하면 실패이고 부하를 시작하지 않는다.

- 부하가 새지 않는가: k6 사용자는 운영 주소 둘(공개·사설)에 닿지 못하고 같은 때 다른 사용자는 닿는다. 규칙의 counter가 그만큼 늘었다.
- 부하가 닿는가: 참조 host의 443과 8026에 닿고, 가짜 서버가 돌려준 회차 id가 같으며, 부하 주소 128개가 바뀌지 않고 도착한다.
- 메일이 새지 않는가: 메일 설정 확인 CLI가 통과하고, API container에서 실제 SES로 가는 연결이 거절된다.
- 운영과 같은가: image 다섯, 도는 container의 image·memory 한도·환경 변수, DB parameter.
- 사람 쪽 확인: `scripts/account-checks.mjs before-run`이 한 시간 안에 낸 `OPERATOR_CHECK` 줄(공인 port 닫힘, 운영 DB 값이 template과
  같음).

k6 규칙은 그 사용자의 연결만 고르고, 나머지 사용자는 그대로 둔다. k6는 `scripts/run-k6.sh`로만 부른다. 이 script가 k6를 그 사용자로
돌리고 참조 환경 인증서(`reference-ca.pem`)만 믿게 하므로, 규칙이 빠져도 운영 인증서로는 연결되지 않는다.

## 표본

`scripts/samples.mjs`가 값만 모으고 판정하지 않는다. DB, 참조 host·container·API metric, 부하 host CPU를 5초마다 한 줄씩 쓴다. API
metric은 인증·방문 신호·DB·메일·HTTP·실시간과 process의 이름을 고른 것이고, 시간 bucket은 인증과 법적 문서 route, 실시간 연결 재검증만 둔다.
API가 둘이면 container 번호마다 나눠 담고, 작업을 넘긴 옛 API는 지표에 답하지 않아 비어 있다. 이름마다 `# TYPE` 줄을 함께
남겨, 아직 세지 않은 값과 API가 내지 않는 값을 가른다.
`check`는 1분 넘게 빈 구간이 있으면 실패다. `statements`는 DB의 상위 query 100개와 NOTIFY·알림 대기열의 query를 role과 함께, `aws`는 RDS·Lightsail 지표를 받는다. 부하
host를 지우면 이 script로 AWS 지표를 다시 받을 수 없고 Lightsail 지표는 instance와 함께 사라지므로, 빈 구간이 없는 것을 확인한 뒤
지운다.

## 비용

상한은 전체 $10이다. 청구는 늦게 나오므로 `scripts/cost-ledger.mjs`가 켜 둔 시간과 아래 단가로 센다. RDS가 CPU를 계속 최대로 쓰는
최악 단가로 판정한다.

| 항목                                     | 시간당(USD, 서울) |
| ---------------------------------------- | ----------------- |
| Lightsail 4 GB                           | 0.03225           |
| RDS `db.t4g.micro`                       | 0.025             |
| RDS gp3 20 GB                            | 0.0036            |
| EC2 `c7g.large`                          | 0.0816            |
| EBS gp3 30 GB                            | 0.0037            |
| 공인 IPv4                                | 0.005             |
| DB secret                                | 0.0005            |
| **기본 합계**                            | **0.152**         |
| RDS CPU credit 초과(vCPU 둘이 계속 100%) | 0.135             |
| **최악 합계**                            | **0.287**         |

- 확인일 2026-12-21(AWS Price List). 묶음을 만들기 전에 다시 본다.
- `ok`(exit 0)는 계속, `ask`(exit 3, $8)는 새 회차 전에 Owner에게 묻기, `stop`(exit 4, $10이나 전체 33시간, 한 회차 11시간)은 멈추고
  지우기다. 한 회차는 전체로 켠 때부터 12시간을 넘기지 않는다.
- 참조 host만 먼저 켠 시간은 Lightsail 단가로만 세고 33시간에 넣지 않는다. 만든 때부터 32시간 안에 지우며 31시간부터 `stop`이다.
- 묶음을 스스로 지우는 장치는 없다. 장부는 사람이 돌릴 때만 알리고, 잊은 시간도 지울 때까지 그대로 센다.

## 검사

```sh
pnpm --dir infra exec vitest run --project load-test   # 계약·unit test
node infra/tooling/scripts/check/validate-compose.mjs  # 운영 조각과 덮어쓰기를 합친 차이 대조
```

운영 DB의 parameter 원본은 [`infra/aws/rds-setup-checklist.md`](../aws/rds-setup-checklist.md)이고 계약 test가 template과 대조한다.
운영 compose·host 설정을 바꾸면 덮어쓰기 대조가 함께 돈다. 이 검사는 AWS에 닿지 않으므로 묶음이 실제로 만들어지고 지워지는지는
보이지 않는다.
