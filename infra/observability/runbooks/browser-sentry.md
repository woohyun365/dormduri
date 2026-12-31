# Web Sentry managed observability runbook

## 범위와 owner

Sentry는 Web browser runtime error, unexpected Next.js server/edge exception, 표본 span(요청·FE 동작·BFF 내부)과 Core Web Vitals를 소유한다. BFF structured log(성공 25%·오류 100%)의 outcome·latency·request correlation은 container stdout → Alloy → Loki → Grafana가 소유한다. 제품 funnel, Session Replay, DOM autocapture, 사용자 식별은 수집하지 않는다.

## Account-free 구현 검증

외부 계정·DSN·token 없이 CI가 Web 행을 고른 PR마다 검증한다(`web-unit` 행의 `src/observability/sentry/__tests__` 등, `web` 행의
`ci:sentry:verify` target, 로컬 `pnpm web:sentry:verify-build`). 이 검증은 다음을 확인한다.

- client/node/edge 설정 선택과 production evidence gate
- privacy scrub, 같은 Error 중복 방지, provider rejection fail-open
- performance 0/10%/100% sampling과 bounded route group
- Sentry SDK 외부 feature import 금지
- upload gate를 닫은 production build의 source map 부재

Storybook 정적 산출물에 외부 Sentry intake 설정이 없는지는 자동 검사가 없다. CI는 Web Storybook target을 고르는 변경에서만
Storybook을 build하고 그 산출물을 검사하지 않는다.

Gate를 연 build는 CI 검사 행이 없다. 같은 build 인자로 `docker build --target source-maps --output <디렉터리>`로 꺼낸
산출물과 실행 image의 `.next`를 `node infra/observability/scripts/sentry/check-build.mjs --exported=<디렉터리> --runtime=<디렉터리>`로
본다(실행 산출물 `.map` 0, 꺼낸 browser·server `.map`과 그 JS의 debug ID 짝).

