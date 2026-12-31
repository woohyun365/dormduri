# @repo/product-metrics-contract

제품 분석 domain의 contract library(`type:contract`, `scope:product-metrics`)입니다. 무엇을 세는지(`metrics.ts`), 경로·첫 화면·홍보 링크
이름표의 닫힌 목록과 가입 경로 header·cookie 이름(`entry-source.ts`), 신호의 요청·답(`signal.ts`), 한 주의 경계(`week.ts`), 비율을 보일
기준(`rate.ts`), 백오피스의 보고서(`report.ts`)와 홍보 링크(`promotion-link.ts`)를 담습니다. library 이름·type·tag는 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 세는 규칙의 원본은
[운영 관측 정책](../../../docs/policies/operational-observability.md)입니다.

사용자 API(`apps/api/src/engagement/product-metrics`)가 이 목록대로 세고 굳힙니다. 사용자 Web은 신호와 가입
경로를 이 모양으로 보냅니다. 백오피스 API(`apps/backoffice-api/src/engagement/product-metrics`)가 보고서와 홍보 링크를 이 모양으로
답하고 백오피스 Web이 보입니다.

## 공개 surface

- `@repo/product-metrics-contract` 하나(`src/index.ts`)만 export합니다. 하위 경로 export는 없습니다.
- 지표마다 뜻, 한 번 세는 때, 기간, 세는 곳, 나누는 축, 끝난 날이 `PRODUCT_METRICS` 한 곳에 있습니다. 게시한 처리방침이 같은 내용을
  적으므로, 뜻이나 나누는 축을 바꾸면 처리방침도 함께 바꿉니다. 뜻이 달라진 지표는 이름을 새로 짓고, 그만 세는 지표는 줄을 지우지 않고
  `endedOn`을 적습니다. test가 이 표를 고정합니다.
- 합계 한 줄은 축 하나로만 나눕니다. 둘을 함께 나누면 칸이 작아져 누구인지 짐작하기 쉬워집니다.
- 신호의 경로는 두 모양 가운데 하나입니다. 이미 정해진 경로(`channel`·`linkId`)이거나, 서비스가 등록한 링크와 견줄 이름표(`tags`)입니다.
  글자 규칙 밖의 이름표와 목록 밖의 값은 거절합니다. referrer 주소와 광고 click 값을 담는 칸은 없습니다.
- 신호의 답이 `counted: false`면 `reason`이 세지 않는 때(`NOT_COUNTING`)인지 실패(`FAILED`)인지 알립니다.
- 가입 경로 header는 `formatSignupSource`로 쓰고 `parseSignupSource`로 읽습니다. 읽지 못한 값은 모두 '알 수 없음'이라 가입을 막지 않습니다.
- `productMetricRate`는 분모가 10보다 작거나 분자가 분모보다 크면 null을 냅니다. 그때 화면은 수만 보입니다. 보고서 응답에는 비율이 없습니다.
- 보고서의 null은 세지 않은 기간이고 0과 다릅니다. 기간의 합과 홍보 링크의 수는 방문과 가입을 모두 센 날만 더하고, 뺀 날수가 `daysNotCounted`입니다.
- `PRODUCT_METRICS_POLICY_ROWS`는 처리방침 보유기간 표의 행 이름입니다. 시행 중인 판에 두 행이 모두 있어야 사용자 API가 셉니다.

## 의존 규칙

- dependency는 `zod`와 `@repo/profile-contract`(캠퍼스 이름)뿐입니다. `@repo/shared`를 import하지 않습니다(src·test 모두).
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록과 browser·Node 전역·동적 import 금지를 두고,
  `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다. 규칙의 원본은
  [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가 막습니다.

## 명령

- build: `pnpm --dir packages/product-metrics/contract build`(tsc로 `dist`, `exports`가 `dist`를 가리킴). root `pnpm shared:build`, 사용자 Web과 두 API,
  cross-app e2e의 `ci:prepare`가 build합니다.
- test: `pnpm --dir packages/product-metrics/contract test`(build 뒤 Vitest). contract spec은 `test/contracts/`, 경계·export spec은
  `test/architecture/`에 있고 package 이름(build된 `dist`)으로 import합니다.
- lint·typecheck: `pnpm --dir packages/product-metrics/contract lint`, `pnpm --dir packages/product-metrics/contract typecheck:test`. CI는
  `shared` 행이 돌립니다.
