# Realtime platform evidence

> **Audience:** human-to-human portfolio, onboarding, and engineering discussion reference.
> 이 문서는 실시간 규칙의 owner가 아닙니다. 현재 책임 경계는 [realtime README](../../../apps/api/src/realtime/README.md)와
> [Runtime composition](../../architecture/backend/runtime-composition-and-process-state.md)이, 연결을 끊는 규칙은
> [인증 정책](../../policies/authentication.md)이 소유합니다.

실시간 전달을 채팅에서 떼어 중립 platform으로 옮기면서 잰 값 셋을 기록합니다. 닫힌 채팅의 실시간 등록을 풀기 전후의 DB 조회 수,
instance 둘의 DB 연결 수, session이 끝난 뒤 열린 연결이 끊기기까지의 시간입니다. 모두 로컬 측정이고 운영 부하나 비용의 절감을
주장하지 않습니다.

## 1. 문제와 관측

- 채팅은 닫혀 있어 쓰는 사람이 없는데, API는 채팅 전달 작업을 1초마다 돌려 보낼 기록이 있는지 DB에 물었습니다. 알림이 채팅의 전달
  code를 빌려 쓰고 있어 채팅만 끌 수도 없었습니다.
- 실시간 event를 다른 instance에 넘기려면 instance마다 DB 신호를 듣는 전용 연결이 하나 더 필요합니다. 사용자 API가 쓰는 DB 계정의
  연결 한도는 16이고, 교체 배포 중에는 instance 둘이 함께 뜹니다.
- 로그아웃하거나 정지된 회원의 열린 연결이 그대로 남아 event를 계속 받을 수 있었습니다.

## 2. 측정 방법과 재현 명령

### 2.1 DB 조회 수

일회용 PostgreSQL 18에 migration을 모두 적용하고 채팅·알림 행이 없는 상태에서 API instance 하나를 띄웁니다. 요청은 보내지 않습니다.
시작 30초 뒤 `pg_stat_statements`를 초기화하고 600초 뒤 호출 수를 읽습니다. 등록 해제 전 판과 후 판을 같은 container에서 차례로 쟀습니다.

```bash
docker run -d --rm --name realtime-evidence-pg -p 127.0.0.1:55703:5432 \
  -e POSTGRES_DB=dormduri -e POSTGRES_USER=dormduri_dev -e POSTGRES_PASSWORD=dormduri_dev_password \
  postgres:18.7-alpine postgres -c shared_preload_libraries=pg_stat_statements -c pg_stat_statements.track=all
# role bootstrap과 migration은 infra/database/README.md의 순서대로 적용하고, 판마다 build한 API를 띄운 뒤 30초를 기다린다
psql "$ADMIN_URL" -c 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements' -c 'SELECT pg_stat_statements_reset()'
sleep 600
psql "$ADMIN_URL" -c "SELECT r.rolname, s.calls, s.query FROM pg_stat_statements s JOIN pg_roles r ON r.oid = s.userid
  WHERE r.rolname <> 'dormduri_dev' ORDER BY s.calls DESC"
```

같은 창의 시작과 끝에 `/internal/metrics`에서 작업별 마지막 성공 시각을 읽어, 알림 전달 작업이 계속 도는지 함께 봤습니다.

### 2.2 instance 둘의 DB 연결 수

