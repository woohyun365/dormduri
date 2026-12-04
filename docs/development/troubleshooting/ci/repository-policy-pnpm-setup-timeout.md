# 트러블슈팅: Repository policy pnpm setup timeout

**상태**: Current

**마지막 검증 환경**: GitHub-hosted `ubuntu-slim`(옛 classify job, 지금 plan job), pnpm/action-setup v6.1.1, pnpm 12.16.1, Node.js 26(2026-12-01 run `46675385415`). 첫 기록은 `ubuntu-24.04`, pnpm/action-setup v6.0.10, pnpm 11.24.0, Node.js 24

**현재 owner**: `.github/workflows/ci.yml`의 `governance`·`plan` job과 그 job이 부르는 `.github/actions/setup-workspace`

## 증상

repository policy를 도는 job(지금 `governance` profile job의 행, 옛 `Repository policy gate`)이 다음 명령을 실행하기 전에
`Setup pnpm`에서 취소된다.

```text
Error: The operation was canceled.
```

Actions UI에서는 job이 약 5분 뒤 `cancelled`로 종료되고, 뒤의 Node setup, frozen install, repository policy, formatting step은
`skipped`로 표시된다. 최종 `CI summary`는 행이 있는 profile job의 취소를 정상적으로 실패로 판정한다.

2026-09-04 main run `33859791472`에서는 이 현상이 같은 setup step에서 세 번 반복됐다. 같은 run의 Web unit 및
Infrastructure job에서는 동일한 pnpm setup이 약 7분 걸린 뒤 성공했기 때문에 제품 test failure와 구분할 수 있었다.

## 원인

GitHub Actions의 job-level `timeout-minutes`는 특정 step이 아니라 checkout부터 cleanup까지 job 전체에 적용된다. 기존
repository-policy job은 다음 작업 전체에 5분만 허용했다.

1. checkout
2. pnpm bootstrap
3. Node와 pnpm store cache setup
4. frozen dependency install
5. repository policy test
6. repository formatting check

pnpm/action-setup v6는 `run_install: false`여도 pnpm 자체를 bootstrap하며, 현재 구현은 이 과정에서 `npm ci`를 사용한다.
GitHub-hosted runner 또는 npm registry 지연으로 bootstrap이 5분을 넘으면 repository command가 정상이어도 GitHub가 job을
취소한다.

Repository가 소유하는 원인은 외부 지연 자체가 아니라 **전체 command graph와 job budget의 불일치**다. GitHub runner나
registry 내부 장애 원인은 repository log만으로 확정하지 않는다.

## 해결

Repository policy target을 도는 `governance` profile job은 다음 두 경계를 함께 유지한다.

- 전체 job: `timeout-minutes: 20`(행 하나가 그 행의 target을 모두 돈다)
- `Setup workspace` step: `timeout-minutes: 10`. 이 step은 `.github/actions/setup-workspace`로 pnpm bootstrap, Node 설정,
  pnpm store 복원, frozen install을 차례로 실행한다. 이 action은 pnpm을 쓰는 profile job이 같이 쓰고, composite action 안의
  step에는 상한을 따로 두지 않으므로 상한은 이 action을 부르는 step에 둔다.

`Plan CI rows` job(옛 `Classify changed surfaces` job)도 Nx project graph와 task 목록을 읽으려고 같은 action으로 root를
설치하므로 pnpm bootstrap이 들어 있다.
이 job은 store를 복원하지 않고(`restore-store: 'false'`) root package를 registry에서 받는다.
그래서 같은 경계(job `timeout-minutes: 15`, `Setup workspace` step `timeout-minutes: 10`)를 둔다. 이 job은 single-CPU
runner(`ubuntu-slim`)라 GitHub가 정한 job 상한도 15분이다. 2026-11-30 PR #1070 run `46487703844` 첫 시도에서 job 상한이
5분일 때 `Setup workspace`가 7분 51초 뒤 취소되고 뒤 step이 모두 skipped였으며, 같은 commit의 재실행은 그 step을 49~90초에
마쳤다.

