# 참조 환경 부하 섞음과 판정

일회용 AWS 참조 환경([`infra/load-test/`](../../../../../infra/load-test/README.md))에 실제 사용자와 같은 길(ingress → Web BFF → API)로
부하를 보내고, 표본을 읽어 Redis 도입 기준 다섯과 Owner에게 묻는 조건을 낸다. 환경을 만들고 지우는 일과 표본·메일 서버·차단 규칙은 그
구성 요소가 소유하고, 부하의 모양·단계·판정 값은 여기가 소유한다. local·staging용 [`http/k6/`](../http/k6)와 script·대상·fixture를
나누지 않는다. API를 직접 부르지 않고 DB fixture도 쓰지 않는다.

## 구성

| 파일                                                | 하는 일                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `stages.js`                                         | 단계 표와 회차 순서, 주소마다의 요청 상한 계산. 실행기와 k6가 함께 읽는다                                  |
| `k6/`                                               | BFF client(`client.js`), 정상 섞음 한 반복(`journey.js`), 회원 한 명(`members.js`), 단계 script(`*.k6.js`) |
| `socket-frames.js`                                  | 알림 연결이 주고받는 글의 해석과 다시 붙는 차례                                                            |
| `run-checks.mjs`, `run-stage.mjs`                   | 시작 확인과 단계 하나의 실행: 표본 켜기, k6, 메일 수 대조, 바꾼 설정 되돌리기                              |
| `rollout.mjs`                                       | 부하 도중 운영의 무중단 배포 순서로 API를 바꾸는 때                                                        |
| `series.mjs`, `host-settings.sh`                    | 단계를 차례로 이어 돌리고, 끝나거나 멈추면 결과를 묶기                                                     |
| `measure.mjs`, `realtime.mjs`, `judge.mjs`          | 원출력 → 측정값 → 판정                                                                                     |
| `report.mjs`, `realtime-report.mjs`, `markdown.mjs` | 표                                                                                                         |

부하 host에는 npm package가 없으므로 이 파일들은 Node 기본 module과 k6 module만 쓴다.

## 돌리기

부하 host에서 [환경 runbook](../../../../../infra/load-test/runbooks/reference-environment.md)의 시작 전 점검이 통과한 뒤 root로 돌린다.
단계는 `stages.js`의 `RUN_ORDER` 차례로 하나씩 돌린다.

```sh
cd /opt/dormduri-load-test/tools/apps/api/test/stress/reference
node run-stage.mjs <단계> --created-at <묶음을 전체로 켠 UTC 시각> --host-created-at <참조 host를 만든 UTC 시각>
```

- 시작 확인: 대상이 참조 host의 사설 주소이고(지금 stress target guard도 통과), 메일 서버가 돌려준 회차 id가 같고, k6 사용자의 차단
  규칙이 걸려 있어야 한다. 운영 override 환경 변수가 있거나 허용 host 목록에 운영 이름이 있으면 거절한다. 묶음을 전체로 켠 지 11시간이나 참조 host를 만든 지 31시간 안에 끝나지 않거나,
  host CPU burst가 그 단계를 100%로 쓸 몫보다 적거나 읽지 못하면 시작하지 않는다. `--host-created-at`을 주지 않으면 전체로 켠 시각과
  같다고 본다.
- `exit 0`은 끝남, `1`은 시작하지 않음, `2`는 단계가 끝까지 가지 않았거나 설정을 되돌리지 못함, `3`은 메일 서버가 받은 수와 API가 보낸
  수가 다름이다. `3`이면 회차를 멈춘다.
