# Architecture

장기 유지할 기술 결정과 현재 구현 경계를 기록합니다. 특정 작업의 실행 계획이나 비교 초안은
host 공통 `.plans/`, 실행 증거는 `.artifacts/`, 과거 구현 기록과 개인 참고 자료는 `.local-docs/`에 둡니다.

이 디렉터리에는 owner README나 policy만으로 설명할 수 없는 **현재 채택된 결정**만 유지합니다.
구현 위치를 찾기 위한 문서, Sprint 실행 기록, 폐기된 API·model·path는 architecture 문서로
중복 관리하지 않습니다.

## Backend

- [비밀번호 재설정 시작 경로 timing 방어](./backend/auth/auth-reset-timing-defense.md)
- [Opaque session transport 결정](./backend/auth/jwt-vs-opaque-session-transport-decision.md)
- [Auth business failure 응답·관측 경계](./backend/business/auth-business-failure-monitoring-strategy.md)
- [Backend domain data ownership](./backend/domain-data-ownership.md)
- [Runtime composition and process state](./backend/runtime-composition-and-process-state.md)

## Data

- [Campus·season·dormitory operation schema](./data/campus-season-and-dormitory-operation-schema.md)
- [Date-only 정규화 규칙](./data/date-only-normalization-rule.md)

## Decisions

- [Decision records](./decisions/README.md): 제품 설계·계획의 layer별 결정 기록 형식과 색인
- [FE 결정 기록](./decisions/fe.md): Domain/SWE/Web/FE layer 결정(component-architecture: renderer 중립 guard 범위·도구·import 허용 목록, route entry import 확인; rendering-boundary: React Compiler 적용; design-system: token 원본, 문구 원본, 문체, motion, 시각 품질 판정)
- [BFF 결정 기록](./decisions/bff.md): Domain/SWE/Web/BFF layer 결정(gateway-forwarding: 실시간 socket만 BFF를 거치지 않는 공개 경로, server-read-error-privacy-shaping: 공개 법적 문서의 upstream 직접 읽기와 마지막 성공본 파일)
- [BE 결정 기록](./decisions/be.md): Domain/SWE/Web/BE layer 결정(application-architecture: HTTP adapter를 NodeAdapter로)
- [DB 결정 기록](./decisions/db.md): Domain/SWE/Web/DB layer 결정(schema-modeling: 공유 DB package; migration-seed-compatibility: 앞으로만 가는 migration과 forward-fix; integrity-retention-lifecycle: group role·LOGIN user·grant 표, 주기 작업 감시, 감사 table, RPO·RTO)
- [Infra 결정 기록](./decisions/infra.md): Domain/SWE/Web/infra layer 결정(repository-structure: 한 저장소와 배포 단위 app, 배포 shell·API context 폴더와 domain library, 층별 가까운 test 위치; topology-runtime-config: 단일 host compose와 따로 둔 백오피스 host; data-durability-recovery: 관리형 자동 backup과 시점 복구; ci-cd: 승인 뒤 배포 전용 job)
- [Operations and release 결정 기록](./decisions/operations-release.md): Domain/SWE/Web/operations-release layer 결정(release-gate: 직전 digest 쌍으로 되돌림)
- [Security and privacy 결정 기록](./decisions/security-privacy.md): Domain/SWE/Web/security-privacy layer 결정(trust-authz-model: DB 권한 표와 감사·pgAudit; data-privacy-secret: Landing 방문 통계의 목적·항목·수탁자)

## Frontend

- [Action capability source of truth](./frontend/action-capability-source-of-truth.md)
- [Web infra·CI·test config 경계](./frontend/web-infra-ci-test-config.md)
- [Web 운영 관측성 경계](./frontend/web-observability.md)

## Monorepo

- [Lifestyle contract 공유 경계](./monorepo/lifestyle-contract-sharing.md)

## Platform

- [Dependency automation architecture](./platform/dependency-automation.md)
- [Monorepo CI architecture](./platform/monorepo-ci.md)
- [Production runtime topology](./platform/production-runtime-topology.md)
- [Observability topology](./platform/observability-topology.md)
- [Operations response](./platform/operations-response.md)
