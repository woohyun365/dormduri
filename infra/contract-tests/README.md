# Infra 계약 test

App code를 import하지 않고 저장소 파일(infra·문서·workflow·app 배포 입력)만 읽어 배포·관측·DB 운영 계약을 확인하는 test의
project다(Nx project `infra-contract-tests`). API 안에 있던 계약 spec 가운데 API code가 필요 없는 것을 옮겼다
(`apps/api/test/README.md`의 `test/operations` 범위). App code를 import하는 운영 계약은 그 app의 test에 남는다.

## 실행

```sh
pnpm --dir infra/contract-tests lint
pnpm --dir infra/contract-tests typecheck
pnpm --dir infra/contract-tests test
```

- CI에서는 `ci.yml`의 static profile job이 `infra-contract-tests` 행으로 lint, typecheck, test target을 실행한다(옮기기 전에는 API
  lint와 test typecheck가 이 spec을 검사했다. lint 규칙은 API와 같은 type-checked 기준이다). 이 행을 고르는 경로와 이 project가 읽는 project 밖 파일의 목록은
  [CI surface ownership](../../docs/development/ci/ci-surface-ownership.md#infra-계약-입력)이다.
- Spec은 저장소 root를 작업 디렉터리의 두 단계 위로 계산하므로 이 디렉터리에서 실행한다(위 명령, `pnpm --dir`).
- `pnpm infra:rehearsal:lightsail-secrets`는 API의 secret 전달 spec과 함께 이 project의 release surface 검사
  (`operations/platform/release-surface-secrets.spec.ts`)를 실행한다.

## 배치

| 디렉터리               | 계약                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `operations/database/` | DB script의 TLS·접속 계약                                                 |
| `operations/platform/` | 배포 image·compose·SSM, secret bundle, backup drill, 관측 stack·경보 계약 |
| `operations/release/`  | release evidence 문서 구조와 관측 release evidence                        |

- 새 spec이 저장소 파일을 새로 읽으면 같은 PR에서 `nx.json`의 `infraContractReads` named input을 갱신한다.
  `scripts/ci/lanes/target-inputs.test.mjs`가 spec의 경로 literal에서 읽기를 계산해 그 input과 양쪽으로 대조한다.
- 이 project가 의존하는 project는 lint 설정 package `@repo/eslint-config`뿐이고(`package.json` devDependency), 어떤 project도
  이 project에 의존하지 않는다. `packages/eslint-config/**`는 모든 project의 lint input이라 바꾸면 모든 행이 돈다.
  최상위 `e2e/`에 의존하는 project가 없는지는 e2e project의 `ci:graph-boundary` target이 graph로 검사한다
  (`scripts/ci/lanes/project-graph-boundary.mjs`).