- `threadpool-8`이 `undo=done`으로 끝나지 않으면 [시작 전 점검](../../../../../infra/load-test/README.md#시작-전-점검)을 다시 통과하기
  전에 다음 단계를 돌리지 않는다.
- `journey-237` 뒤에 `--aws` 없이 표를 만들어 `비교 구간 필요`가 `아니요`면 `compare-237`은 돌리지 않는다.
- `two-apis`와 `reconnect-60`은 API를 하나 더 띄운다. 앞 실행이 남긴 둘째 API를 먼저 치우고, 참조 host의 남은 memory가 운영 배포의
  하한(786432 KiB)보다 적으면 시작하지 않는다. 이 두 단계는 '못 잼'이고 나머지는 이어 간다. 어떻게 끝나든 API 하나로 되돌린다.
- 미리 만든 계정을 쓰는 단계는 끝까지 간 `accounts` 단계가 있어야 시작한다. 같은 계정으로 `attack`은 한 번, `burst`는 세 번까지다. 더
  돌리려면 `accounts`를 다시 돌린다. `attack`이 잠근 계정은 5분 뒤에 풀리므로 `unknown-email`을 건너뛰면 5분을 기다린다.
- 결과는 `/opt/dormduri-load-test/results/<번호>-<단계>/`에 남는다. k6 log는 주소·email·비밀번호·token·code를 가린 뒤 쓰고, 요청
  기록에는 작업 이름·고정된 경로·결과·시간·주소의 차례만 있다.

### 이어 돌리기

`series.mjs`가 `RUN_ORDER`를 차례로 돌리고 지표와 표까지 만든다. 터미널이 끊겨도 돌도록 systemd unit으로 띄운다.

```sh
systemd-run --collect --unit=dormduri-load-series --setenv=HOME=/root /usr/local/bin/node \
  /opt/dormduri-load-test/tools/apps/api/test/stress/reference/series.mjs \
  --created-at <전체로 켠 UTC 시각> --host-created-at <참조 host를 만든 UTC 시각> --production-settings '<운영 host의 SETTINGS 줄>'
```

- `SETTINGS` 줄은 운영 host에서 `host-settings.sh`를 돌려 얻는다. 참조 host와 swap·swappiness·overcommit·CPU·memory가 다르면
  시작하지 않는다. 그대로 하기로 정했으면 `--accept-settings`를 준다.
- 처음 시작할 때 참조 host의 남은 burst가 55%보다 적거나 읽지 못하면 시작하지 않는다(`--accept-burst`). 시간이나 burst가 모자란
  단계에서는 멈추고, 빼고 이어 가기로 정했으면 `--skip-short`를 준다.
- 같은 명령을 다시 부르면 끝난 차례를 건너뛰고 멈춘 차례부터 돈다. 도중에 죽은 단계가 바꾼 API 설정·메일 지연·둘째 API·알림 명령을
  먼저 되돌린다. 메일 수가 달라 멈춘 회차는 다시 시작하지 않는다.
- 진행은 `results/series.jsonl`에 한 줄씩 남고 결과는 `results/bundle.tgz`로 묶인다. 멈춘 뒤나 지표가 비었을 때는
  `node series.mjs --collect`로 지표와 표를 다시 받아 묶는다.

### 손으로 표 만들기

모든 단계가 끝나고 10분 뒤 AWS 지표를 회차 전체로 한 번 받고 표를 만든다.

```sh
node ../../../../../infra/load-test/scripts/samples.mjs aws --from <첫 단계 시작> --to <끝 단계 끝> --out /opt/dormduri-load-test/results/aws.json
node report.mjs --results /opt/dormduri-load-test/results --aws /opt/dormduri-load-test/results/aws.json --out /opt/dormduri-load-test/results
```

`더 돌려야 함`이 `예`인 기준은 같은 단계를 한 번 더 돌린다.

배선만 볼 때는 `--rehearsal`과 `--users`·`--seconds`·`--scale`·`--accounts`로 줄여 돌린다. 이때는 시간·burst 확인이 없고, 결과는 늘 무효로
나온다.

## 부하의 모양

- 정상 섞음 한 반복: 로그인 화면 → 가입 code 요청 → 메일 읽기 → 확인 → 가입 → 로그인 → access cookie를 버리고 session 갱신 → 계정
  화면과 기기 목록. 10%는 로그인 앞에 틀린 비밀번호를 한 번 넣고, 2%는 끝에서 계정을 잠근다. 한 반복은 60초보다 짧지 않다.
- 섞음의 회원: `journey-*`, `compare-237`, `mail-delay-*`, `threadpool-8`에는 가입하는 사람과 같은 수의 회원이, `public-read`에는 회원
  50명이 함께 돈다. `auth-100`과 `auth-237`은 회원이 없는 견줄 값이다. 회원은 로그인해 알림 연결 하나를 쥐고 1분에 네 화면(알림 목록,
  공지 목록, 공지 띠, 내 정보)을 차례로 읽으며 화면마다 안 읽은 수를 함께 묻는다. 10분마다 session을 갱신한다. 끊기면 Web과 같은
  차례와 간격으로 다시 붙는다.
- 알림: 참조 host의 명령이 제품의 writer로 회원마다 2분에 하나(`reconnect-60`은 4분에 하나)를 만든다. 메일이 가지 않는 종류다.
- `two-apis`: 회원 237명이 붙어 있는 동안 운영의 무중단 배포 순서로 API를 하나 더 띄워 5분 동안 함께 두고 옛 API를 멈춘다. 5분까지
  보낼 곳을 바꾸지 못하면 '못 잼'이다.
- `reconnect-60`: 한 주소의 회원 60명이 붙은 뒤 옛 API를 멈춰 한꺼번에 다시 붙게 한다. 제한 값은 운영 그대로다. 판정에 쓰지 않는다.
- 주소: k6가 가상 사용자마다 주소 128개를 차례로 쓴다. 제한 값은 운영 그대로 두고, 섞음이 주소마다의 한도 안에 드는지 `stages.spec.ts`가
  가장 몰리는 창으로 확인한다. 주소를 적는 header를 보내는 곳은 #1296의 위조 시험 하나뿐이다.
- 계정: `accounts` 단계가 열린 가입 경로로 1,600개를 만든다. 주소와 비밀번호는 회차 id와 번호로 정해져 저장하지 않는다.
- 준비 요청은 이름이 `prepare-`로 시작하고 판정에 쓰지 않는다. 같은 주소에서 code 요청이 겹쳐 503이 나면(#1385) 준비 요청만 다시
  보내고, 섞음의 code 요청은 실패로 센다.
- `addresses`는 주소 셋으로 짧은 창·긴 창·막히지 않는 로그인을 보내고, 나머지 50명이 단계 내내 정상 섞음을 돈다.
- 로그인 한도(주소마다 600초)를 다 쓰는 단계 뒤에는 실행기가 API를 재시작해 한도 저장소를 비운다.

## 판정

| 기준        | 단계                    | 걸림                                                                                                                         |
| ----------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1a CPU      | `journey-237`           | RDS CPU 1분 값의 이어지는 5분 평균이 70% 이상                                                                                |
| 1b credit   | `journey-100-long` 60분 | 쓴 credit에서 번 12를 뺀 값이 시간당 12를 넘음                                                                               |
| 2 연결      | `journey-237`           | 5분 동안 표본의 90% 이상에서 쓰는 중 연결이 5 이상이거나 전체 연결(백오피스 몫 7 더함)이 63 이상                             |
| 3 쓰기 지연 | `journey-237`           | 작업의 API p95에서 hash 평균을 뺀 값이 300 ms를 넘고(code 요청은 API p95 420 ms) DB 대기가 절반 이상                         |
| 4 충돌      | `journey-237`           | 직렬화 재시도·소진, deadlock, session 갱신의 stale·reused 합이 인증 쓰기 요청의 0.1% 이상                                    |
| 5 instance  | `journey-237`           | hash 없는 인증 요청의 실패 1% 이상이나 p95 1.5초 초과가 5분 넘게 이어지고, DB 대기가 절반 미만이고, `compare-237`에서도 같음 |

- 답은 '걸림', '안 걸림', '못 잼'이다. 값을 읽지 못했으면 0으로 보지 않고 '못 잼'이다. 같은 단계 두 번의 답이 같아야 기준의 답이 되고,
  다르면 세 번째를 돌린다.
- DB 대기 몫은 범위로 낸다. 연결을 쥔 시간은 5초 표본의 쓰는 중 연결 수로, 요청 시간은 API histogram의 합으로 센다. pool 대기, 로그인이
  아닌 hash가 줄 선 시간, code 응답을 일부러 늦춘 시간은 바로 재지 못해 아래값과 위값에 나눠 넣는다. 아래값이 절반 이상이면 '절반 이상',
  위값이 절반 미만이면 '절반 미만', 사이면 '모름'이다. 메일 발송과 실시간 일(알림 발행 query, 연결 판정, 60초 재검증)이 연결을 쥔
  시간은 요청의 몫이 아니므로 아래값에서만 뺀다. 지연이 넘었는데 몫이 '모름'이면 '못 잼'이다. 5초 표본 사이에서만 pool이 찬 경우는
  보지 못한다.
- API가 pool 대기 수를 내는 판(#1383 이후)이면 그 값을 쓴다. 연결이 있는데 pool 연결 수가 0이면 내지 못하는 판으로 본다.
- 무효: 단계가 끝까지 가지 않음, image가 회차 값과 다름, 부하 host CPU 1분 평균 80% 초과, 보내지 못한 반복, 제한 시험이 아닌 요청의
  429, 표본 1분 넘는 공백, AWS 지표의 빈 구간, 단계 도중 host burst 0, 준비하지 못한 가상 사용자 1% 초과, 맞는 비밀번호의 로그인이 거부된 비율 1%
  초과(계정이 없거나 잠김), 회원이 모두 붙을 시간이 지난 뒤 연결된 수가 회원의 95%보다 적은 표본이 10%를 넘거나 읽지 못함, 쓴 알림이
  정한 수의 95%보다 적거나 읽지 못함(두 조건은 `two-apis`와 `reconnect-60`에 쓰지 않는다), 배선 확인. 무효인 단계의
  답은 '못 잼'이다.
- 재지 못하는 것: 조건부 갱신이 0행이 된 수는 내는 metric이 없어 기준 4에 들어 있지 않다. 표본은 단계 전체의 평균과 최대만 준다.

`자원` 표는 단계마다 host burst의 앞뒤, host·API·RDS CPU, API memory, 한 주소가 보낸 로그인의 최대를 판정 옆에 적는다. 쉬는 시간의 난수는
`stage.json`의 `serial`로 정해진다. 한도 key는 재지 않고 요청 기록으로 계산한다. 주소와 API 경로의 짝마다 하나, 로그인은 셋, 비밀번호 변경은
계정 몫이 요청마다 하나 더다.

`Owner에게 묻는 조건` 표는 한 주소를 함께 쓰는 로그인, 비밀번호 CPU 일곱, 한도 저장소, 주소 단위 제한(#1296), 공개 화면 읽기의 문턱을 단계 값과 견준다. 문턱의 원본은
`report.mjs`다. 제품 값을 바꿀지는 이 표를 보고 따로 정한다. 주소 단위 제한은 막힌 응답마다 `Retry-After`가 있고, API가 센 제한 수가 429 응답
수와 같고, 정상 섞음이 정한 수의 절반 이상 돌았을 때만 '묻지 않는다'이다. 읽지 못한 값이 있으면 '못 잼'이다.

### 실시간 값

회원이 있는 단계는 '실시간 값'과 '회원과 알림' 표를 더 낸다. 항목의 답은 '잼'과 '못 잼'이다. 단계가 무효이거나 값을 읽지 못했으면
'못 잼'이다.

| 항목                   | 단계           | 값                                                                                                                            |
| ---------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 연결 유지(237명)       | `journey-237`  | API가 센 연결 수의 평균과 최소, 끊긴 수와 이유                                                                                |
| 도착 지연              | `journey-237`  | 회원이 받은 때 − 알림을 쓴 때. 쓴 수와 받은 수, p50·p95·최대, 1초 넘은 비율, 15초 이상                                        |
| NOTIFY 대기열          | `journey-237`  | `pg_notification_queue_usage()` 최대와 NOTIFY 셋(알림을 만든 명령, API의 신호, instance 사이 전달)의 수와 시간                |
| instance마다의 DB 연결 | `two-apis`     | API마다의 pool 연결 최대(runtime과 retention worker, 예산 9)와 LISTEN 연결 최대(예산 1), runtime 역할의 연결 합 최대(예산 14) |
| 두 API 사이의 전달     | `two-apis`     | 둘이 함께 있는 5분 동안 옛 API에 남은 연결로 온 알림의 수와 지연                                                              |
| 한 주소 60명 다시 붙기 | `reconnect-60` | 막힌 ticket·접속의 비율, 모두 붙은 시간, 네 번에 붙지 못한 수, 그동안 목록 읽기                                               |

- 도착 지연은 두 host의 시계로 잰다. 단계 앞뒤의 시계 차이(참조 host − 부하 host)를 함께 적는다.
- 15초 이상은 신호를 놓친 후보다. 발행기의 안전망이 20초마다 돌아 놓친 신호의 지연은 0~20초에 퍼지므로 1초 넘은 비율도 함께 본다.
- 회원이 붙는 동안과 끝 30초에 쓴 알림은 쓴 수와 받은 수 모두에서 뺀다.
- 60초 재검증의 p95는 histogram 칸의 위 끝이다.
- 작업을 넘긴 옛 API는 멈출 때까지 지표를 내지 않는다(제품의 동작). 그동안 옛 API의 pool·연결 수·닫은 이유·재검증은 읽지 못하므로, 두 API의
  runtime 역할의 연결 합은 DB가 센 값을 쓰고 그 단계의 DB 대기 몫은 '모름'이다.
- 들어 있지 않은 것: 사용자 요청이 만드는 알림(신고 접수, 문의 접수), 공지가 있는 DB의 공지 읽기(공지가 없는 DB이고 API가 30초 동안
  다시 쓰는 답을 준다), Web이 연결 실패를 알리는 요청.

## 검사

```sh
pnpm --dir apps/api exec vitest run --config ./vitest.config.stress.ts test/stress/reference
```

판정의 경계값, 무효 조건, 시작 확인, 주소마다의 상한, 출력 가리기, 연결의 글 해석, API를 바꾸는 차례, 이어 돌리기의 멈춤을 본다. k6 script가 실제 환경에서 도는지는 보이지 않으므로 script를
바꾸면 local 묶음에서 `--rehearsal`로 한 번 돌린다.