같은 DB에 붙은 API instance 둘을 띄우고 instance마다 조회 20개를 동시에 보내며 `pg_stat_activity`를 role과 application name별로
셌습니다. pool 상한은 6이고 신호를 듣는 연결은 1입니다. 잰 commit은 `86dc18b2`(PR #1341의 branch)입니다.

### 2.3 연결이 끊기기까지의 시간

두 instance에 같은 회원의 연결을 하나씩 열고 그 회원의 session을 모두 끝낸 뒤, 두 연결이 모두 끊긴 시각까지를 20번 쟀습니다. 신호를
놓쳐도 다시 확인해 끊는 주기를 60분으로 늘려 신호가 끊은 시간만 남겼습니다. PR #1356의 구현 중에 쟀습니다.

## 3. Baseline (`f81c3224`, 2026-12-21)

요청이 하나도 없는 API instance 하나가 10분 동안 DB를 3,660번 불렀습니다. 1초에 약 6번입니다. 이 가운데 채팅 전달 기록을 읽는 호출이
600번으로 1초에 한 번이었고, 보낼 기록은 내내 0건이었습니다.

## 4. 원인

1. 채팅 module이 화면이 닫혀 있는지와 무관하게 전달 작업과 `/chat` 연결 입구를 등록했습니다.
2. 전달 작업은 1초마다 DB 시각을 읽고(1번) 보낼 기록을 집습니다(1번). 기록이 없어도 두 번 부릅니다.
3. 연결 입구 하나마다 instance 사이 전달 adapter가 5초마다 살아 있다는 신호를 DB로 보냅니다.

## 5. 대안과 기각

| 대안                            | 판단 | 이유                                                                                           |
| ------------------------------- | ---- | ---------------------------------------------------------------------------------------------- |
| 환경 변수로 채팅 전달 작업만 끔 | 기각 | `/chat` 연결 입구와 그 신호가 남고, 운영 설정 하나가 기능이 닫혔는지를 따로 말하게 됩니다.     |
| 확인 주기를 늘림                | 기각 | 쓰지 않는 조회가 남고, 채팅을 열 때 다시 줄여야 합니다.                                        |
| 채팅 실시간 code를 지움         | 기각 | 채팅을 열 때 다시 만들어야 합니다.                                                             |
| code는 두고 등록만 풂           | 채택 | 조회와 연결 입구가 함께 없어지고, 여는 변경은 목록 하나와 module import, 경보 줄만 되돌립니다. |

알림 전달을 먼저 채팅에서 떼어야 이 선택이 가능했습니다(PR #1352). 그 전에는 채팅 입구를 풀면 알림 전달도 멈췄습니다.

## 6. 측정 결과

### 6.1 등록 해제 전후 DB 호출 수 (600초, instance 하나, 요청 없음)

| 종류                            | 전    | 후    | 차이   |
| ------------------------------- | ----- | ----- | ------ |
| 채팅 전달 기록 집기             | 600   | 0     | -600   |
| DB 시각 읽기                    | 1,250 | 650   | -600   |
| instance 사이 신호(`pg_notify`) | 360   | 240   | -120   |
| 인증 메일 발송 기록             | 1,200 | 1,200 | 0      |
| 알림 발송 기록                  | 30    | 30    | 0      |
| 나머지(상태 정리 작업 등)       | 220   | 220   | 0      |
| 합계                            | 3,660 | 2,340 | -1,320 |

합계는 36% 줄었습니다. 알림 전달 작업은 두 판 모두 10분 동안 30번 성공했고 마지막 성공 시각이 계속 갱신됐습니다. 후 판에는 채팅 전달
작업의 지표가 없습니다.

### 6.2 instance 둘의 DB 연결 수 (`86dc18b2`)

| 상태                    | instance 하나       | 둘 합계 | 한도 |
| ----------------------- | ------------------- | ------- | ---- |
| 켠 뒤 아무 일 없음      | pool 2 + 신호 1 = 3 | 6       | 16   |
| 조회 20개를 동시에 보냄 | pool 6 + 신호 1 = 7 | 14      | 16   |

신호 연결을 더하면서 pool 상한을 7에서 6으로 낮춰, instance 하나의 상한은 그대로 7입니다.

### 6.3 session이 끝난 뒤 연결이 끊기기까지 (20회, instance 둘)

| 재기 시작한 때        | 최소  | 중앙값 | 최대   |
| --------------------- | ----- | ------ | ------ |
| 끝내는 쓰기를 부른 때 | 5.5ms | 7.8ms  | 18.0ms |
| 그 쓰기가 돌아온 때   | 0.0ms | 1.3ms  | 4.4ms  |

수정 전에는 끊기지 않아 비교할 값이 없습니다. commit 시각은 두 때의 사이라 실제로 걸린 시간도 두 줄의 사이입니다.

### 회귀 보호

- 구조 test가 API 조립에 채팅 실시간 provider가 하나도 없고 알림 전달은 있는지 봅니다. 통합 test가 유효한 ticket으로 `/chat`에 연결하면
  거부되고 그 ticket이 쓰이지 않은 채 남는지 봅니다.
- 통합 test가 instance마다 신호 연결이 정확히 하나인지, 세션 종료·정지·재동의 대기 때 두 instance의 연결이 끊기는지 봅니다.

## 7. 한계와 재측정 조건

- 로컬 장비 하나에서 쟀고 다른 작업이 함께 돌았습니다. 호출 수는 timer가 정해 이 영향을 받지 않지만, 6.3의 시간은 운영 지연을 예측하지
  않습니다.
- 6.1은 요청이 없는 상태의 값입니다. 이용자가 있으면 전체에서 차지하는 몫은 더 작습니다. 줄어든 호출은 보낼 기록이 없는데 집으려는
  문장, DB 시각 읽기, 신호 보내기입니다. DB 시간이나 비용이 얼마나 주는지는 재지 않았습니다.
- 6.2는 표본을 떠서 본 최대값입니다. 운영 DB의 실제 연결 수는 재지 않았습니다.
- 6.2와 6.3은 임시 test로 재고 저장소에 남기지 않아 §2의 설명으로 다시 만들어야 합니다.
- 채팅이나 매칭을 여는 변경, 전달 작업의 주기, pool 상한, instance 수가 바뀌면 다시 잽니다.

## 8. Interview map

- 쓰지 않는 기능이 왜 DB를 불렀나: §4. 화면만 닫고 뒤의 작업은 그대로 등록했습니다.
- 왜 설정으로 끄지 않았나: §5의 첫 행.
- 채팅만 끄는 데 왜 앞 작업이 필요했나: §5의 마지막 문단.
- instance를 둘로 늘리면 DB 연결이 버티나: §6.2. 한도 16에 14까지 씁니다.
- 무엇이 아직 측정되지 않았나: §7.
