# API Sentry managed release evidence

## 사용 방법

release마다 쓰는 secret-free evidence template이다. 값은 이 문서에 채우지 않고 이 형식으로
[실제 값의 기록 위치](../../production-release-evidence.md#실제-값의-기록-위치)에 남긴다. 순서는 [API Sentry readiness](./readiness.md)를
따르고, 완료된 결과는 [production-release-evidence.md](../../production-release-evidence.md)에 연결한다. 이 문서는 전체
release의 최종 `GO`를 선언하지 않는다.

## 현재 상태

| Field              | Value                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| Status             | `READY_FOR_VALIDATION`                                                                                          |
| Reason             | Sentry 조직·NestJS project, 업로드 environment와 secret, `api-cd.yml` 설정이 준비됨. DSN key와 managed smoke 전 |
| Release            |                                                                                                                 |
| Environment        |                                                                                                                 |
| Operator           |                                                                                                                 |
| Evidence timestamp |                                                                                                                 |

허용 component 상태는 `PENDING_TARGET`, `READY_FOR_VALIDATION`, `PASS`, `FAIL`, `ACCEPTED_RISK`다. 외부 준비물이 없을 때의
`PENDING_TARGET`은 실패가 아니다.

## 켜기 전 확인

| Check            | 확인 위치                    | 합격 기준                                       | Evidence identifier | Decision |
| ---------------- | ---------------------------- | ----------------------------------------------- | ------------------- | -------- |
| 경보와 수집 제한 | Sentry alert·조직 설정       | readiness 표의 값과 같음                        |                     | Pending  |
| 운영자 2FA       | Organization member settings | 적용 여부 기록                                  |                     | Pending  |
| Document 새 버전 | AWS document 기본 버전       | API·백오피스 배포 document가 선택 key를 아는 판 |                     | Pending  |
| DSN key          | API secret 묶음 key 이름     | `SENTRY_DSN` 있음(값 기록 없음)                 |                     | Pending  |

## Release·artifact evidence

| Check             | 확인 위치                                | 합격 기준                            | Evidence identifier | Decision |
| ----------------- | ---------------------------------------- | ------------------------------------ | ------------------- | -------- |
| Release 일치      | image env와 Sentry release               | 같은 commit SHA                      |                     | Pending  |
| Source-map upload | `api-cd.yml` upload job과 Sentry release | upload 성공                          |                     | Pending  |
| 실행 image `.map` | image의 API `dist`                       | `.map` 0건                           |                     | Pending  |
| Token boundary    | artifact·image·log scan                  | token 0건, token은 upload job만 읽음 |                     | Pending  |

## Managed intake evidence

| Check                      | 합격 기준                                                                            | Evidence identifier | Decision |
| -------------------------- | ------------------------------------------------------------------------------------ | ------------------- | -------- |
| Server synthetic exception | release·environment로 1건 조회                                                       |                     | Pending  |
| Symbolication              | 원본 `src` file/line                                                                 |                     | Pending  |
| Trace sample               | bounded route                                                                        |                     | Pending  |
| Privacy negative search    | header·cookie·body·IP·지역·메시지 원문·경로 식별자·local variable·source context 0건 |                     | Pending  |
| 조직 privacy 설정          | IP 저장·생성형 AI 기능 끔, 지역 정보 가림 규칙이 readiness 표와 같음                 |                     | Pending  |
| 지역 정보 부재             | Web·API project의 저장된 synthetic event에 `user.geo` 값 없음(값 기록 없음)          |                     | Pending  |
| Email 경보 도착            | synthetic issue의 email 도착                                                         |                     | Pending  |

## Fail-open·operation evidence

| Check                | 합격 기준                        | Evidence identifier | Decision |
| -------------------- | -------------------------------- | ------------------- | -------- |
| Provider failure     | API 응답 정상                    |                     | Pending  |
| Kill switch          | DSN key를 뺀 재배포에서 SDK 꺼짐 |                     | Pending  |
| Token rotation owner | 운영 책임자 기록                 |                     | Pending  |

## Component 결과

```txt
component_result: READY_FOR_VALIDATION
blocking_failures:
accepted_follow_ups:
operator:
evidence_timestamp:
```

판정 규칙은 [Web Sentry evidence](../web-sentry/evidence.md#판정-규칙)와 같다. DSN 전체 값, auth token, raw event payload, 실제
사용자 데이터는 기록하지 않는다.
