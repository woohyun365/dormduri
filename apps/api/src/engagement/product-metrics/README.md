# Product metrics API module architecture

이 문서는 `apps/api/src/engagement/product-metrics`의 server-side boundary map이다. 방문, 가입, 계속 이용하는 회원, 탈퇴·신고·차단의 수를
합계로만 센다. 세는 규칙의 원본은 [operational-observability.md OO-R6](../../../../../docs/policies/operational-observability.md)이고, 지표와
나누는 값의 목록은 [`@repo/product-metrics-contract`](../../../../../packages/product-metrics/contract/README.md)의 `PRODUCT_METRICS`가 소유한다.

## Public boundary

- `ProductMetricsModule`: app module이 import한다. 한 주를 굳히는 `CloseProductMetricPeriodsCommand`만 export하고 lifecycle의 `productMetricPeriods`
  작업이 부른다.
- `EntrySignalController`(`POST /api/entry/signals`, 공개): 로그인하지 않은 browser의 신호를 Web BFF가 넘긴다. 답은 셌는지와, 셌으면 센 날과 정해진
  경로, 세지 않았으면 세지 않는 때(`NOT_COUNTING`)인지 실패(`FAILED`)인지다.
- `ports/metric-sources.port.ts`·`ports/metric-source-ports.module.ts`: 위 context가 구현하는 원천 port 셋. 받은 신고와 새 차단은 safety가, 시즌
  묶음은 season-participants가 등록한다. 하나라도 등록되지 않으면 API가 시작하지 않는다.
- `PRODUCT_METRICS_DISPOSAL_TASKS`(`retention/`): provider가 아닌 상수라 lifecycle이 import한다.

## Directory responsibilities

- `collection/`: 지금 세도 되는지 답한다. 시행 중인 처리방침의 보유기간 표에 두 행이 있어야 세고, 그 판이 이어진 첫 시행일보다 앞은 세지 않는다. 판정은
  compliance/legal의 순수 함수(`policyRowsSince`)가 한다. 답은 1분 동안 기억하되 한국 시간 자정을 넘기지 않고, 읽지 못한 답은 기억하지 않는다.
- `signals/`: 신호 하나를 문장 하나로 그날 합계에 더한다(`addEntrySignal.sql`). 홍보 링크는 id나 이름표로 찾고, 찾으면 링크의 경로가 이긴다.
  형식이 틀렸거나 한도에 걸려 controller에 닿지 못한 신호는 `refused-entry-signal.middleware.ts`가 답의 상태 code를 보고 counter에만 센다.
- `signup-source/`: 가입이 commit된 뒤 회원의 가입 경로를 남기고 탈퇴 transaction에서 지우는 구현을 account-lifecycle의 port에 등록한다.
- `closing/`: 끝난 하루와 한 주를 한 번 센다. 어느 기간을 셀지(`closing-plan.policy.ts`)와 행을 만드는 법, 따라갈 가입 주(`metric-rows.policy.ts`)는
  DB를 모르는 순수 함수이고, 읽고 쓰는 것은 command가 맡는다.
- `retention/`: 3년이 지난 합계와 기간 행, 1년이 지났거나 탈퇴한 회원에게 남은 가입 경로를 지우는 파기 작업 둘(DR-R29, DR-R30).
- `observability/`: 신호와 가입 경로를 셌는지, 세지 않는 때인지, 실패했는지의 counter. 신호는 거절(`refused`)과 한도(`limited`)도 나눈다.
  무엇을 셌는지는 label에 넣지 않는다.

## Hard rules

- 기간 행(`ProductMetricPeriod`)이 있어야 0이다. 행이 없으면 세지 않은 기간이다. 합계가 0이면 합계 행은 만들지 않는다.
- 방문 하루의 기간 행은 그날 도는 작업만 만든다. 방문은 뒤에 다시 셀 수 없어 지난 날의 행을 만들지 않는다.
- DB에서 세는 기간은 끝나고 1시간 뒤에 센다. 기간 행과 합계를 Read Committed transaction 하나에 쓰고 기간 행을 먼저 쓴다. 행이 이미 있으면 아무것도 쓰지
  않으므로, 겹쳐 돌거나 뒤에 회원이 탈퇴해도 값이 바뀌지 않는다. 읽기는 그 transaction 밖에서 한다.
- 빠진 기간은 최근 12주 안에서만 채운다. 접속 기록이 90일 남기 때문이다.
- 가입한 주 묶음의 처음 인원은 그 주 7일의 굳힌 가입 수 합이다. 하루라도 세지 않았으면 그 주는 따라가지 않는다. 시즌 묶음의 처음 인원은 세기
  시작한 날부터 그 주까지 등록한 회원이라 주마다 다를 수 있다. 그날보다 앞에 등록한 회원은 넣지 않는다.
- 세는 회원은 `user/members/activity`가 정한다. 점검 계정과 통계에서 뺀 회원(`UserAccount.uncountedAt`)은 어느 수에도 들지 않는다.
- 합계 한 줄은 축 하나로만 나눈다. 회원 id, 학교 이메일, 닉네임, 성별, 생활 습관을 합계나 label에 넣지 않는다.
- 세지 못해도 신호의 답은 200과 `counted: false`이고 가입과 탈퇴의 답은 그대로다. log에는 오류 이름만 적고 받은 값을 적지 않는다.
- 합계를 읽는 것은 백오피스 API다. 이 module에 읽는 route를 두지 않는다.

## 지표를 더할 때

1. contract의 `PRODUCT_METRICS`에 줄을 더한다. DB에서 세는 지표는 `closing/`에 읽기를 더할 때까지 compile되지 않는다.
2. 위 context의 기록을 세면 `ports/`에 원천을 더하고 그 context가 구현을 등록한다. 표는 지표 이름을 글자로 담으므로 migration이 없다.
3. 처리방침이 세는 수와 나누는 값을 적으므로, 목록이 바뀌면 처리방침을 먼저 고친다.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts src/engagement/product-metrics src/user/members/activity
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/engagement/product-metrics
```
