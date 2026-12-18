# API Sentry managed release readiness

## 목적

사용자 API(NestJS)의 Sentry 오류·표본 trace를 운영에서 켜고, 켠 판을 확인하고, 끄는 절차다. SDK 설정·수집 금지 항목·
가림은 [운영 관측 정책](../../../../../docs/policies/operational-observability.md)과 `apps/api/src/platform/observability/sentry/`가
소유한다. 계정 쪽 privacy 설정, managed smoke, privacy 음성 확인, owner 중복 확인 순서는
[Web Sentry readiness](../web-sentry/readiness.md)를 API에 그대로 쓰고, 이 문서는 API가 다른 곳만 적는다.

## 현재 repository 상태

- API image는 `api-cd.yml`이 build 인자 `SENTRY_RELEASE`로 배포 commit SHA를 넣는다. API runtime manifest는 `packages` 종류라
  release 인자가 배포 판정을 바꾸지 않는다.
- DSN은 GitHub와 image에 두지 않는다. API secret 묶음(Secrets Manager)의 선택 key `SENTRY_DSN`이고(`apps/api/docker/secret-mount.contract.json`의
  `optionalFiles`), 배포 document가 host에 깔린 `secret_bundle.py`로 다른 key처럼 release 디렉터리에 0400 파일로 쓴다. 그 파일이
  없거나 비면 SDK는 켜지지 않는다.
- Image build가 `dist`에 debug ID를 넣고 `.map`을 실행 image에서 지운다. `api-cd.yml` build job이 같은 builder·build 인자로
  `source-maps` target을 꺼내 보존 1일 workflow artifact로 두고, `sentry-upload` environment의 upload job이 lockfile의 `@sentry/cli`
  판으로 project `SENTRY_API_PROJECT`의 release(commit SHA)에 올린다. Token이 없으면 올리지 않고 성공하고, 배포는 upload job을
  기다리지 않는다.
- 현재 component 상태는 계정과 배포 target이 준비되어 DSN key와 managed smoke를 기다리는 `READY_FOR_VALIDATION`이다.

## 켜는 순서

선택 key를 모르는 앞 판 document와 `secret_bundle.py`는 `SENTRY_DSN`이 든 묶음을 여분 key로 거부한다. 그래서 순서를 바꾸지
않는다.

1. 이 문서를 담은 `dev → main` 승격을 merge한다. CD는 `main` push에서만 돈다. 백오피스 배포 document 생성본도 바뀌어 백오피스
   CD가 함께 깨어난다.
