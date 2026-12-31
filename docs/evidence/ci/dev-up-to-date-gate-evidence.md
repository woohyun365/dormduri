# `dev` up-to-date gate evidence

> **Audience:** 사람 대상 portfolio·onboarding·engineering discussion. 규칙의 owner가 아닙니다. 기대 설정과 현재값은
> [Remote repository settings](../../development/github/remote-repository-settings.md), 결정은
> [Monorepo CI architecture의 Branch protection 적용](../../architecture/platform/monorepo-ci.md#branch-protection-적용)이
> 소유합니다.

`dev-integration-gate` ruleset의 "Require branches to be up to date before merging"(strict)를 2026-11-01에 켠 결정의 기록입니다
([#713](https://github.com/woohyun365/dormduri/issues/713)). 2026-12-27에는 이 요구를 껐고, 그 결정과 끈 뒤의 관측은
[9절](#9-끈-결정2026-12-27)에 있습니다. 1~8절은 켤 때의 상태와 판단입니다. 켤 때의 측정 구간은 Renovate 자동 merge
설정(#733)을 기본 branch `main`에 올린 승격 PR #737의 merge(2026-10-29T12:42:09Z)부터 #784의 merge(2026-10-31T15:25:37Z, `dcfa5d9c`)까지 약 2.1일입니다.

## 1. 문제와 관측

- 켤 때 CI workflow는 `pull_request`와 `main` push에서만 돌았고 `dev` merge push에는 CI가 없었습니다. `dev` push에서 모든 행을 도는
  CI는 2026-12-05에 생겼습니다([#1114](https://github.com/woohyun365/dormduri/pull/1114)).
- `dev-integration-gate`는 `CI summary`를 요구했지만 strict가 꺼져 있어, PR head가 최신 `dev`보다 뒤처져도 merge할 수
  있었습니다. 그러면 squash merge가 만드는 `dev` tree(최신 `dev`와 PR 변경의 조합)는 어떤 CI도 검사하지 않은 상태로
  `dev`에 들어갑니다.
- 그 승격 뒤 Renovate가 security·patch·minor·digest PR을 스스로 merge하면서 `dev`가 자주 움직였습니다(3절).
- 그동안은 사람이 merge 직전에 PR CI가 검사한 `dev`와 지금 `origin/dev`를 비교하는 수동 절차로 막았습니다. GitHub가
  강제하지 않아 그 절차를 모르는 PR이나 실수를 막지 못합니다.

## 2. 측정 방법과 재현 명령

| 신호                  | 방법                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev` 이동            | `gh pr list --repo woohyun365/dormduri --base dev --state merged --search "merged:2026-10-29T12:45:00Z..2026-10-31T15:26:00Z" --limit 100 --json number,author,mergedAt`. Author가 `app/renovate`인 PR은 사람이 merge했어도 bot PR로 셉니다                                                                                                                                                                |
| 사람 PR의 재검사      | 위 목록의 사람 PR마다 `gh run list --workflow ci.yml --event pull_request --branch <head branch> --json headSha`로 CI가 돈 서로 다른 head SHA를 찾습니다. 첫 head 뒤의 head마다 `dev`를 받은 것인지(PR commit 목록의 `dev` merge commit, rebase로 바뀐 base, Update branch 기록)와 #713 관측 댓글(merge 직전 수동 확인 기록)로 원인을 확인하고, `dev`를 받은 head만 셉니다. 리뷰 수정 push는 세지 않습니다 |
| 뒤처진 채 merge한 PR  | merge 직전 수동 절차의 확인 기록(#713 댓글)                                                                                                                                                                                                                                                                                                                                                                |
| 전체 PR CI 한 번 비용 | Historical full PR p50의 분 올림 합 28분([Monorepo CI baseline](./monorepo-ci-baseline.md))                                                                                                                                                                                                                                                                                                                |

## 3. Baseline

KST 날짜별 `dev` 이동:

| 날짜(KST)    | bot PR | 사람 PR |  합 |
| ------------ | -----: | ------: | --: |
| 2026-10-29   |      5 |       0 |   5 |
| 2026-10-30   |     12 |       6 |  18 |
| 2026-10-31   |      4 |       4 |   8 |
| 2026-11-01   |      2 |       1 |   3 |
| 합(약 2.1일) |     23 |      11 |  34 |

사람 PR이 merge 전에 `dev`를 다시 받은 횟수:

| PR   | 다시 받음 | 원인                                                                              |
| ---- | --------: | --------------------------------------------------------------------------------- |
| #749 |         1 | CI 중 bot merge                                                                   |
| #754 |         1 | PR을 연 지 24초 뒤 bot merge로 `pnpm-lock.yaml` 충돌                              |
| #765 |         1 | `dev` merge commit 1개                                                            |
| #780 |         1 | 리뷰 뒤 bot merge로 `pnpm-lock.yaml` 충돌                                         |
| #784 |         2 | CI 시작 35초 뒤와 다음 CI 시작 38초 뒤 bot merge(#751, #782), Update branch 두 번 |

나머지 사람 PR 여섯(#760·#766·#769·#772·#774·#783)은 다시 받지 않았습니다. 사람 PR 11개 가운데 5개가 `dev`를 다시 받아 CI가
6번 더 돌았고, 수동 절차를 지켜 뒤처진 채 merge한 사람 PR은 0개입니다. 그 승격 전(2026-10-20~29)에는 사람 PR 24개 가운데 1개
(#691)가 뒤처진 채 merge됐습니다.

## 4. 원인

- Strict가 꺼진 required status check는 PR head의 check 결과만 봅니다. Merge 시점의 base와 PR을 합친 tree는 검사 대상이
  아닙니다.
- Renovate 자동 merge는 bot PR이 최신이고 green이면 바로 merge합니다. 사람 PR의 CI 한 번(wall 약 6분) 사이에 bot merge가
  들어올 가능성이 큽니다.
- Merge queue는 개인 계정 소유 저장소에서 쓸 수 없습니다.

## 5. 대안과 기각

| 대안                   | 막는 시점     | 비용                                                                                     | 판정                   |
| ---------------------- | ------------- | ---------------------------------------------------------------------------------------- | ---------------------- |
| `dev` strict           | merge 전      | 뒤처진 PR마다 Update branch와 CI 한 번. 사람 PR은 수동 절차와 같은 수(11개 중 5개, +6번) | 채택(Owner 2026-11-01) |
| `dev` push CI          | merge 뒤 감지 | `dev`가 움직일 때마다 전체 CI(34번 ÷ 2.1일, 하루 약 16번)                                | 기각                   |
| strict와 push CI 둘 다 | merge 전·뒤   | 두 비용의 합                                                                             | 기각(비용)             |
| 수동 절차 유지         | 지킬 때만     | 사람 확인                                                                                | 기각(강제되지 않음)    |
| Merge queue            | merge 전      | —                                                                                        | 쓸 수 없음(개인 계정)  |

Bot PR은 막히지 않습니다. Renovate의 `rebaseWhen=auto`는 자동 merge PR이거나 저장소가 최신 branch를 요구하면 base보다
뒤처진 PR을 rebase합니다. 자동 merge가 아닌 Renovate PR(major 등)은 사람이 Update branch로 맞춥니다. `main-release-gate`는
`dev`→`main` 승격 PR만 받으므로 strict를 켜지 않습니다.

## 6. 적용과 첫 관측

- 적용: Owner가 2026-11-01 GitHub console에서 켰습니다. 04:48Z read-only 조회(`repos/{owner}/{repo}/rulesets/{id}`,
  `repos/{owner}/{repo}/rules/branches/{branch}`)에서 `dev-integration-gate`의 `strict_required_status_checks_policy`는 true,
  `main-release-gate`는 false, 저장소 `allow_update_branch`는 false였습니다.
- 첫 관측: 이 기록을 더한 PR [#798](https://github.com/woohyun365/dormduri/pull/798)은 CI를 통과한 뒤 strict를 켜자 그 사이 `dev`에
  들어온 commit 하나(#790) 때문에 merge 상태가 `BEHIND`로 바뀌어 merge가 막혔습니다. `gh pr update-branch`는
  `allow_update_branch`가 꺼져 있어도 `dev`를 PR branch에 merge했고, 그 뒤 `CI summary`를 다시 통과해야 merge됩니다.
- 아직 관측하지 않은 것: strict 아래 첫 Renovate 자동 merge PR의 merge, 첫 자동 merge가 아닌 Renovate PR의 rebase 동작.

## 7. 한계와 재측정 조건

- 표본은 2.1일과 사람 PR 11개입니다. "하루 약 16번"은 34번을 2.1일로 나눈 어림입니다.
- Strict의 비용은 Update branch로 더해지는 CI입니다. 지금 public 저장소라 표준 runner는 무료이고, private 전환 뒤에는
  전체 PR CI 한 번이 약 28분으로 과금됩니다.
- Mend Renovate App이 ruleset을 읽을 수 있는지는 확인하지 못했습니다. 영향은 자동 merge가 아닌 Renovate PR의 rebase
  시점뿐입니다.
- 재측정: strict를 켠 뒤 사람 PR 20개 또는 2주 가운데 먼저 오는 때에 Update branch 횟수와 추가 CI 횟수를 2절과 같은 방법(`dev`를
  받은 head만)으로 다시 셉니다. 같은 PR이 하루에 세 번 넘게 다시 받으면 그때 다시 판단합니다.

## 8. Interview evidence map

| 질문                                      | 근거 절 |
| ----------------------------------------- | ------- |
| 어떤 문제를 어떤 수치로 확인했는가        | §1, §3  |
| 원인을 어떻게 좁혔는가                    | §4      |
| 왜 다른 방법을 쓰지 않았는가              | §5      |
| 적용을 어떻게 확인하는가                  | §2, §6  |
| 측정의 한계와 다시 측정할 조건은 무엇인가 | §7, §9  |
| 켠 결정을 왜 뒤집었는가                   | §9      |

## 9. 끈 결정(2026-12-27)

Owner가 2026-12-27 16:48 KST에 `dev-integration-gate`의 strict를 껐습니다. 같은 날 read-only 조회(§6과 같은 API)에서
`strict_required_status_checks_policy`는 false, `updated_at`은 2026-12-27T16:48:12+09:00이었습니다.

### 켜 둔 마지막 한 주

구간은 2026-12-20T07:53Z부터 2026-12-27T07:46Z까지이고, 그 사이 만들어진 `Monorepo CI` run은 544개(PR 370, push 174)입니다.

| 신호                                        | 값                                                                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `dev`를 받은 merge commit에서 다시 돈 PR CI | 103번(branch 71개): 성공 91, 취소 9, 실패 3                                                                            |
| 성공한 91번의 CI 시간                       | 중앙값 14.3분, 합 22.8시간                                                                                             |
| 실패 3의 원인                               | 두 PR이 합쳐져 깨진 것 0. 그 branch 자신의 변경 2(run 51209533350, 50631603844), 글꼴 내려받기 실패 1(run 51192448085) |
| 취소 9에서 취소 전에 실패한 행              | 두 PR이 합쳐져 깨진 것 0. 행이 실패한 run은 1(run 51094846224)이고 그 branch 자신의 변경                               |
| `dev` push CI                               | 174번: 성공 172, 실패 2(run 51172187300 글꼴 내려받기, 51843403820 image 내려받기)                                     |

- 방법: `gh run list --workflow ci.yml --json databaseId,event,headBranch,headSha,conclusion,startedAt,updatedAt`을 구간의 `--created`로
  나눠 받고, PR run의 head 가운데 parent가 둘이고 `dev`를 받은 commit만 셉니다. CI 시간은 `updatedAt`에서 `startedAt`을 뺀 값입니다.
  실패한 run은 log와 그 branch의 앞뒤 commit을 읽어 원인을 나눴습니다.
- PR CI는 PR head가 아니라 run이 만들어질 때의 `dev`와 합친 판(`refs/pull/<번호>/merge`)을 검사합니다. 그래서 strict를 끄면 비는 곳은 마지막
  run이 만들어진 뒤 merge까지 `dev`에 들어온 변경뿐입니다. 켤 때는 `dev` push CI가 없어 이 조합을 아무 CI도 검사하지 않았지만(§1), 지금은
  merge 뒤 `dev` push CI가 검사합니다.

### 대안과 판정

| 대안                                                 | 비용과 효과                                               | 판정                   |
| ---------------------------------------------------- | --------------------------------------------------------- | ---------------------- |
| 계속 켜 두기                                         | 한 주에 PR CI 103번을 더 돌았고 조합 실패를 잡은 일은 0건 | 기각                   |
| 끄고, 조합 실패가 정한 횟수를 넘으면 다시 켜기       | 드문 실패 때문에 위 비용으로 돌아감                       | 기각                   |
| 끄고, 실패를 고칠 때까지 다른 merge를 멈추기         | 실패와 관계없는 PR까지 기다림                             | 기각                   |
| 끄고, `dev` push CI가 실패하면 작은 수정 PR로 고치기 | 고쳐질 때까지 `dev`가 실패한 채로 있음                    | 채택(Owner 2026-12-27) |

Renovate 자동 merge는 켜 둡니다. 사람 PR이 merge 직전에 볼 것과 `dev` push CI가 실패했을 때 할 일은
[Branch와 PR 전략](../../development/github/branch-and-pr-strategy.md#pr과-merge)이 소유합니다.

### 끈 뒤의 관측

| 구간                                  | `dev` push CI         | 두 PR이 합쳐져 깨진 수 |
| ------------------------------------- | --------------------- | ---------------------: |
| 2026-12-27T07:48Z ~ 2026-12-27T10:43Z | 7번: 성공 6, 실패 1   |                      0 |
| 2026-12-27T07:48Z ~ 2026-12-31T12:16Z | 40번: 성공 39, 실패 1 |                      0 |

둘째 행은 첫 행의 구간을 품고 두 행의 실패 1은 같은 run입니다. 셈은 둘째 행에서 닫습니다. 그
실패(run 52079843395)는 [#1587](https://github.com/woohyun365/dormduri/pull/1587)이 스스로 만든 결함이 때에 따라 드러난 것이라 세지
않았습니다. PR CI와 리뷰는 통과했고, 그 뒤의 `dev` push CI도 다시 통과했습니다.
[#1589](https://github.com/woohyun365/dormduri/pull/1589)가 고쳤고, 그 run이 끝난 17:35 KST부터 고침이 merge된 18:35까지 1시간
동안 다른 PR 둘(#1585, #1586)이 멈추지 않고 merge됐습니다. 다음 run이 통과한 것을 끝으로 보았다면 이 결함을 놓쳤습니다.

### 한계와 재측정 조건

- 켜 둔 때의 표본은 한 주이고 끈 뒤의 표본은 나흘 남짓입니다. 0건은 조합 실패가 생기지 않는다는 뜻이 아닙니다.
- 조합 실패가 생기면 고친 세션이 수, 원인, 고쳐질 때까지 걸린 시간을 위 표에 이어 적습니다. 이 수로 요구를 저절로 다시 켜지 않습니다.
