# Dependency security

## 1. 책임

이 문서는 direct/transitive dependency vulnerability의 triage, remediation, exception, dismissal과 release blocker를
소유한다. Dependency update owner와 Dashboard 운영은
[`dependency-automation.md`](../architecture/platform/dependency-automation.md)와
[`dependency-updates.md`](../development/github/dependency-updates.md)를 따른다. 외부 신고 방법은
[`SECURITY.md`](../../.github/SECURITY.md)가 소유한다.

## 2. 기본 원칙

1. **DS-R1** Alert 개수나 severity만으로 실제 exploitability를 단정하지 않는다.
2. **DS-R2** `transitive`, `runtime`, `development` metadata만으로 dismiss하지 않는다.
3. **DS-R3** Owning direct dependency, production artifact 포함 여부, vulnerable function reachability를 함께 확인한다.
4. **DS-R4** 해결 순서는 owning parent patch/minor, compatible resolution, bounded override, mitigation 순이다.
5. **DS-R5** Override에는 compatibility test, owner 설명, 제거 조건이 있어야 한다.
6. **DS-R6** Default branch reconciliation 전에는 GitHub alert closure를 완료 증거로 사용하지 않는다.
7. **DS-R7** Raw GitHub/provider output과 exploit detail은 `.artifacts/tools/security/`에 두며 tracked policy에 복사하지 않는다.

## 3. 분류

| 상태                            | 의미                                                               | 요구 증거                                     |
| ------------------------------- | ------------------------------------------------------------------ | --------------------------------------------- |
| **DS-R21** `shipped-reachable`  | Production artifact에 있고 현재 요청/worker path에서 실행 가능     | artifact + caller/config/test                 |
| **DS-R22** `shipped-not-called` | Artifact에는 있으나 현재 기능 caller가 없음                        | artifact + repo-wide caller negative evidence |
| **DS-R23** `build-only`         | Build/Storybook/code generation 중에만 사용                        | owner chain + runtime artifact absence        |
| **DS-R24** `test-only`          | Test runner/fixture에서만 사용                                     | owner chain + production artifact absence     |
| **DS-R25** `cli-only`           | Lint/generator/maintenance CLI에서만 사용                          | command owner + runtime artifact absence      |
| **DS-R26** `mixed`              | Patched runtime version과 vulnerable toolchain version이 함께 존재 | version별 owner/artifact evidence             |
| **DS-R27** `unknown`            | Evidence가 아직 부족함                                             | release `NO-GO` for high or critical severity |

## 4. 우선순위

**DS-R8** Alert는 다음 순서로 처리한다.

1. Shipped and reachable high or critical severity with an available patch
2. Shipped and reachable medium severity
3. Shipped but currently uncalled high or critical severity
4. Build/test/CLI high or critical severity
5. Medium/low toolchain findings

**DS-R9** Security-critical update는 ordinary dependency freeze의 예외다. 같은 package의 routine PR과 security PR을 동시에
merge하지 않는다. Renovate 자동 merge는 `CI summary`가 통과한 branch만 merge한다. `dev`보다 뒤처진 branch도 merge하고, 함께
깨지는 조합은 merge 뒤 `dev` push CI가 잡는다.

## 5. Remediation과 exception

- **DS-R10** Patch가 있으면 owner-local regression과 전체 영향 범위 CI를 통과시킨다.
- **DS-R11** Patch가 없으면 parent 제거/update, vulnerable feature 차단, artifact 제외를 순서대로 검토한다.
- **DS-R12** Exception은 package, parent, owner, classification, action, mitigation, revisit 조건을 적는다. 확인한 날짜(review date)는 기록 파일 전체에 하나를 둔다.
- **DS-R13** `dismissed`는 fix와 같지 않다. GitHub dismissal에는 동일한 evidence를 남기고 default branch 상태를 다시 확인한다.
- **DS-R14** Security exception이 성능 측정 중 dependency를 바꾸면 affected baseline sample을 폐기하거나 명시적으로 재조정한다.

## 6. Release NO-GO

**DS-R15** 다음 중 하나라도 존재하면 production release를 진행하지 않는다. 승격하는 사람이 release 전에 확인한다.

- 미분류 high alert와 critical alert
- Patch가 존재하는 shipped/reachable high·critical alert
- Owner 또는 reachability evidence가 없는 runtime alert
- Revisit 조건이 된 exception
- Default branch와 release artifact dependency graph 불일치
- Security reporting channel 부재