2. Sentry 화면에서 아래 [경보와 수집 제한](#경보와-수집-제한) 값을 두고 운영자 2FA 적용 여부를 확인한다.
3. 설치 도구(`secret_bundle.py`·contract)를 담은 host 도구 document를 먼저 보낸 뒤([Host 도구 document](../../api-stage-deploy.md#host-도구-document))
   AWS의 API 배포·백오피스 배포 document 새 버전을 기본으로 둔다
   ([API 배포 명령](../../../../user-host/README.md#api-배포-명령ssm-document), 새 버전을 만들고 기본 버전으로 두는 방법은
   [API 단계 배포](../../api-stage-deploy.md#첫-실행-전-owner-확인) 4).
4. API secret 묶음에 선택 key `SENTRY_DSN`을 넣는다(값은 NestJS project의 Client Keys DSN). 값은 어디에도 적지 않는다.
5. API CD 배포를 승인한다. `verify-api-secret-bundle.sh`가 필수 key 모두와 선택 key만 있음을 확인한다.
6. 아래 확인 항목을 [API Sentry evidence](./evidence.md) 형식으로
   [실제 값의 기록 위치](../../production-release-evidence.md#실제-값의-기록-위치)에 남긴다. 단계 배포는
   [단계 배포 기록](../../production-release-evidence.md#단계-배포-기록)의 `components`에 남긴다.

## 경보와 수집 제한

Developer 요금제 한도(오류 월 5,000건, span 월 5M) 안에 두고, 경보는 email만 쓴다(Slack 경보는 요금제에 없음). Web·API
project에 같은 값을 둔다.

| 항목               | 값                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 새 issue 경보      | 우선순위가 high인 새 issue와 기존 issue만 운영자 email(조직을 만들 때 켠 기본 경보). 그 밖의 새 issue에는 이 경보가 email을 보내지 않아 Sentry issue 목록에서 봄 |
| 빈도 경보          | 같은 issue가 1시간에 100건을 넘으면 email                                                                                                                        |
| 재발 경보          | 해결로 둔 issue가 다시 생기면 email                                                                                                                              |
| Spike protection   | 조직 설정에서 켬                                                                                                                                                 |
| DSN key rate limit | key마다 1분에 30건                                                                                                                                               |
| Quota 알림         | 조직 구독 알림(사용량 경고)을 운영자 email로 받음                                                                                                                |
| IP 저장            | 조직 설정에서 끔                                                                                                                                                 |
| 지역 정보 가림     | 조직 설정의 고급 가림 규칙 `[Remove] [Anything] from [$user.geo.**]`(dataset Errors·Transactions·Attachments)                                                    |

한도에 닿으면 수집만 멈추고 사용자 요청은 영향을 받지 않는다. Quota 압박이 이어지면 performance sample을 먼저 낮춘다.

SDK가 접속 IP를 추정하지 않게 보내도 Sentry는 전송 IP로 지역을 계산해 오류 event의 `user.geo`에 붙인 뒤 IP만 버린다. IP 저장을 끈
것만으로는 지역 정보가 남으므로 조직 가림 규칙으로 지운다. 조직 하나에 두는 규칙이라 Web·API project에 함께 걸린다.

## 확인 항목

- 배포한 image의 release(commit SHA)와 Sentry release가 같다.
- Server synthetic exception 1건이 그 release·environment로 조회되고 stack이 원본 `src` file/line으로 해석된다.
- 표본 trace가 bounded route로 남는다.
- event·span에 header·cookie·body·IP·지역 정보·오류 메시지 원문·경로 속 식별자·local variable·source context가 없다.
- 조직 설정의 IP 저장·생성형 AI 기능이 꺼져 있고, 지역 정보 가림 규칙이 위 표와 같다.
- Web·API project마다 저장된 synthetic 오류 event 1건에 IP가 없고 `user.geo`에 채워진 값(도시·국가·지역)이 없다. SDK 기록 test는
  SDK가 보내는 내용만 보므로 Sentry 서버가 붙이는 값은 잡지 못한다. 켤 때와 조직 privacy 설정·가림 규칙을 바꾼 뒤에 Sentry에 저장된
  event로 확인하고, 채워진 key가 있는지만 남기고 값은 기록하지 않는다.
- Sentry provider 실패가 API 응답을 실패시키지 않는다.

Synthetic error는 실제 사용자 데이터를 쓰지 않는다. DSN 전체 값, token, raw event payload는 기록하지 않는다.

## Kill switch와 되돌림

API에는 runtime flag가 없다. 끄는 것은 API secret 묶음에서 `SENTRY_DSN` key를 빼고 재배포하는 것이다. Sentry 변경 전체를
되돌릴 때도 이것이 먼저다. DSN key를 뺀 묶음이 배포된 뒤에만 AWS document 둘의 기본을 앞 판으로 돌리고, 그 앞 판이
설치 도구를 host에서 읽는 판이면 host 도구도 같은 앞 판 document 버전으로 다시 보낸다([Host 도구 document](../../api-stage-deploy.md#host-도구-document)).
Sentry project 정리는 Owner가 한다.

## 중단 조건

- DSN key를 넣기 전에 host 도구를 새 판으로 다시 보내지 않았거나 document 새 버전이 기본이 아님
- release가 image와 Sentry에서 다름
- 수집 표본에 위 금지 항목이 있음
- token이 image·artifact·log에 있음
- Provider 장애가 사용자 요청을 실패시킴

전체 release의 판정은 [aggregate evidence](../../production-release-evidence.md)에서만 한다.
