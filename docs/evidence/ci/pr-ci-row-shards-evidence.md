# PR CI 행 shard evidence

> **Audience:** 사람 대상 portfolio·onboarding·engineering discussion. 규칙의 owner가 아닙니다. Job graph와 예산은
> [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md), 경로별 행은
> [CI surface ownership](../../development/ci/ci-surface-ownership.md)이 소유합니다.

2026-12-27에 회원 Web의 Storybook 화면 검사와 API 통합 test를 셋씩 나눠 별도 행으로 돌리고, 화면 검사 worker를 하나에서 둘로 바꾼
기록입니다([#1599](https://github.com/woohyun365/dormduri/issues/1599), [#1600](https://github.com/woohyun365/dormduri/pull/1600)).
CI 행은 14개에서 18개가 됐습니다.

## 1. 문제와 관측

- 2026-12-25(UTC)부터 12-27까지 14행을 모두 돈 성공 PR run 37개의 wall 중앙값은 24.1분(p95 29.0분)이고, 37개 모두 `Browser · Web`
  행이 마지막에 끝났습니다.
- 그 행의 job은 중앙값 1,287초이고, 대부분이 화면 검사(`ci:storybook:visual`)입니다. 화면 검사는 같은 기간 `web` 행 136개에서 중앙값
  964초(p95 1,250초)였습니다.
- 다음으로 긴 행은 API integration 2/2(중앙값 601초), Cross-app e2e(557초), API integration 1/2(534초)입니다. 화면 검사만
  나누면 API 통합 행이 가장 자주 끝을 정한다고 계산됩니다(5절).
- 화면 검사는 story가 늘 때마다 길어집니다. 2026-12-27 하루에 1,470개에서 1,498개가 됐습니다.

## 2. 측정 방법과 재현 명령

| 신호                 | 방법                                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wall                 | `gh api repos/woohyun365/dormduri/actions/runs/<run>/attempts/<n>`의 `run_started_at`부터 `.../attempts/<n>/jobs`의 마지막 `completed_at`까지                                                                             |
| 행별 초, job 분      | 같은 jobs 응답의 `started_at`·`completed_at` 차이. Job 분은 건너뛴 job을 뺀 모든 job(plan, Lifecycle gate, CI summary 포함)을 저마다 분으로 올린 합                                                                       |
| 전 행 PR 표본        | `ci.yml`의 `pull_request` run 가운데 첫 실행이 성공했고 이름이 `<profile> · <행>`인 성공 job이 14개인 run                                                                                                                 |
| 화면 검사 초·test 수 | `gh run view --job <id> --log`에서 `NX   Running target ci:storybook:visual`(나눈 뒤 `:shard`)부터 성공 줄까지, Playwright의 `Running <n> tests using <m> workers`·`<n> passed`·`<n> skipped`·`<n> flaky`·`(retry #n)` 줄 |
| API 통합 test 수     | 같은 log의 Vitest `Test Files`·`Tests` 줄                                                                                                                                                                                 |
| Cache 상태           | 같은 log의 `Cache hit for`·`Cache hit for restore-key`·`Cache not found for input keys` 줄                                                                                                                                |
| 빠짐·겹침            | 화면 검사는 `playwright test -c playwright.storybook.config.ts --list --shard=<k>/3` 셋과 나누지 않은 목록, API는 `IntegrationShardSequencer`가 shard마다 고른 파일과 전체 파일                                           |
| API shard 합         | `integration-shard-durations.json`의 파일별 초에 파일마다 1초를 더한 합                                                                                                                                                   |

## 3. Baseline

2026-12-25T01:01Z~12-27T13:34Z에 만든 전 행 PR run 37개:

| 신호                        | 중앙값    | p95       |
| --------------------------- | --------- | --------- |
| Wall                        | 24.1분    | 29.0분    |
| Job 분 올림 합              | 101분     | 116분     |
| `Browser · Web` job         | 1,287초   | 1,618초   |
| API integration 1/2·2/2 job | 534·601초 | 722·730초 |
| Cross-app e2e job           | 557초     | 674초     |
| Backoffice Web job          | 509초     | 625초     |
| Agent workflow job          | 415초     | 683초     |

마지막에 끝난 행은 37개 모두 `Browser · Web`입니다.

## 4. 원인

- 화면 검사는 worker 하나로 모든 story를 desktop과 mobile에서 차례로 돌았습니다. Worker를 하나로 둔 까닭은 그 설정을 처음 넣은
  `14f4c0ac`에도 문서에도 없고, 백오피스 Web의 같은 검사는 이미 둘로 돌고 있었습니다.
- API 통합 test의 시간 표가 낡았습니다. 표에는 33파일만 있고 통합 test는 87파일이라, 54파일은 실행 시간을 보지 않는 경로 hash로
  나뉘었습니다.

## 5. 대안과 기각

- Worker만 둘로 늘리고 나누지 않기: 화면 검사가 1.5배 빨라진다고 놓은 계산에서도 회원 Web 행이 든 PR의 wall 중앙값이 17.8분이고
  여전히 `web` 행이 끝을 정합니다.
- 화면 검사만 셋으로 나누기: 같은 계산에서 13.1분이고 API 통합 행이 가장 자주 끝을 정합니다. API도 셋으로 나누면 12.3분입니다.
- 더 잘게 나누기: 화면 검사만 넷으로 나눠도 셋과 같은 13.1분이고, 화면 셋에 API 통합을 넷으로 나눠도 12.3분 그대로입니다. Job 분만 2분씩
  늡니다.
- 화면 검사 행이 `web` 행의 Storybook build를 artifact로 받기: build는 17초이고, 화면 검사 행이 `web` 행을 기다리게 됩니다. 행마다 다시
  build합니다.
- Cross-app e2e를 둘로 나누기: 다음 후보로 남겼습니다(7절).

## 6. 결과

### 같은 test가 도는지

| 대조                      | 나누지 않음                 | 나눔                                      |
| ------------------------- | --------------------------- | ----------------------------------------- |
| 화면 검사 목록            | 1,498개                     | 500 + 499 + 499 = 1,498개, 빠짐 0, 겹침 0 |
| 화면 검사 실행(통과·skip) | 1,491개 통과, 7개 skip      | 500 + 492 + 499 = 1,491개 통과, 7개 skip  |
| API 통합 파일 목록        | 87개                        | 27 + 29 + 31 = 87개, 빠짐 0, 겹침 0       |
| API 통합 실행             | 둘로 나눠 422 + 466 = 888개 | 283 + 297 + 308 = 888개                   |
| API shard 합(시간 표)     | 둘로 554.8초·552.8초        | 369.2초·368.7초·369.7초                   |

실행 줄은 같은 commit에서 나누지 않은 행과 나눈 행을 함께 돌린 측정 run
[52122423032](https://github.com/woohyun365/dormduri/actions/runs/52122423032)의 값입니다. 목록 대조는 shard 하나를 일부러 빼면
화면 검사 499개, API 31개가 빠졌다고 실패합니다.

### 화면 검사 worker

같은 run에서 화면 검사 행만 worker 1과 2로 세 번씩 돌렸습니다. 값은 화면 검사 task의 초입니다.

| 번  | Worker 1, shard 1·2·3 | 가장 느린 shard | Worker 2, shard 1·2·3 | 가장 느린 shard |
| --- | --------------------- | --------------- | --------------------- | --------------- |
| 1   | 283.6 · 304.5 · 455.6 | 455.6           | 333.7 · 233.6 · 344.2 | 344.2           |
| 2   | 452.9 · 354.2 · 366.6 | 452.9           | 340.0 · 325.5 · 317.7 | 340.0           |
| 3   | 442.8 · 446.5 · 428.5 | 446.5           | 226.0 · 340.0 · 268.5 | 340.0           |

여섯 번 모두 통과 1,491개, skip 7개이고 flaky와 재시도는 0입니다. 가장 느린 shard는 세 번 모두 worker 2가 짧아 둘로 바꿨습니다.

### 모든 행을 돈 run

나눈 구성(worker 2)의 같은 commit을 네 번 돌렸습니다(run
[52126266950](https://github.com/woohyun365/dormduri/actions/runs/52126266950)). 끝난 때는 run 시작부터의 초입니다.

| 실행 | 결과 | Wall  | Job 분 | 마지막 행      | 가장 늦은 화면 검사 행 | 가장 늦은 API 통합 행 | Cross-app e2e | Backoffice Web |
| ---- | ---- | ----- | ------ | -------------- | ---------------------- | --------------------- | ------------- | -------------- |
| 1    | 성공 | 669초 | 114    | Cross-app e2e  | 525초                  | 637초                 | 642초         | 611초          |
| 2    | 성공 | 688초 | 112    | Backoffice Web | 479초                  | 591초                 | 587초         | 646초          |
| 3    | 실패 | 802초 | 118    | Cross-app e2e  | 518초                  | 672초                 | 776초         | 632초          |
| 4    | 성공 | 823초 | 117    | Backoffice Web | 460초                  | 508초                 | 742초         | 800초          |

네 번 모두 화면 검사 1,491개와 API 통합 888개가 통과했고 화면 검사의 flaky와 재시도는 0입니다. Cache 조건은 네 번이
같습니다. pnpm store는 그 cache를 쓰는 17행 모두에서 정확한 key로 맞았고, `web` 행의 Next build cache와 TypeScript build info는 정확한
key가 없어 네 번 모두 같은 가까운 key(restore key)로 복원됐습니다.

세 번째 실행은 `Browser · Cross-app e2e` 행에서 `e2e/ops/notices.spec.ts`의 test 하나가 응답 본문을 읽다가 실패했습니다
(`Network.getResponseBody`). 이 변경은 그 test와 행을 고치지 않습니다. 아래 중앙값은 성공한 세 번의 값이고, 네 번을 모두 넣으면
wall 12.4분, job 분 115.5입니다.

| 신호                | 전(37 run 중앙값) | 후(성공 세 번 중앙값) |
| ------------------- | ----------------- | --------------------- |
| Wall                | 24.1분            | 11.5분(688초)         |
| Job 분 올림 합      | 101분             | 114분                 |
| `Browser · Web` job | 1,287초           | 316초                 |
| 화면 검사 행 job    | 없음              | 397·386·305초         |
| API integration job | 534·601초         | 479·515·459초         |
| Cross-app e2e job   | 557초             | 527초                 |
| Backoffice Web job  | 509초             | 577초                 |
| Agent workflow job  | 415초             | 466초                 |

화면 검사 행은 네 번 모두 `Cross-app e2e`보다 먼저 끝났습니다. API 통합 행은 세 번은 먼저, 두 번째 실행에서는 4초 늦게 끝났습니다.
이제 끝을 정하는 행은 `Cross-app e2e`와 `Backoffice Web`입니다(두 번씩).

측정 뒤 `dev`를 받고 문서를 더한 commit의 run
([52134703457](https://github.com/woohyun365/dormduri/actions/runs/52134703457))도 성공했습니다. Wall 735초, job 분 116이고 화면 검사 행과 API
통합 행이 모두 `Cross-app e2e`보다 먼저 끝났습니다. 다른 commit이라 위 중앙값에는 넣지 않았습니다.

## 7. 한계와 재측정 조건

- 후 표본은 한 commit을 네 번 돌린 것이고 전 표본은 여러 PR의 run 37개입니다. 바꾸지 않은 행도 전후가 다르므로 차이 모두를 이 변경의
  효과로 읽지 않습니다. 같은 commit에서 견준 것은 위의 test 수와 worker 비교입니다.
- Hosted runner마다 속도가 다릅니다. 같은 API integration 2/3 행의 job이 네 번에서 330초부터 556초까지였습니다.
- Job 분은 101분에서 114분으로 늘었습니다. 지금 저장소는 public이라 표준 hosted runner가 무료지만, private으로 바꾸면 비용이 됩니다.
- 다음 후보는 Cross-app e2e를 둘로 나누는 것입니다. 회원 앱과 백오피스를 잇는 test가 나뉘어도 서로의 데이터를 건드리지 않는지 먼저
  확인해야 합니다. 네 번 가운데 두 번은 `Backoffice Web`이 마지막이라, 이 행만 나누면 wall이 그만큼 줄지 않을 수 있습니다.
- 다시 잴 때: 모든 행을 돈 PR run의 wall 중앙값이 14분을 넘을 때, 화면 검사 행이나 API 통합 행이 마지막에 끝나기 시작할 때, 시간 표에
  없는 통합 test 파일이 늘어 shard 합이 벌어질 때, runner 사양이나 Playwright의 worker 동작이 바뀔 때입니다.

## 8. Interview evidence map

| 질문                                                | 근거 절 |
| --------------------------------------------------- | ------- |
| 어떤 문제를 어떤 수치로 확인했는가                  | §1, §3  |
| 원인을 어떻게 좁혔는가                              | §3, §4  |
| 왜 다른 방법을 쓰지 않았는가                        | §5      |
| 나눈 뒤에도 같은 test가 도는 것을 어떻게 확인했는가 | §2, §6  |
| 측정의 한계와 다시 측정할 조건은 무엇인가           | §7      |