전체 budget은 관측된 약 7분의 setup tail과 실제 policy 작업을 수용한다. 별도 setup cap은 외부 bootstrap과 설치가 무기한
기다리지 않게 한다. pnpm version, action SHA, Node version, cache key, frozen install, policy 및 formatting 명령은 timeout
문제만으로 변경하지 않는다.

## 진단과 복구

1. 실패 job에서 최초로 실패하거나 취소된 step을 확인한다.
2. `Setup workspace` step이 10분 상한이나 job budget에서 끝나고 이후 step이 모두 skipped라면 이 문서의 경계로 분류한다.
   그 step log의 마지막 출력이 pnpm/action-setup의 pnpm bootstrap이면 bootstrap 지연이고, `pnpm install --frozen-lockfile`의
   진행 출력이면 설치 단계의 지연이다. 설치 출력이 `Verifying lockfile against supply-chain policies` 뒤
   `[WARN] Request took …ms` 줄이면 pnpm이 lockfile 항목마다 registry metadata를 읽는 supply-chain 검증의 지연이고, 이 검증은
   store를 복원해도 돈다. 검증 뒤 `Progress: resolved` 줄이 `downloaded 0`인 채 느리게 늘면 registry가 아니라 runner의 연결
   단계 지연이다(2026-12-01 run `46675385415` classify: store를 복원한 뒤 검증 3분 23초(요청 하나 93~118초), 406 package
   연결 약 5분, postinstall 약 1분으로 10분 상한에 걸림).
3. `Verify repository policy scripts` 또는 `Verify repository formatting`이 실제로 실행되어 실패했다면 timeout으로
   분류하지 말고 해당 assertion/format output을 해결한다.
4. 같은 run의 다른 job에서 pnpm setup duration을 비교한다. 여러 job이 동시에 지연되면 provider/bootstrap trigger일
   가능성이 높지만, repository-controlled budget contract는 그대로 검증한다.
5. 동일 commit의 수동 rerun은 한 번만 진단 목적으로 사용할 수 있다. rerun 성공을 최종 acceptance로 사용하지 않는다.
6. 새 PR과 후속 main push에서 repository-policy와 `CI summary`가 첫 시도에 통과하는지 확인한다.
7. 10분 setup cap에서도 반복 실패하거나 action-specific error가 나오면 action/pnpm 교체를 즉시 시도하지 말고 별도
   upstream/provider incident로 분리한다.

Raw workflow log를 `docs/`에 복사하지 않는다. 필요한 로컬 진단 산출물은 `.artifacts/tools/ci-performance/`에 저장하고,
Issue에는 secret 없는 run ID, job ID, step, duration, conclusion만 기록한다.

## 검증

```bash
node --test scripts/ci/contracts/workflow-command-boundary.test.mjs
pnpm test:repo-policy
pnpm check:fast
git diff --check
```

원격에서는 다음 조건을 모두 확인한다.

- PR의 `Governance · …` 행(repository policy target): first-attempt success
- PR의 `CI summary`: success
- main push의 `Governance · …` 행: first-attempt success
- main push의 `CI summary`: success
- setup/install/policy/format step이 모두 실제로 실행됨

Cancelled run은 성공 성능 cohort에 포함하지 않는다. 대신 retry와 wasted compute를 포함한 reliability evidence로 유지한다.

## 참고

- [GitHub Actions job과 step timeout](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idtimeout-minutes)
- [pnpm/action-setup v6.0.10 options](https://github.com/pnpm/action-setup/blob/v6.0.10/README.md)
- [pnpm/action-setup bootstrap implementation](https://github.com/pnpm/action-setup/blob/v6.0.10/src/install-pnpm/run.ts)
- [Repository incident #423](https://github.com/woohyun365/dormduri/issues/423)
