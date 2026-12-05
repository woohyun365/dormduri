# Remote repository settings

GitHub repository setting은 tracked file과 별도의 control plane입니다. 이 문서는 secret을 저장하지 않고 기대 상태,
확인 방법, dated actual state, blocker와 다음 owner를 기록합니다. Repository code 변경 완료를 remote enforcement 완료로
간주하지 않습니다.

- 마지막 확인일: 2026-11-01. 행에 날짜를 적은 행(Owner UI로만 볼 수 있는 값, 이번 조회로 다시 읽지 못한 값)은 그 날짜가
  확인일입니다.
- 다시 볼 때: ruleset·Actions·security 설정을 바꿀 때, 저장소를 private으로 바꾸기 전([비공개 전환 전 확인](#비공개-전환-전-확인)),
  그리고 [날짜 snapshot 재확인](../../README.md#날짜-snapshot-재확인)의 월 1회 점검 때.

## 기대 상태

| Setting                     | 권장 상태                                                                                            | 근거와 적용 경계                                                                                                                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actions.enabled`           | enabled                                                                                              | Pull request와 protected branch의 canonical CI 실행                                                                                                                                                                 |
| `sha_pinning_required`      | enabled                                                                                              | Mutable tag를 통한 공급망 변경 방지                                                                                                                                                                                 |
| `allowed_actions`           | 실제 workflow가 사용하는 publisher/action으로 제한                                                   | `actions/*`, `pnpm/action-setup`, Web CD의 `aws-actions` 둘 검증 후 적용. 새 publisher를 쓰는 workflow PR은 아래 Actions 행과 원격 설정을 같이 바꾼다(없으면 startup failure, contract test가 행과 workflow를 대조) |
| Workflow token              | read-only, PR approval disabled                                                                      | Job별 명시적 permission 외 기본 write 권한 차단                                                                                                                                                                     |
| Fork PR workflow            | public: 모든 외부 contributor의 실행에 승인 필요. private: workflow·write token·secret 전달 disabled | 외부 기여 input과 credential 경계 분리. Private 값은 전환 때 적용·확인                                                                                                                                              |
| Merge method                | squash merge와 merge commit enabled                                                                  | Bounded PR은 dev squash, dev→main 승격은 ancestry 보존 merge                                                                                                                                                        |
| `delete_branch_on_merge`    | enabled                                                                                              | 병합된 bounded branch 자동 정리; `main`·`dev`는 ruleset 보호                                                                                                                                                        |
| `dev` ruleset               | active, PR + `CI summary`, linear, squash only                                                       | Bounded change를 한 integration commit으로 유지                                                                                                                                                                     |
| `main` ruleset              | active, PR + `CI summary`, merge only                                                                | `dev` commit ancestry와 release integration point 보존                                                                                                                                                              |
| Force push                  | disabled                                                                                             | reviewed history와 remote evidence 보존                                                                                                                                                                             |
| Branch deletion             | disabled                                                                                             | integration/release branch 삭제 방지                                                                                                                                                                                |
| Protection owner            | active Rulesets only                                                                                 | classic Branches rule과 중복·layering drift 방지                                                                                                                                                                    |
| Up-to-date requirement      | `dev` on, `main` off                                                                                 | `dev`는 PR CI가 검사한 base로만 merge, `main`은 승격 PR만 받음                                                                                                                                                      |
| Required reviewer           | 0                                                                                                    | 1인 저장소에서 자기승인/bypass 의식을 만들지 않음                                                                                                                                                                   |
| Vulnerability alerts        | enabled                                                                                              | dependency 취약점 발견 owner                                                                                                                                                                                        |
| Dependabot security updates | disabled                                                                                             | 보안 PR은 Renovate가 `dev`로 연다                                                                                                                                                                                   |
| Allow auto-merge            | disabled                                                                                             | Renovate 자체 merge만 사용                                                                                                                                                                                          |
| Mend Portal Automated PRs   | ON                                                                                                   | Dashboard 승인 없이 non-major Renovate PR을 연다                                                                                                                                                                    |
| Actions artifact retention  | 7일 기본, consumer별 더 짧게 검토                                                                    | 필요한 실패/재사용 evidence만 effective allowance 안에 유지                                                                                                                                                         |
| Actions cache               | 10GB 이내; `refs/heads/dev`에 family(pnpm store·Next·Web TypeScript)마다 entry 하나, PR ref entry 0  | 저장은 `dev` push 전용 `cache-warm.yml`만 하고 PR run은 복원만 함([Monorepo CI architecture](../../architecture/platform/monorepo-ci.md#build와-cache-경계)); build 속도 surface; artifact/Packages와 별도 측정     |
| Environment / secrets       | caller가 있는 environment와 운영 환경 문서가 적은 secret만                                           | Speculative credential surface 금지                                                                                                                                                                                 |
| Code/secret security        | CodeQL default setup, secret scanning, push protection                                               | Public 저장소에서 무료. Private 전환 뒤 대체 수단은 전환 전에 정함                                                                                                                                                  |

Allowed-actions payload, merge-method 변경, security 기능 활성화는 외부 side effect입니다. 실제 적용 전에는 current workflow
uses와 repository owner 승인을 다시 확인합니다.

`Require branches to be up to date before merging`(API `strict_required_status_checks_policy`)는 `dev-integration-gate`에서만
켭니다. `dev`는 Renovate 자동 merge와 사람 PR로 하루에도 여러 번 움직여, PR CI가 검사한 base와 merge 시점의 `dev`가 달라질 수
있습니다. 켜 두면 그런 PR은 Update branch로 최신 `dev`를 받고 `CI summary`를 다시 통과한 뒤에만 merge됩니다.
`main-release-gate`는 `dev`→`main` 승격 PR만 받으므로 끕니다. 결정과 대안 비교는
[Monorepo CI architecture](../../architecture/platform/monorepo-ci.md#branch-protection-적용)와
[`dev` up-to-date gate evidence](../../evidence/ci/dev-up-to-date-gate-evidence.md)가 소유합니다. 저장소의 "Always suggest
updating pull request branches"(`allow_update_branch`)는 꺼 둡니다. Base가 최신을 요구하는 PR에는 그래도 Update branch가
보이고, `gh pr update-branch`도 됩니다.

Required `CI summary`의 expected source는 GitHub Actions로 제한해 같은 이름의 외부 status가 merge gate를 대체하지 못하게
합니다.

## Code scanning 범위

CodeQL은 default setup(weekly, `actions`·`javascript-typescript`)으로 둡니다. Default setup은 기본 branch `main`의 push와
`main` 대상 PR, 곧 `dev`→`main` 승격 PR을 분석합니다. Ruleset만 걸린 `dev`를 대상으로 한 bounded PR은 분석하지 않습니다
(2026-11-01 분석 기록: `main` push와 승격 PR뿐). 그래서 code scanning 경고는 승격 PR에서 처음 보입니다. 승격 PR에서 경고를
보면 merge 전에 `dev` 대상 PR로 고치고 승격 PR을 다시 검사합니다. `.github/workflows`에 advanced setup workflow를 두지 않습니다.

## Rulesets와 classic Branches 책임

GitHub의 **Rulesets → Rulesets**는 현재 branch 보호의 canonical owner입니다. **Rulesets → Branches**는 기존 classic branch
protection rule을 관리하는 별도 surface이며, 비어 있어도 active ruleset이 적용된 branch는 보호됩니다. 두 방식을 함께 쓰면
적용 가능한 규칙이 layer되고 더 엄격한 조건이 적용되므로, 같은 `main`·`dev` 계약을 classic Branches에 중복하지 않습니다.

현재 effective branch-rules API는 `main`과 `dev`에 active ruleset의 삭제·non-fast-forward·PR·required status를 반환하고,
classic protection endpoint에는 별도 rule이 없습니다. 이 구조는 의도된 상태입니다. Rulesets를 retire하거나 legacy
consumer가 확인된 경우에만 classic Branches 전환을 별도 migration으로 다룹니다.

## Evidence 상태

- `VERIFIED_REMOTE`: 아래 read-only command로 현재 원격값을 확인했고 기대 상태와 일치합니다.
- `VERIFIED_OWNER_UI`: 공개된 read endpoint가 없는 설정을 repository owner가 GitHub UI 또는 연결된 provider UI(Mend Portal 등)에서 직접 확인했습니다.
- `PENDING_OWNER_ACTION`: 현재값은 확인했지만 변경에는 repository owner의 명시적 승인이 필요합니다.
- `PENDING_ACCOUNT_TIER`: 현재 account tier가 설정 또는 검증을 지원하지 않습니다.
- `PENDING_EVIDENCE`: endpoint 의미나 현재값을 아직 확인하지 못했습니다.

이 문서의 command는 모두 read-only입니다. `PATCH`, `PUT`, `POST`, `DELETE` 같은 remote mutation은 이 handoff의 책임이
아니며, owner 승인을 받은 별도 release 작업에서 적용하고 같은 command로 재확인합니다.

## 현재 evidence

- checkedAt: 2026-11-01
- repository: `woohyun365/dormduri`
- operator: local authenticated `gh` read-only inspection(`VERIFIED_OWNER_UI` 행은 그 행의 날짜)

| Setting                     | Actual                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Status                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Visibility                  | public. Release version부터 private으로 운영할 목표([#710](https://github.com/woohyun365/dormduri/issues/710))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `VERIFIED_REMOTE`      |
| Plan                        | GitHub Pro(2026-08-27). 2026-11-01에는 operator token의 `user` 응답에 plan이 없어 다시 읽지 못함                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `VERIFIED_REMOTE`      |
| Default branch              | `main`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `VERIFIED_REMOTE`      |
| Repository features         | Issues on; Wiki, Projects, Discussions, template off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `VERIFIED_REMOTE`      |
| Merge methods               | merge commit + squash enabled, rebase off; PR title + PR body; auto-merge off; `allow_update_branch=false`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `VERIFIED_REMOTE`      |
| Delete branch on merge      | `delete_branch_on_merge=true`; merged bounded head 자동 정리                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `VERIFIED_REMOTE`      |
| Actions                     | selected; GitHub-owned true, verified creators false, `pnpm/action-setup@*`, `aws-actions/configure-aws-credentials@*`, `aws-actions/amazon-ecr-login@*`(2026-11-03 Owner 추가, Web CD)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `VERIFIED_REMOTE`      |
| Full-SHA requirement        | `sha_pinning_required=true`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `VERIFIED_REMOTE`      |
| `dev` ruleset               | `dev-integration-gate` active on exact `dev`; linear history, squash only, no bypass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `VERIFIED_REMOTE`      |
| `main` ruleset              | `main-release-gate` active on default branch; no linear rule, merge only, no bypass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `VERIFIED_REMOTE`      |
| PR rule                     | both zero approvals and conversation resolution; target-specific merge method                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `VERIFIED_REMOTE`      |
| Required status             | both require `CI summary`, GitHub Actions app `15368`; strict up-to-date `dev` on·`main` off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `VERIFIED_REMOTE`      |
| Force push / deletion       | non-fast-forward and deletion blocked                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `VERIFIED_REMOTE`      |
| Vulnerability alerts        | endpoint `204`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `VERIFIED_REMOTE`      |
| Dependabot malware alerts   | enabled(2026-08-27)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `VERIFIED_OWNER_UI`    |
| Dependabot security updates | disabled; `enabled=false`, `paused=false`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `VERIFIED_REMOTE`      |
| Mend Portal Automated PRs   | ON; owner Portal 확인, 승인 없이 non-major Renovate PR 생성 관측(2026-10-29)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `VERIFIED_OWNER_UI`    |
| Workflow token              | `default_workflow_permissions=read`, PR approval off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `VERIFIED_REMOTE`      |
| Fork PR workflow            | public approval policy `all_external_contributors`; private 전용 설정 endpoint는 public에서 `422`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `VERIFIED_REMOTE`      |
| Artifact/log retention      | 7 days(`maximum_allowed_days` 90)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `VERIFIED_REMOTE`      |
| Actions cache policy        | 7일 미접근 삭제 / 10GiB eviction; API 약 10.22GiB, 48 entries(47개 PR ref, 2026-11-30). 기대 상태(10GB 이내, PR ref 0) 초과. 저장 규칙은 [#795](https://github.com/woohyun365/dormduri/issues/795)가 `dev` push 전용 저장과 앞 entry 정리로 바꿨고, 그 전에 PR run이 저장한 entry는 Owner 확인으로 지움                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `PENDING_OWNER_ACTION` |
| Actions artifacts           | 328 active, 약 439MiB; retention 7 days                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `VERIFIED_REMOTE`      |
| Effective shared storage    | owner Billing UI와 Packages billing contract 기준 Pro shared storage 2GB(2026-08-27)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `VERIFIED_OWNER_UI`    |
| GitHub Packages             | owner UI에서 package 0개 확인(2026-08-27); 별도 Packages credential 없음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `VERIFIED_OWNER_UI`    |
| Installed GitHub Apps       | owner UI: ChatGPT Codex Connector selected repo only, Renovate(2026-08-27)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `VERIFIED_OWNER_UI`    |
| Classic branch protection   | `main`·`dev` 모두 없음; active Rulesets가 effective protection owner                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `VERIFIED_REMOTE`      |
| Remote branch inventory     | protected `main`, `dev`; 그 밖은 열린 PR의 head branch뿐                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `VERIFIED_REMOTE`      |
| Environments                | 3: `production`(required reviewers 1명, deployment branch `main`만, admin bypass off. Caller는 `web-cd.yml` deploy job. 수동 restore drill workflow는 runner가 RDS에 닿지 않아 2026-11-11 지움, #894), `production-api`(required reviewers 1명(Owner), deployment branch `main`만, admin bypass off. Caller는 `api-cd.yml` deploy job). 둘 다 2026-11-21 재확인. `production-backoffice`(required reviewers 1명(Owner), deployment branch `main`만, admin bypass off. Caller는 `backoffice-cd.yml` deploy job)는 아직 없다. 개수는 workflow caller 기준이고 지금 GitHub에 있는 것은 앞의 둘이다. `backoffice-cd.yml`이 든 `main` 승격 전에 Owner가 그 environment secret `AWS_BACKOFFICE_DEPLOY_ROLE_ARN`, repository secret `AWS_BACKOFFICE_PUBLISH_ROLE_ARN`과 함께 만든다 | `PENDING_OWNER_ACTION` |
| Webhooks / deploy keys      | 각각 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `VERIFIED_REMOTE`      |
| Repository secrets/vars     | Actions secret 3(Web·API publish role ARN `AWS_PUBLISH_ROLE_ARN`·`AWS_API_PUBLISH_ROLE_ARN`, Landing 방문 통계 token), environment secret `production` 1(`AWS_DEPLOY_ROLE_ARN`)·`production-api` 1(`AWS_API_DEPLOY_ROLE_ARN`), variables 0; Dependabot·Codespaces 0. Web 쪽 셋은 `web-cd.yml`, API 쪽 둘은 `api-cd.yml`이 쓰고 [운영 환경](../../../infra/README.md#production-environment)의 CD 입력이다(이름·개수 2026-11-21 재확인)                                                                                                                                                                                                                                                                                                                                       | `VERIFIED_REMOTE`      |
| Pages                       | disabled                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `VERIFIED_REMOTE`      |
| Code/Secret security        | CodeQL default setup `configured`(weekly); secret scanning·push protection enabled; 열린 code scanning·secret scanning·Dependabot alert 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `VERIFIED_REMOTE`      |

이 표는 snapshot입니다. 미래 작업은 표의 문장을 current truth로 가정하지 않고 아래 command로 다시 조회합니다.

2026-11-30 cache는 48개 entry / 약 10.22GiB로 10GiB eviction 경계를 넘었고, 47개가 PR ref(`refs/pull/<number>/merge`)
entry입니다. pnpm store family는 19개 / 약 6.12GiB, Next family는 15개 / 약 4.10GiB, Web `tsc` family는 14개 / 0.01GiB
미만입니다. 80%부터 key 폭증과 eviction thrash를 검토하는
[Monorepo CI architecture의 재검토 trigger](../../architecture/platform/monorepo-ci.md#verification과-revisit-trigger)를 넘었고,
[#795](https://github.com/woohyun365/dormduri/issues/795)가 저장 규칙을 바꿨습니다. 이제 `dev` push 전용
`.github/workflows/cache-warm.yml`만 family마다 저장하고 같은 family의 앞 `dev` entry를 지우며, PR run은 복원만 합니다
([Monorepo CI architecture의 Build와 cache 경계](../../architecture/platform/monorepo-ci.md#build와-cache-경계)). 그 전에 PR
run이 저장한 entry는 Owner 확인으로 한 번 지우고, 남은 entry는 7일 미접근이면 없어집니다. 확인은 아래 cache 목록 명령으로
ref·family별 entry 수와 크기를 봅니다.
Active artifact는 328개 / 약 439MiB이고 artifact/log retention은 7일입니다. Owner Billing UI와 Packages billing contract가 제시하는 Pro shared storage
2GB를 effective account boundary로 사용합니다. Actions 문서의 Pro artifact 1GB 표기는 provider 문서 간 차이로 별도
reference를 보존하되, account allowance를 1GB로 축소하지 않습니다. 어느 경우에도 artifact/Packages shared storage와 별도
10GiB cache를 합산하지 않습니다. Packages는 owner UI에서 0개를 확인했으므로 이를 dated evidence로 사용하며, 단지 자동
확인을 위해 `read:packages` credential을 만들지 않습니다.

## Secret-free 확인 절차

```bash
REPO="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"

gh api "repos/$REPO" \
  --jq '{visibility,default_branch,allow_merge_commit,allow_squash_merge,allow_rebase_merge,allow_update_branch,delete_branch_on_merge,security_and_analysis}'
gh api "repos/$REPO/actions/permissions"
gh api "repos/$REPO/actions/permissions/workflow"
gh api "repos/$REPO/actions/permissions/artifact-and-log-retention"
gh api "repos/$REPO/actions/permissions/fork-pr-contributor-approval"
gh api "repos/$REPO/rulesets"
for id in $(gh api "repos/$REPO/rulesets" --jq '.[].id'); do
  gh api "repos/$REPO/rulesets/$id" \
    --jq '{name,enforcement,conditions,rules,bypass_actors}'
done
gh api "repos/$REPO/rules/branches/main"
gh api "repos/$REPO/rules/branches/dev"
gh api --include "repos/$REPO/vulnerability-alerts"
gh api "repos/$REPO/automated-security-fixes"
gh api "repos/$REPO/code-scanning/default-setup"
gh api "repos/$REPO/code-scanning/analyses?per_page=100" --jq '[.[].ref] | group_by(.) | map({ref: .[0], count: length})'
gh api "repos/$REPO/actions/cache/usage"
gh api --paginate "repos/$REPO/actions/caches?per_page=100" \
  --jq '.actions_caches[] | {ref, key, size_in_bytes, last_accessed_at}'
gh api --paginate "repos/$REPO/actions/artifacts?per_page=100"
gh api "repos/$REPO/actions/permissions/selected-actions"
for kind in code-scanning dependabot secret-scanning; do
  gh api "repos/$REPO/$kind/alerts?state=open&per_page=100" --jq length
done
gh api "repos/$REPO/environments"
for env in $(gh api "repos/$REPO/environments" --jq '.environments[].name'); do
  gh api "repos/$REPO/environments/$env" \
    --jq '{name,can_admins_bypass,protection_rules:[.protection_rules[] | {type, reviewers: (.reviewers // [] | length)}],deployment_branch_policy}'
  gh api "repos/$REPO/environments/$env/deployment-branch-policies" --jq '[.branch_policies[].name]'
  gh api "repos/$REPO/environments/$env/secrets" --jq .total_count
  gh api "repos/$REPO/environments/$env/variables" --jq .total_count
done
for path in actions/secrets actions/variables dependabot/secrets codespaces/secrets; do
  gh api "repos/$REPO/$path" --jq .total_count
done
gh api "repos/$REPO/hooks"
gh api "repos/$REPO/keys"
gh api "repos/$REPO/pages"
gh api "repos/$REPO/branches?per_page=100" --jq '.[] | {name, protected}'
gh pr list --repo "$REPO" --state open --json number,headRefName
```

- response header의 token, credential, 개인 식별 정보는 evidence에 복사하지 않습니다.
- `403`은 기능 미구현으로 단정하지 않고 token/account-tier/endpoint authority를 구분합니다.
- `404`는 endpoint 의미를 확인합니다. Vulnerability alerts endpoint에서는 disabled 상태를, Pages endpoint에서는 Pages가 없음을
  의미할 수 있습니다.
- `fork-pr-contributor-approval`은 public 저장소의 fork PR 승인 정책입니다. Private 저장소의 fork PR 설정은
  `repos/$REPO/actions/permissions/fork-pr-workflows-private-repos`가 읽고 public 저장소에서는 `422`를 돌려주므로 private 전환
  뒤에 씁니다.
- 출력에 계정·저장소 숫자 ID나 node ID가 섞이므로 evidence에는 설정 이름과 값만 옮깁니다.

## 비공개 전환 전 확인

저장소는 release까지 public이고 release version부터 private으로 운영할 목표입니다. 공개 상태를 바꾸는 일과 그 시점은 이 문서
범위 밖입니다. 바꾸기 전에 아래를 다시 확인하고, 바꾼 뒤 위 확인 절차로 이 문서를 다시 씁니다. 개인 계정 GitHub Pro 기준이며
근거는 2026-11-01에 확인한 GitHub 공식 문서입니다.

| 항목                  | 지금(public)                                                                                                                                                                                                                                         | private 전환 뒤                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fork PR workflow      | 모든 외부 contributor의 실행에 승인 필요                                                                                                                                                                                                             | Private 전용 설정(workflow·write token·secret 전달 disabled)을 적용하고 `fork-pr-workflows-private-repos`로 확인                                                |
| Actions 비용          | 표준 GitHub-hosted runner 무료                                                                                                                                                                                                                       | Pro 포함 사용량 $18/월에서 차감(Linux 2-core $0.006/분). 전체 PR CI 한 번은 과금 기준 약 28분이고 `dev` 최신화 재검사가 더해짐                                  |
| Actions storage       | 위 현재 evidence의 artifact·cache 값                                                                                                                                                                                                                 | Artifact는 Packages와 공유하는 Pro allowance(공식 문서 1 GB, Owner Billing UI 2GB)에 들어가고 cache는 10GB                                                      |
| Code/secret security  | CodeQL default setup, secret scanning, push protection 무료 사용                                                                                                                                                                                     | 개인 계정 private 저장소에서는 Code Security·Secret Protection을 쓸 수 없음. 대체 수단은 전환 전에 Owner가 정함                                                 |
| Environment 보호 규칙 | `production`·`production-api`의 required reviewers                                                                                                                                                                                                   | Free·Pro·Team plan에서는 required reviewers·wait timer·admin bypass 설정을 public 저장소만 쓸 수 있음. 배포 승인 대체 수단을 정함                               |
| Artifact attestation  | `web-cd.yml`·`api-cd.yml`·`backoffice-cd.yml` build 경로 실행(상위 배포 workflow `deploy.yml`이 부름)의 deploy job이 그 단계 image에 만든다(Web·ingress는 2026-11-03부터, API·migrate는 API 단계 배포부터). Public 저장소는 모든 plan에서 쓸 수 있음 | Free·Pro·Team plan에서는 public 저장소만 쓸 수 있고 private은 GitHub Enterprise Cloud가 필요함. Provenance 확인 수단을 정함                                     |
| 공개 기간 기록        | Git 이력, Issue, PR, Actions log가 공개                                                                                                                                                                                                              | 이미 공개된 기록과 clone은 남고, 기존 public fork는 public인 채 분리됨. 공개 기간에 쓴 기록에는 계속 [식별자 규칙](../../../infra/README.md#식별자-규칙)을 적용 |

근거: [Deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments),
[GitHub security features](https://docs.github.com/en/code-security/getting-started/github-security-features),
[Quickstart for securing your repository](https://docs.github.com/en/code-security/getting-started/quickstart-for-securing-your-repository),
[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions),
[Actions runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing),
[REST API endpoints for GitHub Actions permissions](https://docs.github.com/en/rest/actions/permissions),
[Setting repository visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility).

## Future operator handoff

적용 담당자는 setting마다 다음 필드를 갱신합니다. `verification command`는 secret-free read-only command여야 하며,
`blocker`가 없으면 `none`을 기록합니다.

```text
checkedAt:
operator:
repository:
setting:
expected:
actual:
appliedAt:
blocker:
verification command:
evidence link:
```

1. repository workflow의 external action inventory를 다시 확인합니다.
2. full-SHA requirement와 allowed-actions 정책을 적용하고 PR CI를 실행합니다.
3. bounded PR→`dev`는 squash, `dev`→`main`은 merge commit인지 확인하고 merged head auto-delete와 protected
   `main`·`dev` retention이 함께 유지되는지 확인합니다.
4. vulnerability alerts가 켜져 있고 Dependabot security updates와 Allow auto-merge가 꺼져 있는지 확인합니다. 보안 PR은
   Renovate가 `dev`로 엽니다. Mend Portal Automated PRs는 Owner가 Portal 화면에서 확인합니다.
5. GitHub Pro ruleset으로 `CI summary`를 required check로 설정하고, strict up-to-date는 `dev-integration-gate`에서만 켭니다
   (`main-release-gate`는 끔).
6. 실제값과 blocker를 이 문서에 갱신하되 secret이나 raw credential response는 기록하지 않습니다.

완료 조건은 각 setting이 `VERIFIED_REMOTE`가 되거나, 적용할 수 없는 이유와 다음 owner가
`PENDING_OWNER_ACTION`/`PENDING_ACCOUNT_TIER`/`PENDING_EVIDENCE`로 명시되는 것입니다. Repository code의 merge만으로
remote setting 적용 완료를 주장하지 않습니다.

## Integration promotion contract

GitHub repository merge toggle은 branch별 선택을 직접 제한하지 않으므로 ruleset이 실제 경계를 소유합니다.

```text
feature/fix/chore PR -> dev
  dev-integration-gate
  -> required linear history
  -> squash only

dev -> main integration PR
  main-release-gate
  -> no linear-history rule
  -> merge commit only
```

`main` 승격에서 squash를 사용하면 파일 내용은 반영되어도 `main`이 `dev` commit을 ancestor로 보존하지 않아 후속 승격이
충돌할 수 있습니다. 반대로 모든 branch에 merge commit을 허용하면 bounded feature history가 `dev`를 불필요하게
복잡하게 만듭니다. 따라서 repository-level에서는 두 방식을 허용하고 active split ruleset으로 target별 방식을 제한합니다.
