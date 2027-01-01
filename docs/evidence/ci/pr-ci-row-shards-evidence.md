# PR CI 행 shard evidence

> **Audience:** 사람 대상 portfolio·onboarding·engineering discussion. 규칙의 owner가 아닙니다. Job graph와 예산은
> [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md), 경로별 행은
> [CI surface ownership](../../development/ci/ci-surface-ownership.md)이 소유합니다.

2026-12-27에 회원 Web의 Storybook 화면 검사와 API 통합 test를 셋씩 나눠 별도 행으로 돌리고, 화면 검사 worker를 하나에서 둘로 바꾼
기록입니다([#1599](https://github.com/woohyun365/dormduri/issues/1599), [#1600](https://github.com/woohyun365/dormduri/pull/1600)).
CI 행은 14개에서 18개가 됐습니다. 1절부터 7절까지가 그 기록이고, 다음으로 긴 행 셋을 나눠 22개로 늘린 2026-12-31의 기록은 9절입니다.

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
- 다음 후보로 적었던 Cross-app e2e는 `Backoffice Web`, `Web`과 함께 나눴습니다(9절). 네 번 가운데 두 번은 `Backoffice Web`이 마지막이라, 이
  행만 나누면 wall이 그만큼 줄지 않을 수 있다고 봤습니다.
- 다시 잴 때: 모든 행을 돈 PR run의 wall 중앙값이 14분을 넘을 때, 화면 검사 행이나 API 통합 행이 마지막에 끝나기 시작할 때, 시간 표에
  없는 통합 test 파일이 늘어 shard 합이 벌어질 때, runner 사양이나 Playwright의 worker 동작이 바뀔 때입니다.

## 8. Interview evidence map

| 질문                                                | 근거 절 |
| --------------------------------------------------- | ------- |
| 어떤 문제를 어떤 수치로 확인했는가                  | §1, §3  |
| 원인을 어떻게 좁혔는가                              | §3, §4  |
| 왜 다른 방법을 쓰지 않았는가                        | §5      |
| 나눈 뒤에도 같은 test가 도는 것을 어떻게 확인했는가 | §2, §6  |
| 측정의 한계와 다시 측정할 조건은 무엇인가           | §7, §9  |
| 다음으로 긴 행 셋은 왜, 어떻게 나눴는가             | §9      |
| 기준을 넘긴 측정을 어떻게 다뤘는가                  | §9      |

## 9. 다음으로 긴 행 셋을 나눔(18행 → 22행)

2026-12-31에 앱 연결 e2e, 백오피스 Web의 story 검사, 회원 Web의 브라우저 검사를 새 행으로 나눈 기록입니다
([#1650](https://github.com/woohyun365/dormduri/issues/1650), [#1652](https://github.com/woohyun365/dormduri/pull/1652)). 측정 방법은
2절과 같고, 전 행 PR 표본의 job 이름 수만 18개로 바뀝니다.

### 문제와 baseline

2026-12-28T13:23Z~12-30T14:04Z에 만든, 18행이 모두 돌고 첫 실행에서 성공한 PR run 13개입니다.

| 신호                   | 중앙값        | p95             |
| ---------------------- | ------------- | --------------- |
| Wall                   | 14.1분        | 19.9분          |
| Job 분 올림 합         | 120분         | 127분           |
| `Browser · Web` job    | 596초         | 860초           |
| Cross-app e2e job      | 615초         | 778초           |
| Backoffice Web job     | 506초         | 625초           |
| API integration job 셋 | 483·477·385초 | 567·539·521초   |
| 회원 Web 화면 검사 셋  | 421·398·382초 | 540·621·1,101초 |
| Agent workflow job     | 389초         | 697초           |

마지막에 끝난 행은 `Web` 6번, `Cross-app e2e` 5번, 화면 검사 3/3과 Agent workflow가 한 번씩입니다.

### 원인

- 회원 Web 행은 브라우저 검사 하나(`ci:e2e`)가 PR 중앙값 418.0초입니다. 다음으로 긴 `ci:lint`부터는 1분이 안 됩니다. 이 검사는
  worker 하나로 200개를 차례로 돕니다. 12-28 18:46Z까지 시작한 run에서는 146~197초였고, 그 뒤로는 대부분 365초를 넘습니다.
- 앱 연결 e2e 행의 test 시간은 회원 흐름과 게시·운영 여정이 거의 반씩입니다(`dev` push run 24개의 중앙값으로 217초와 218초). 둘을 잇는 것은 한 schema 안에서 게시가 회원 test의 화면을
  바꾸는 순서뿐이라, schema가 따로인 runner 둘에서는 기다릴 까닭이 없습니다.
- 백오피스 Web 행은 story 검사가 PR 중앙값 245.0초로 가장 길고, 다음은 브라우저 검사 91.0초입니다.

### 대안과 기각

전 run의 실제 job 시간에서 행만 나눠 다시 더한 계산입니다(18행 PR 13개의 중앙값).

| 안                                                | Wall   | Job 분 | 판단                                     |
| ------------------------------------------------- | ------ | ------ | ---------------------------------------- |
| 그대로                                            | 14.1분 | 120    |                                          |
| 앱 연결 e2e만 둘로                                | 13.9분 | 123    | `Web` 행이 끝을 정해 거의 줄지 않음      |
| e2e 둘 + story 검사 행                            | 13.9분 | 125    | 위와 같음                                |
| 위 + 회원 Web 브라우저 검사 둘(고름)              | 11.8분 | 130    | 긴 행 셋이 함께 짧아져야 wall이 준다     |
| e2e 셋, story 둘, 브라우저 검사 셋, agent test 넷 | 11.7분 | 139    | 0.1분을 더 줄이는 데 job 분이 9 늘어난다 |

- Playwright `--shard`로 앱 연결 e2e를 나누기: project가 `dependencies` 사슬로 이어져 첫 shard가 90개를 모두 고르고 둘째 shard는
  0개를 고릅니다. 그래서 조각마다 project 목록을 두고 환경 변수로 고릅니다.
- 앱 연결 e2e를 셋으로 나누기: 가장 긴 조각이 401초에서 줄지 않습니다.
- `web` 행이 만든 production build를 브라우저 검사 행에 넘기기: 행마다 build 약 25초를 아끼지만 그 행을 기다려야 합니다.

### 같은 test가 도는지

| 대조                        | 나누지 않음             | 나눔                                   |
| --------------------------- | ----------------------- | -------------------------------------- |
| 앱 연결 e2e 목록            | 90개                    | 73 + 17 = 90개, 빠짐 0, 겹침 0         |
| 앱 연결 e2e 실행            | 90개 통과               | 73 + 17 = 90개 통과                    |
| 회원 Web 브라우저 검사 목록 | 200개                   | 100 + 100 = 200개, 빠짐 0, 겹침 0      |
| 회원 Web 브라우저 검사 실행 | 197개 통과, 3개 skip    | 99 + 98 = 197개 통과, 1 + 2 = 3개 skip |
| 백오피스 story 검사 실행    | 449개 통과              | 449개 통과                             |
| API 통합 실행(시간 표 갱신) | 312 + 317 + 324 = 953개 | 260 + 325 + 368 = 953개                |

실행 줄의 앞은 나누기 전 `dev` commit `9293e886`의 run
[52980673074](https://github.com/woohyun365/dormduri/actions/runs/52980673074), 뒤는 그 commit을 받은 이 변경의 run
[52982810465](https://github.com/woohyun365/dormduri/actions/runs/52982810465)입니다. 목록 대조는 조각 하나를 빼거나 두 번 주면 실패합니다.
그 뒤 받은 `dev`에서 회원 Web 브라우저 검사가 둘 늘어 지금 목록은 101 + 101 = 202개입니다. 앱 연결 e2e도 `entry-source.spec.ts`가 들어와
지금 목록은 79 + 17 = 96개입니다. 늘어난 여섯은 모두 회원 흐름이고, 그 가운데 mobile의 셋은 skip합니다.
아래 표본 세 run의 수도 저마다 합쳐 돈 `dev` commit의 run과 같습니다(첫째는
[52999932885](https://github.com/woohyun365/dormduri/actions/runs/52999932885), 둘째와 셋째는
[53004254720](https://github.com/woohyun365/dormduri/actions/runs/53004254720)). 둘째부터는 `dev`에 test가 늘어 story 검사는 453개, API
통합은 282 + 325 + 368 = 975개입니다. 표본 뒤에 새 test 파일을 넣어 시간 표를 한 번 더 고쳤고, 그 뒤의 나눔은 271 + 342 + 362 = 975개입니다.

### 모든 행을 돈 run

정한 기준은 모든 행이 성공한 run 세 번의 wall 중앙값이 13분 이하이고, 나눈 일곱 행이 저마다 원래 행의 중앙값보다 짧은 것입니다.

| run                                                                            | 결과                    | Wall    | Job 분 | 행의 최대 대기 | 마지막 행(job)             |
| ------------------------------------------------------------------------------ | ----------------------- | ------- | ------ | -------------- | -------------------------- |
| [52974265681](https://github.com/woohyun365/dormduri/actions/runs/52974265681) | 실패(Repository policy) | 657초   | 139    | 20초           | Agent workflow(553초)      |
| [52976194653](https://github.com/woohyun365/dormduri/actions/runs/52976194653) | 성공                    | 936초   | 151    | 124초          | Web storybook 1/3(653초)   |
| [52982810465](https://github.com/woohyun365/dormduri/actions/runs/52982810465) | 성공                    | 791초   | 133    | 145초          | API integration 1/3(560초) |
| [52984962415](https://github.com/woohyun365/dormduri/actions/runs/52984962415) | 실패(Web unit)          | 1,607초 | 145    | 916초          | Web storybook 1/3(655초)   |
| [53003015078](https://github.com/woohyun365/dormduri/actions/runs/53003015078) | 성공, 표본              | 711초   | 142    | 17초           | API integration 3/3(556초) |
| [53006297253](https://github.com/woohyun365/dormduri/actions/runs/53006297253) | 성공, 표본              | 684초   | 135    | 20초           | API integration 3/3(562초) |
| [53008992322](https://github.com/woohyun365/dormduri/actions/runs/53008992322) | 성공, 표본              | 872초   | 145    | 19초           | Agent workflow(766초)      |

- **표본 조건을 중간에 좁혔습니다.** 앞의 성공 두 번이 936초와 791초라 셋째와 상관없이 13분(780초)을 넘었습니다. 여러 PR의 CI가 함께
  돌아 행이 runner를 최대 124초와 145초 기다린 run입니다. 13분은 그대로 두고, 그 뒤에 시작한 run 가운데 모든 행이 성공하고 22행의
  runner 대기가 모두 30초 이하인 첫 셋으로 다시 재기로 했습니다. 조건을 정한 뒤 돌린 run은 셋이고 셋 모두 조건에 맞았습니다.
- 조건을 좁히지 않고 성공한 다섯 번을 모두 넣으면 wall 중앙값은 791초(13.2분)로 13분을 넘습니다. Job 분 중앙값은 똑같이 142입니다.
- 표본으로 정한 값을 적은 뒤의 run
  [53012400718](https://github.com/woohyun365/dormduri/actions/runs/53012400718)은 표본에 넣지 않았습니다. 모든 행이 성공했고 wall은
  784초, job 분은 143입니다. 행이 runner를 최대 167초 기다렸습니다. 통과 수는 합쳐 돈 `dev` commit의 run
  [53011017116](https://github.com/woohyun365/dormduri/actions/runs/53011017116)과 모두 같습니다.
- 첫 run의 실패는 이 변경이 더한 test가 library build가 없는 행에서 e2e test 파일을 읽으려다 멈춘 것이라 고쳤고, 넷째 run의 실패는 해가
  바뀌면 깨지는 회원 Web test로 이 변경과 관계가 없습니다.
- 대기는 job의 `started_at`과 `created_at` 차이입니다. 첫 표본에서는 행이 아닌 `CI summary` job이 49초를 기다렸고, 이 시간은 wall에
  들어 있습니다.
- Cache: Next build cache는 일곱 번 모두 가까운 key로 복원했습니다. 앞의 여섯 run은 pnpm store를 정확한 key로 복원했습니다. 마지막 표본은 정확한 key가 없어 pnpm store를 가까운 key로 복원했고
  TypeScript build info는 복원하지 못했습니다.

| 신호                   | 전(13 run 중앙값) | 후(표본 세 번 중앙값)                         |
| ---------------------- | ----------------- | --------------------------------------------- |
| Wall                   | 14.1분            | 11.9분(711초)                                 |
| Job 분 올림 합         | 120분             | 142분                                         |
| 회원 Web job           | 596초             | `Static · Web` 177초, 브라우저 검사 387·386초 |
| Cross-app e2e job      | 615초             | 회원 흐름 455초, 게시·운영 412초              |
| Backoffice Web job     | 506초             | 나머지 271초, story 검사 323초                |
| API integration job    | 483·477·385초     | 392·463·556초                                 |
| 회원 Web 화면 검사 job | 421·398·382초     | 538·416·384초                                 |
| Agent workflow job     | 389초             | 373초                                         |

나눈 일곱 행은 세 번 모두 원래 행의 중앙값보다 짧고, 위 일곱 run 어디에서도 마지막이 아닙니다. 표본에서 끝을 정한 행은 나누지 않은 API 통합
3/3과 Agent workflow입니다. 표본은 API 통합 시간 표를 마지막으로 고치기 전의 나눔으로 돌았습니다. 고친 뒤에 돈 run
[53012400718](https://github.com/woohyun365/dormduri/actions/runs/53012400718)에서는 API 통합 셋이 400·530·403초이고, 마지막 행은 회원 Web
화면 검사 1/3(643초)입니다.

같은 날(2026-12-31T11:00Z 뒤) 나누기 전 18행으로 성공한 run 18개는 wall 중앙값 16.9분, job 분 중앙값 128입니다. 그 가운데 행의 대기가 30초
이하인 8개의 wall 중앙값은 15.2분(909.5초)입니다.

### 기다리는 시간 목표를 16분으로

여러 영역을 돈 PR의 p95 목표는 8분이었습니다. 행을 나눈 뒤에도 8분은 나오지 않아, 2027-01-01에 저장소 소유자가 이 목표만 16분으로
바꿨습니다. 그때의 실측에 맞춰, CI가 더 느려지면 드러나게 한 값입니다. 다른 분류의 목표와 job 분 156은 그대로입니다.

실측은 #1652의 PR에서 나눈 행을 모두 돈 run 열입니다. 실패한 채 끝난 둘과 취소된 하나는 뺐습니다. 첫 실행의 wall은 662초에서 936초까지이고
열 번 모두 8분을 넘고 16분 안입니다. 여섯은 위에 적은 성공한 run이고, 나머지 넷은 아래입니다.

| run                                                                            | 첫 실행                    | Wall  |
| ------------------------------------------------------------------------------ | -------------------------- | ----- |
| [53014677762](https://github.com/woohyun365/dormduri/actions/runs/53014677762) | `Static · Web unit`만 실패 | 840초 |
| [53019431675](https://github.com/woohyun365/dormduri/actions/runs/53019431675) | `Static · Web unit`만 실패 | 821초 |
| [53054917254](https://github.com/woohyun365/dormduri/actions/runs/53054917254) | 성공                       | 662초 |
| [53059207893](https://github.com/woohyun365/dormduri/actions/runs/53059207893) | 성공                       | 831초 |

위 두 run은 실패한 그 행만 다시 돌아 성공했습니다.

### 한계와 재측정 조건

- 후 표본은 한 commit을 다른 PR의 CI가 적은 때에 세 번 돌린 것입니다. 여러 PR이 함께 도는 때의 wall은 이보다 깁니다. 위 표에서 행이
  1분 넘게 기다린 run은 791초, 936초, 1,607초입니다. 행이 넷 늘어 한 PR이 쓰는 runner도 넷 늘었으므로, PR이 겹칠 때의 대기가 이 변경으로
  길어졌는지는 이 표본으로 알 수 없습니다.
- Job 분은 계산한 130보다 많은 142입니다. 전 표본과 날짜가 다르고, 같은 날 나누기 전의 중앙값도 120이 아니라 128입니다. 지금 저장소는
  public이라 표준 hosted runner가 무료지만, private으로 바꾸면 비용이 됩니다.
- 위 표의 회원 흐름 455초에는 표본 뒤에 들어온 `entry-source.spec.ts`가 없습니다. 이 spec을 더한 PR이 나누기 전 행으로 돈 run
  [53051632167](https://github.com/woohyun365/dormduri/actions/runs/53051632167)에서 그 test 셋은 3.0초, 59.5초, 6.6초였습니다. 합은 계산으로
  약 69초이고, 회원 흐름 행이 그만큼 길어집니다.
- 같은 행도 run마다 크게 다릅니다. Agent workflow 행은 표본 세 번에서 255초, 373초, 766초입니다.
- 다음 후보는 Agent workflow 행을 나누는 것입니다. 표본 하나의 끝을 정했고 나누기 전 표본에서도 한 번 마지막이었습니다.
- 다시 잴 때: 모든 행을 돈 PR run의 wall 중앙값이 14분을 넘을 때, job 분 중앙값이 156분을 넘을 때, 나눈 일곱 행 가운데 하나가 자주
  마지막에 끝날 때, 앱 연결 e2e의 project나 조각이 바뀔 때입니다.