이 결과는 managed intake나 source-map symbolication 성공을 의미하지 않는다. SDK 기록 test는 SDK가 보내는 내용만 보므로 Sentry 서버가
전송 IP로 계산해 붙이는 지역 정보(`user.geo`)도 잡지 못한다. 그 값은 조직 가림 규칙으로 지우고 저장된 synthetic event로 확인한다
([API Sentry readiness의 확인 항목](../../release/runbooks/components/api-sentry/readiness.md#확인-항목)).

### 도입 때 측정값(기록)

Sentry를 도입할 때 잰 값이다. 그때 쓴 OrbStack Web Sentry rehearsal은 지웠고, 같은 값을 다시 재는 명령은 없다.

- 기준 commit `95b976b6` client static JS: raw `2,229,123B`, gzip `634,355B`
- Sentry 구현 working tree: raw `2,462,664B`, gzip `706,948B`
- 변화: raw `+233,541B` (`+10.48%`), gzip `+72,593B` (`+11.44%`)
- 그때의 OrbStack 2CPU/4GB rehearsal: `30.14s`, focused 57 tests와 build·Storybook·standalone smoke 통과

이 값은 전체 `.next/static` JS 합계이며 특정 route의 initial transfer 크기와 같지 않다. Managed performance sample은 초기 10%로 시작하고 quota 압박이나 INP regression이 확인되면 performance sample을 먼저 낮춘다.

## Production public 설정

| 설정                                           |          기본 | 책임                              |
| ---------------------------------------------- | ------------: | --------------------------------- |
| `NEXT_PUBLIC_SENTRY_ENABLED`                   |           `0` | managed capture master switch     |
| `NEXT_PUBLIC_SENTRY_DSN`                       |          없음 | public ingest DSN. secret이 아님  |
| `NEXT_PUBLIC_SENTRY_RUNTIME_ERRORS_ENABLED`    |           `1` | runtime exception kill switch     |
| `NEXT_PUBLIC_SENTRY_PERFORMANCE_ENABLED`       |           `1` | performance kill switch           |
| `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`        |         `0.1` | production initial trace sample   |
| `NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED`          |           `0` | repo privacy review evidence gate |
| `NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED` |           `0` | account/release evidence gate     |
| `NEXT_PUBLIC_WEB_RELEASE`                      | `development` | immutable release ID              |
| `NEXT_PUBLIC_WEB_OBSERVABILITY_ENVIRONMENT`    |       `local` | local/preview/production          |

`NEXT_PUBLIC_SENTRY_LOCAL_RECORDING`과 `NEXT_PUBLIC_SENTRY_RECORDING_TRANSPORT_REJECT`는 test 전용이며 production에서 사용하지 않는다.

## Build·CI secret 경계

| 설정                               | 공개 여부         | 규칙                                                                                                                  |
| ---------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| `SENTRY_SOURCE_MAP_UPLOAD_ENABLED` | server/build only | 명시적 opt-in                                                                                                         |
| `SENTRY_RELEASE_EVIDENCE_APPROVED` | server/build only | managed release evidence 완료 후 `1`                                                                                  |
| `SENTRY_ORG`, `SENTRY_WEB_PROJECT` | upload job only   | `sentry-upload` environment secret. image build에 넘기지 않음                                                         |
| `SENTRY_AUTH_TOKEN`                | secret            | Sentry Organization token(release·source map 업로드 권한만). `sentry-upload` environment secret이고 upload job만 읽음 |
| `SENTRY_RELEASE`                   | server/build only | client/server/map과 동일한 immutable ID                                                                               |

Upload token·조직·project 이름은 image build에 넘기지 않는다(`NEXT_PUBLIC_*`, Docker build ARG·secret mount, image ENV, log, evidence 파일 모두). Upload gate(build server 스위치 둘이 `1`이고 `SENTRY_RELEASE`와 `NEXT_PUBLIC_WEB_RELEASE`가 같으며 `development`가 아님)가 닫히면 debug ID를 만들지 않고, browser source map은 오픈소스 고지 파일을 쓰는 데만 읽고 `ci:build` 안에서 지우며, Dockerfile build stage는 아무것도 내보내지 않는다(Turbopack이 gate와 상관없이 만드는 server `.map`도 내보내지 않고 지운다). Dockerfile은 `SENTRY_RELEASE` 기본값을 `NEXT_PUBLIC_WEB_RELEASE`로 둔다. Gate가 열리면 build가 debug ID를 넣은 `.map`을 만들고, Dockerfile build stage가 next.config와 같은 판정 함수(`resolveSentryBuildConfig`)로 gate를 다시 확인한 뒤 `.map`과 그 짝 JS를 `source-maps` 내보내기 target으로 옮긴 뒤 실행 산출물에서 지운다. 내보낸 map에서는 원본 code(`sourcesContent`)를 지워 Sentry는 원본 file·줄까지만 보이고 code 줄(source context)은 받지 않는다. `web-cd.yml` build job은 배포 build와 같은 builder·build 인자로 그 target을 꺼내 보존 1일 workflow artifact로 두고, `sentry-upload` environment(`main`만, 승인자 없음)의 upload job이 lockfile의 `@sentry/cli` 판으로 release(commit SHA)에 올린다. Token이 없으면 올리지 않고 성공하며, 배포·tag·기록 job은 upload job을 기다리지 않는다.

## Managed release evidence

이 문서는 현재 구현과 운영 경계를 설명한다. 미래 배포 세션은 먼저 [web-sentry-managed-release-readiness.md](../../release/runbooks/components/web-sentry/readiness.md)에서 사용자 준비물과 실행 순서를 확인하고, 실제 검증 결과는 [web-sentry-managed-release-evidence.md](../../release/runbooks/components/web-sentry/evidence.md)에 secret-free evidence로 남긴다.

`web-cd.yml`은 Sentry 스위치 다섯(`NEXT_PUBLIC_SENTRY_ENABLED`·`NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED`·`NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED`·`SENTRY_SOURCE_MAP_UPLOAD_ENABLED`·`SENTRY_RELEASE_EVIDENCE_APPROVED`)을 모두 `1`로, DSN을 repository secret `SENTRY_WEB_DSN`에서 build 인자로 넘긴다. 운영 capture와 source map 업로드는 이 설정을 담은 `dev → main` 승격 배포부터 켜진다. 1~3과 경보·quota 값([API Sentry readiness의 경보와 수집 제한](../../release/runbooks/components/api-sentry/readiness.md#경보와-수집-제한), Web·API project에 같은 값)은 그 배포 승인 전에 Sentry 화면에서 확인하고, 나머지는 배포 뒤 실제 환경에서 확인한다. 확인 전 evidence 상태는 `READY_FOR_VALIDATION`이다.

1. account/project region, retention, DPA/subprocessor
2. operator role, 2FA, token owner·rotation
3. 조직 설정의 IP 저장 끔·지역 정보 가림 규칙·data scrubber, no Replay, no user identity
4. client/server synthetic event ID와 release/environment/routeGroup
5. source-map symbolication의 원본 file/line 확인
6. performance sample과 quota/alert 기준
7. kill switch, provider outage fail-open
8. CSP, build 인자 DSN과 upload job secret 전달

실제 DSN 전체 값, auth token, raw event payload, 사용자 데이터는 evidence에 기록하지 않는다. 확인에서 개인정보나 token 누출이 보이면 아래 비활성화 절차로 끈다. Repository handoff 완료를 managed release 성공으로 표현하지 않는다.

## Incident와 비활성화

1. 개인정보가 발견되면 runtime/performance master switch를 끄고 provider ingest·access·delete 절차를 시작한다. 운영 build의 스위치는
   `web-cd.yml` build 인자이므로 끄는 것은 그 인자를 `0`으로 바꾸는 PR과 배포다.
2. provider 장애면 kill switch를 적용하되 Web navigation·form·BFF 동작이 유지되는지 확인한다.
3. 특정 release에서만 오류가 증가하면 release 기준으로 범위를 좁히고 rollback을 검토한다.
4. quota 압박 시 performance sample부터 낮추며 runtime exception owner는 유지한다.