## 7. GitHub 설정과 update owner 경계

- **DS-R16** Dependabot vulnerability alerts를 활성 상태로 유지한다. Dependabot은 alert만 맡고 version update와 security
  update PR을 열지 않는다. 저장소 Settings의 Dependabot security updates는 끈다.
- **DS-R17** npm, GitHub Actions, Dockerfile, Docker Compose, `.node-version`, workflow의 build 도구 image의 version update와 security update PR은 Renovate 하나가 `dev`를
  대상으로 연다. `cron`은 예외로, 판을 고정하는 `@nestjs/schedule`의 갱신으로 고친다. Transitive dependency와 `cron`의 alert는 사람이 정기로 확인해 고친다([점검 절차](../development/github/dependency-updates.md#alert-inventory-점검)). 기본 branch 설정에 한 ecosystem의 update owner가 없거나 둘인 상태를 만들지 않는다.
- **DS-R18** Security·patch·minor bot PR(pnpm 갱신은 뺌)과 Docker image digest bot PR은 required check `CI summary`가 통과하면 `dev`에
  squash merge된다. Renovate가 그 PR에 GitHub 자동 merge(`platformAutomerge`, 저장소 설정 Allow auto-merge)를 건다. `dev`
  ruleset은 최신 branch를 요구하지 않아 `dev`보다 뒤처진 branch도 merge되고, 함께 깨지는 조합은 merge 뒤 `dev` push CI가
  잡아 작은 수정 PR로 고친다. Major update, GitHub Actions digest update, pnpm 갱신은 사람이 검토해 merge하고, major와 pnpm은 Dependency Dashboard
  승인 뒤에 PR이 열린다. 취약점을 고치는 version이 major뿐인 security update PR은 승인 없이 바로 열리지만 자동 merge하지
  않는다. `dev` → `main` 승격과 production 배포는 사람이 한다.
- **DS-R19** 자동 merge를 멈출 때는 merge를 거는 Renovate를 멈추고(Mend Portal Dependency Updates OFF 또는 GitHub App
  Suspend) 열린 Renovate PR에 걸린 GitHub 자동 merge를 끈다. 계속 멈출 group은 `renovate.json`에서 그 group의 `automerge`를 끄는 사람 PR로 바꾸고, 이미 merge된 PR은 revert
  PR로 되돌린다.
- **DS-R20** Security Policy는 민감한 상세를 public issue에 쓰지 않도록 안내한다.

## 8. 변경 이력

| 날짜       | 변경 내용                                                                                                                                                                                                                                                                   | 관련 이슈                |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| 2026-08-24 | Dependency alert triage, exception, dismissal과 release NO-GO 기준을 추가했다.                                                                                                                                                                                              | GitHub Security baseline |
| 2026-10-29 | 규칙 id를 붙이고 모든 ecosystem의 update PR owner를 Renovate 하나로, Dependabot을 alert 전용으로 바꿨다. Security·patch·minor와 Docker digest bot PR은 `CI summary` 통과 뒤 `dev`에 자동 merge한다.                                                                         | #732                     |
| 2026-12-06 | DS-R18·DS-R19: security·patch·minor·Docker digest bot PR은 Renovate가 건 GitHub 자동 merge(`platformAutomerge`, 저장소 설정 Allow auto-merge)로 merge되고 `dev` 최신 branch 요구가 뒤처진 branch merge를 막는다. 자동 merge를 멈출 때 열린 Renovate PR의 자동 merge도 끈다. | #1142                    |
| 2026-12-27 | DS-R9·DS-R18: `dev` ruleset의 최신 branch 요구를 끈 것에 맞춰, security·patch·minor·Docker digest bot PR은 `dev`보다 뒤처져 있어도 `CI summary`가 통과하면 merge된다. 함께 깨지는 조합은 `dev` push CI가 잡아 작은 수정 PR로 고친다.                                        | #1591                    |
| 2027-01-02 | 번호가 없던 규칙에 `DS-R21`~`DS-R27`를 붙였다. 글과 뜻은 그대로다(Owner 확인)                                                                                                                                                                                               | #1711                    |
| 2027-01-02 | 막는 severity에 critical을 적고, Renovate가 맡는 범위와 pnpm·`cron` 예외를 더한다. 예외 기록의 칸과 release 전 확인을 사람이 하는 것을 적는다(Owner 확인)                                                                                                                   | #1711                    |
