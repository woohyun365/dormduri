# 참조 환경 부하 섞음과 판정

일회용 AWS 참조 환경([`infra/load-test/`](../../../../../infra/load-test/README.md))에 실제 사용자와 같은 길(ingress → Web BFF → API)로
부하를 보내고, 표본을 읽어 Redis 도입 기준 다섯과 Owner에게 묻는 조건을 낸다. 환경을 만들고 지우는 일과 표본·메일 서버·차단 규칙은 그
구성 요소가 소유하고, 부하의 모양·단계·판정 값은 여기가 소유한다. local·staging용 [`http/k6/`](../http/k6)와 script·대상·fixture를
나누지 않는다. API를 직접 부르지 않고 DB fixture도 쓰지 않는다.

## 구성

| 파일                                     | 하는 일                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| `stages.js`                              | 단계 표와 회차 순서, 주소마다의 요청 상한 계산. 실행기와 k6가 함께 읽는다        |
| `k6/`                                    | BFF client(`client.js`), 정상 섞음 한 반복(`journey.js`), 단계 script(`*.k6.js`) |
| `run-checks.mjs`, `run-stage.mjs`        | 시작 확인과 단계 하나의 실행: 표본 켜기, k6, 메일 수 대조, 바꾼 설정 되돌리기    |
| `measure.mjs`, `judge.mjs`, `report.mjs` | 원출력 → 측정값 → 판정 → 표                                                      |

부하 host에는 npm package가 없으므로 이 파일들은 Node 기본 module과 k6 module만 쓴다.

## 돌리기

부하 host에서 [환경 runbook](../../../../../infra/load-test/runbooks/reference-environment.md)의 시작 전 점검이 통과한 뒤 root로 돌린다.
단계는 `stages.js`의 `RUN_ORDER` 차례로 하나씩 돌린다.

```sh
cd /opt/dormduri-load-test/tools/apps/api/test/stress/reference
node run-stage.mjs <단계> --created-at <묶음을 만든 UTC 시각>
```

- 시작 확인: 대상이 참조 host의 사설 주소이고(지금 stress target guard도 통과), 메일 서버가 돌려준 회차 id가 같고, k6 사용자의 차단
  규칙이 걸려 있어야 한다. 운영 override 환경 변수가 있거나 허용 host 목록에 운영 이름이 있으면 거절한다. 묶음을 만든 지 11시간 안에 끝나지 않거나 host CPU burst가 그
  단계를 100%로 쓸 몫보다 적거나 읽지 못하면 시작하지 않는다.
- `exit 0`은 끝남, `1`은 시작하지 않음, `2`는 단계가 끝까지 가지 않았거나 설정을 되돌리지 못함, `3`은 메일 서버가 받은 수와 API가 보낸
  수가 다름이다. `3`이면 회차를 멈춘다.
- `threadpool-8`이 `undo=done`으로 끝나지 않으면 [시작 전 점검](../../../../../infra/load-test/README.md#시작-전-점검)을 다시 통과하기
  전에 다음 단계를 돌리지 않는다.
- `journey-237` 뒤에 `--aws` 없이 표를 만들어 `비교 구간 필요`가 `아니요`면 `compare-237`은 돌리지 않는다. 시간이나 burst가 모자라면
  `h8`을 먼저 뺀다.
- 결과는 `/opt/dormduri-load-test/results/<번호>-<단계>/`에 남는다. k6 log는 주소·email·비밀번호·token·code를 가린 뒤 쓰고, 요청
  기록에는 작업 이름·결과·시간·주소의 차례만 있다.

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
- 주소: k6가 가상 사용자마다 주소 128개를 차례로 쓴다. 제한 값은 운영 그대로 두고, 섞음이 주소마다의 한도 안에 드는지 `stages.spec.ts`가
  가장 몰리는 창으로 확인한다. 주소를 적는 header를 보내는 곳은 #1296의 위조 시험 하나뿐이다.
- 계정: `accounts` 단계가 열린 가입 경로로 1,600개를 만든다. 주소와 비밀번호는 회차 id와 번호로 정해져 저장하지 않는다.
- 준비 요청은 이름이 `prepare-`로 시작하고 판정에 쓰지 않는다. 같은 주소에서 code 요청이 겹쳐 503이 나면(#1385) 준비 요청만 다시
  보내고, 섞음의 code 요청은 실패로 센다.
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
  위값이 절반 미만이면 '절반 미만', 사이면 '모름'이다. 지연이 넘었는데 몫이 '모름'이면 '못 잼'이다. 5초 표본 사이에서만 pool이 찬 경우는
  보지 못한다.
- API가 pool 대기 수를 내는 판(#1383 이후)이면 그 값을 쓴다. 연결이 있는데 pool 연결 수가 0이면 내지 못하는 판으로 본다.
- 무효: 단계가 끝까지 가지 않음, image가 회차 값과 다름, 부하 host CPU 1분 평균 80% 초과, 보내지 못한 반복, 제한 시험이 아닌 요청의
  429, 표본 1분 넘는 공백, AWS 지표의 빈 구간, 단계 도중 host burst 0, 준비하지 못한 가상 사용자 1% 초과, 배선 확인. 무효인 단계의
  답은 '못 잼'이다.
- 재지 못하는 것: 조건부 갱신이 0행이 된 수는 내는 metric이 없어 기준 4에 들어 있지 않다. 표본은 단계 전체의 평균과 최대만 준다.

`자원` 표는 단계마다 host burst의 앞뒤, host·API·RDS CPU, API memory, 한 주소가 보낸 로그인의 최대를 판정 옆에 적는다. 쉬는 시간의 난수는
`stage.json`의 `serial`로 정해진다.

`Owner에게 묻는 조건` 표는 비밀번호 CPU 일곱, 한도 저장소, 주소 단위 제한(#1296), 공개 화면 읽기의 문턱을 단계 값과 견준다. 문턱의 원본은
`report.mjs`다. 제품 값을 바꿀지는 이 표를 보고 따로 정한다.

## 검사

```sh
pnpm --dir apps/api exec vitest run --config ./vitest.config.stress.ts test/stress/reference
```

판정의 경계값, 무효 조건, 시작 확인, 주소마다의 상한, 출력 가리기를 본다. k6 script가 실제 환경에서 도는지는 보이지 않으므로 script를
바꾸면 local 묶음에서 `--rehearsal`로 한 번 돌린다.
