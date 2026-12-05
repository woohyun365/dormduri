# Infrastructure

`infra/`는 실행 가능한 runtime·database·observability 구성과 이를 검증·운영하는 도구·test·handoff를 구성 요소별로 소유한다.
제품 정책은 `docs/policies/`, 장기 topology 결정은 `docs/architecture/platform/`, 저장소 전체 도구는 `scripts/`가 소유하고, app
image의 Dockerfile과 image 입력은 그 app의 `apps/<app>/docker/`가 소유한다.

## 구성 요소

| 구성 요소          | 책임                                                                                                        | 소유하지 않는 것                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `user-host/`       | user host 묶음(Web·API compose 조각, ingress, SSM document 둘, API host script·env 예시), CD·배포 계약 도구 | app image(`apps/<app>/docker/`), provider host, registry        |
| `backoffice-host/` | 백오피스 host 묶음(compose, ingress, Alloy 관측 설정 image, SSM document), 그 계약 도구                     | 백오피스 app image, 백오피스 화면·API                           |
| `observability/`   | Prometheus·Loki·Grafana·Alloy·Alertmanager configuration asset, 관측 검사 도구와 계약 test                  | incident 절차, release 판정, managed Sentry 저장소              |
| `aws/`             | AWS setup checklist, release-gated 입력, CD의 IAM·ECR 정책 template과 그 검사                               | IaC, 지금 적용한 구성의 설명(`docs/deploy/`), release 완료 증거 |
| `database/`        | migration·role grant·credential smoke operator script와 그 계약 test                                        | DB 생성, credential 발급, backup 승인                           |
| `rehearsal/`       | API rehearsal 후보(`compose.api.yml`·`nginx/`)와 그 위에만 합성하는 local overlay, full-stack rehearsal     | 실제 release evidence, production DB 성능                       |
| `release/`         | 배포 계획·배포 기록·runtime manifest·공개 기록 scanner, release evidence 계약 test                          | 승인·배포 실행(CD workflow), 제품 정책                          |
| `tooling/`         | infra 정적·runtime 검사, Compose 합성 순서, image inventory·runtime hardening 원본                          | 구성 요소별 계약(그 구성 요소의 test)                           |
| `deploy/README.md` | user·백오피스 host 배포 구성 안내                                                                           | host 묶음 파일 자체(`user-host/`·`backoffice-host/`)            |
| `runbooks/`        | release, operation, incident, rehearsal 실행 절차와 evidence handoff                                        | 제품 정책과 architecture 설명                                   |

구성 요소 안은 다음처럼 둔다.

- host·image에 싣는 설정과 host script는 구성 요소 root에 둔다(예: `user-host/ingress/`, `database/*.sh`).
- 저장소에서 돌리는 생성·검사·rehearsal 도구와 그 옆 unit test는 `scripts/`, app code 없이 저장소 파일만 읽는 계약 spec은 `test/`에
  둔다. App code를 import하는 계약은 그 app의 test에 남는다(`apps/api/test/README.md`의 `test/operations`).
- 구성 요소마다 Nx project `infra-<구성 요소>`(`project.json`, tag `scope:infra`·`type:tooling`)가 있고 그 `ci:test` target이 구성
  요소의 Vitest project 하나를 돈다(`infra/vitest.config.ts`). `tooling`은 정적·runtime 검사 target(`ci:check:static`·
  `ci:check:runtime`)도 둔다.

`tooling/image-inventory.json`은 외부 image와 그 pin을 소유한 owner 파일 목록이다. Tag와 digest는 owner 파일(Dockerfile·Compose·
workflow)이 갖고 Renovate가 갱신한다. `tooling/runtime-hardening.json`, `tooling/compose-profiles.json`은 각각 runtime hardening,
Compose 합성 순서의 machine-readable source of truth다.

## Test

```sh
pnpm --dir infra test                                    # 구성 요소 test 전부(Vitest projects)
pnpm --dir infra exec vitest run --project <구성 요소>  # 구성 요소 하나(CI `infra-<구성 요소>:ci:test`와 같음)
pnpm --dir infra lint                                    # 계약 spec lint(type-checked, API와 같은 기준)
pnpm --dir infra typecheck
```

- CI는 `infra-tests` 행이 구성 요소 test와 `infra` package의 lint·typecheck를, `infra-checks` 행이 `tooling`의 정적·container
  config 검사를 돈다. 이 행을 고르는 경로와 계약 spec이 읽는 저장소 파일의 목록은
  [CI surface ownership](../docs/development/ci/ci-surface-ownership.md#infra-계약-입력)이다.
- Test는 저장소 root를 자기 파일 위치에서 계산하므로 어느 디렉터리에서 돌려도 같다.
- 계약 spec이 저장소 파일을 새로 읽으면 같은 PR에서 `nx.json`의 `infraContractReads` named input을 갱신한다.
  `scripts/ci/lanes/target-inputs.test.mjs`가 spec의 경로 literal에서 읽기를 계산해 그 input과 양쪽으로 대조한다.
- `infra` package가 의존하는 project는 lint 설정 package `@repo/eslint-config`뿐이다(`package.json` devDependency). 최상위
  `e2e/`에 의존하는 project가 없는지는 e2e project의 `ci:graph-boundary` target이 graph로 검사한다
  (`scripts/ci/lanes/project-graph-boundary.mjs`).
- `pnpm infra:check:static`은 구성 요소 test 전부와 정적 검사를 local에서 함께 돈다. `pnpm infra:rehearsal:lightsail-secrets`는
  API의 secret 전달 spec과 함께 `release`의 release surface 검사(`release/test/release-surface-secrets.spec.ts`)를 실행한다.

## 시작 위치

- 로컬 환경 선택·자원·검증 경계: [`runbooks/rehearsal/local-environments.md`](./runbooks/rehearsal/local-environments.md)
- 로컬 full-stack 검증: [`rehearsal/README.md`](./rehearsal/README.md)
- runtime candidate 구성: [`deploy/README.md`](./deploy/README.md)
- 관측 configuration: [`observability/README.md`](./observability/README.md)
- DB operator script: [`database/README.md`](./database/README.md)
- 실제 배포 준비: [`runbooks/release/production-release-readiness.md`](./runbooks/release/production-release-readiness.md)
- 지금 적용한 운영 환경과 서버 비용: [`docs/deploy/README.md`](../docs/deploy/README.md)

## 불변 규칙

1. Rehearsal overlay와 stress policy를 production candidate에 자동 합성하지 않는다.
2. Container startup은 migration, role grant, fixture seed를 실행하지 않는다.
3. Provider secret과 실제 endpoint를 tracked file이나 evidence template에 기록하지 않는다.
4. Local evidence를 실제 target release evidence로 승격하지 않는다.
5. 생성 결과는 `.artifacts/` 또는 CI artifact storage에 두고 `infra/`에 쓰지 않는다.
