# Production runtime safety 정책

## 문서 범위

이 문서는 돔두리 production runtime이 provider나 instance 종류와 무관하게 지켜야 하는
배포 안전 불변 조건을 소유한다. 지금 적용한 운영 환경(hosting target, instance)의 설명과 실제 청구 비용은
[`infra/README.md` 운영 환경과 비용](../../infra/README.md#운영-환경과-비용), release gate가 판정에 쓰는 target 입력(container resource 값, 이후 단계
planning budget)은
[`infrastructure-target-release-readiness.md`](../../infra/release/runbooks/components/infrastructure-target/readiness.md),
실제 검증 결과의 형식과 기록 위치는
[`infrastructure-target-release-evidence.md`](../../infra/release/runbooks/components/infrastructure-target/evidence.md)와
[`production-release-evidence.md`](../../infra/release/runbooks/production-release-evidence.md)가 소유한다.

관련 기준:

- [운영 관측 정책](./operational-observability.md)
- [Production runtime topology](../architecture/platform/production-runtime-topology.md)
- [인증 정책](./authentication.md)
- [데이터 보유기간 정책](./data-retention.md)
- [법적 근거](./legal-basis.md)
- `infra/user-host/README.md`
- `infra/database/README.md`
- `infra/release/runbooks/production-release-readiness.md`
- `infra/release/runbooks/production-release-evidence.md`
- `infra/release/runbooks/release-rollback.md`

## Production release 불변 조건

1. **PRS-R1** Web/API/nginx는 immutable image와 재현 가능한 runtime config로 실행한다.
2. **PRS-R2** Production DB는 public local Compose DB가 아니라 private managed PostgreSQL endpoint를 사용한다.
3. **PRS-R3** Production secret은 code, Git, log, report, issue와 release evidence에 원문으로 남기지 않는다.
4. **PRS-R4** 인증 메일은 local stub이나 log output이 아니라 승인된 production provider를 사용한다.
5. **PRS-R5** Liveness, readiness와 metrics는 배포·복구·관측 목적에 맞게 분리한다.
6. **PRS-R6** Migration, role grant, credential smoke, rollback과 backup/restore drill을 release gate에 포함한다.
   단계 배포에서 rollback은 그 단계가 올리거나 바꾸는 구성요소에 적용하고, migration, role grant, credential smoke와
   backup/restore drill은 DB를 들이는 단계부터 적용한다(`PRS-R54`).
7. **PRS-R7** 관측 또는 부하 검증 실패와 후속 최적화 후보를 구분하고, release blocker는 evidence 없이 해제하지 않는다.
8. **PRS-R8** 사용자 제품과 BackOffice는 배포, 권한, ingress, health와 rollback 경계를 독립적으로 소유한다.

## Config·secret·KMS 경계

- **PRS-R9** 사용자 API의 production env key는 owner, category, required 여부와 secret 여부를 registry에서 추적한다. 사용자 Web은 key의 범위, required 여부와 secret 여부를 적고, 백오피스 API는 설정 schema로 확인한다.
- **PRS-R10** Production required key가 누락되거나 placeholder/default secret이 남아 있으면 fail-fast한다.
- **PRS-R11** AWS production secret origin은 Secrets Manager로 고정하고 runtime에는 필요한 값만 materialize한다.
- **PRS-R12** Lightsail production application read source는 release plane이 설치한 read-only `mounted-files`다.
- **PRS-R13** Release principal은 GitHub OIDC 임시 role이다. 배포 role은 protected environment에, image를 올리는 publish role은 `main`의 CD workflow에 묶는다. Lightsail host와 application
  container에는 장기 AWS access key를 저장하지 않는다.
- **PRS-R14** `secret origin`(Secrets Manager), `application read source`(mounted files), `release principal`(OIDC
  role)을 서로 다른 책임으로 유지한다. Release plane 안에서 secret을 꺼내는 주체는 host role(SSM이 user host와 백오피스 host에 주는 1시간
  임시 credential, host마다 자기 묶음만 읽음)이고, release principal은 배포 document를 부를 뿐 secret을 읽지 않는다.
- **PRS-R15** Secret reader, parser와 domain consumer의 책임을 분리한다.
- **PRS-R16** DB URL, token, HMAC material, verification code, raw provider error를 log나 evidence에 기록하지 않는다.
- **PRS-R17** Secret rotation owner와 rollback 절차가 없으면 production release를 진행하지 않는다.

## Production email 경계

- **PRS-R18** 인증·비밀번호 재설정 메일은 승인된 production mail adapter를 사용한다.
- **PRS-R19** Sender identity, DKIM과 production access를 실제 provider에서 검증한다.
- **PRS-R20** Verification/reset code, proof와 auth token은 sender log나 security event metadata에 원문으로 남기지 않는다.
- **PRS-R21** Provider 결과는 bounded category로 기록하고 raw provider message를 저장하지 않는다. 진단에 더하는 값은 오류 이름(영숫자 code 모양)·HTTP status·정해진 목록의 hint처럼 값의 범위가 정해진 field로 한정한다.
- **PRS-R22** Provider가 메시지를 접수한 상태와 최종 delivery, bounce, complaint를 구분한다.
- **PRS-R23** Provider 설정의 누락과 잘못된 모양은 listener 전 bootstrap failure다. 실제 발송 credential·계정·구성 세트·발신 domain은 배포가 rollout 전에 확인해 틀리면 멈춘다. 둘 다 일시적 delivery 오류와 분리한다.

## Database·migration·backup 경계

- **PRS-R24** Production DB endpoint는 private network 경계를 사용하고 public internet에 직접 노출하지 않는다.
- **PRS-R25** Migration은 app rollout 전에 단일 owner가 `prisma migrate deploy`로 한 번만 수행한다.
- **PRS-R26** Production 배포 경로에서 `prisma db push`를 사용하지 않는다.
- **PRS-R27** API container startup은 migration이나 role grant를 자동 실행하지 않는다.
- **PRS-R28** Runtime, migration, retention/disclosure, 사람 조회용 read-only와 백오피스(runtime·retention) credential은 최소 권한으로 분리한다.
- **PRS-R29** Role grant script는 password, LOGIN role 또는 membership 생성이 아니라 **schema/table privilege baseline 적용을 소유한다**.
- **PRS-R30** Migration, role grant 또는 credential smoke 실패는 rollout blocker다.
- **PRS-R31** Backup/restore drill은 release 전에 실행하고 restored DB의 migration baseline, grant와 readiness를 검증한다.
  단계 배포에는 DB를 들이는 단계부터 적용한다.
- **PRS-R32** Restore drill은 operator가 수동으로 실행한다(DB smoke는 user host의 migrate image one-off,
  API readiness는 user host의 임시 API container, 사람 조회는 백오피스 host를 거치는 SSM 포트 포워딩과 자기 사람 조회 user). RDS security group이
  user host와 백오피스 host 주소(/32 둘)만 받으므로 GitHub-hosted runner workflow는 두지 않는다. Production migration·runtime credential은 host role만
  꺼내고, 복원 instance의 생성·삭제는 Owner console이 소유한다.

## Ingress·TLS·browser transport 경계

- **PRS-R33** Public ingress는 승인된 reverse proxy가 소유하고 API container는 내부 upstream으로 둔다.
- **PRS-R34** TLS 발급·갱신 owner와 만료 경보가 없으면 release를 진행하지 않는다.
- **PRS-R35** REST CORS와 realtime origin은 wildcard가 아닌 explicit allowlist로 관리한다.
- **PRS-R36** `/internal/metrics`, DB, Prometheus, Loki, Grafana와 Alertmanager는 public internet에 직접 노출하지 않는다.
- **PRS-R37** Browser session cookie는 Web BFF가 materialize하고 API upstream은 browser `Set-Cookie` ownership을 갖지 않는다.
- **PRS-R38** Cookie는 `httpOnly`, `secure`, 승인된 `SameSite`, path를 명시하고, 수명은 만료 시각이나 browser session 가운데 하나로 정한다.
- **PRS-R39** Cross-site cookie가 필요하면 canonical host와 proxy topology를 근거로 별도 결정을 남긴다.

## Health·readiness·metrics 경계

- **PRS-R40** `GET /health`와 `GET /health/live`는 process liveness를 나타낸다.
- **PRS-R41** `GET /health/ready`는 routing 전 단일 bounded DB probe와 immutable runtime bootstrap receipt를 확인한다.
- **PRS-R42** Runtime config, required secret과 critical provider config의 있음과 모양은 listener 전 bootstrap에서 fail-fast하며 readiness 요청마다 다시 검사하지 않는다. 메일 provider 쪽의 실제 상태는 배포 전 확인(`PRS-R23`)이 본다.
- **PRS-R43** Readiness failure는 HTTP 503과 bounded code로 반환하며 secret, DB URL, raw provider error와 stack trace를 노출하지 않는다.
- **PRS-R44** 제품 도메인 운영 상태는 `/health/auth`, `/health/realtime` 같은 snapshot route로 복제하지 않고 owner-local metric과 Prometheus rule로 관측한다.
- **PRS-R45** Metrics는 token을 요구하고 ingress에 열지 않으며, 내부 network의 관측 수집기만 긁는다.
- **PRS-R46** Metric label은 bounded cardinality만 허용하고 user/email/token/IP 같은 식별자를 사용하지 않는다.

## CI·release·rollback 경계

- **PRS-R47** CI는 build, lint, typecheck, test, image와 Compose 정합성 검증을 소유하며 production deploy 권한을 갖지 않는다.
- **PRS-R48** CD는 실제 provider, registry, network, canonical host와 approval owner가 결정된 뒤 target-specific하게 구성한다.
  단계 배포의 CD는 그 단계가 올리거나 바꾸는 구성요소의 이 입력이 정해지면 그 단계 범위로 구성할 수 있다. DB change
  ownership은 DB를 들이는 단계가 그 단계 CD 전에 정한다.
- **PRS-R49** Release 준비는 `infra/release/runbooks/production-release-readiness.md`에서 시작한다.
- **PRS-R50** 최종 `GO`, `NO_GO`, `GO_WITH_FOLLOW_UP` 판정은 `infra/release/runbooks/production-release-evidence.md`만 소유한다.
- **PRS-R51** 최종 판정 입력이 아직 다 모이지 않았으면(실제 target 입력이 없거나 단계 배포가 진행 중이면) 실패로 바꾸지 않고
  `PENDING_TARGET`로 유지한다. 단계 배포는 최종 판정을 선언하지 않는다.
- **PRS-R52** Rollback은 previous safe image와 traffic recovery를 우선하며 DB 영향은 자동 down migration이 아니라 backup/PITR restore escalation으로 판단한다. 복원하면 트래픽을 열기 전에 복원 시점 뒤의 탈퇴를 다시 적용한다([data-retention.md](./data-retention.md) `DR-R14`).
- **PRS-R53** Release/incident evidence에는 secret-free identifier와 bounded 결과만 남긴다.

## Release blocker와 follow-up

**PRS-R54** 다음 항목은 release blocker다. 단계 배포(최종 판정 전에 일부 구성요소만 production에 올리거나 바꾸는
rollout)에는 그 단계가 올리거나 바꾸는 구성요소의 항목을 적용하고, DB 항목(migration·role grant·credential smoke 실패,
backup restore 미검증)은 DB를 들이는 단계부터 적용한다. 최종 release에는 모든 항목을 적용한다.

- critical config 또는 secret 누락과 placeholder secret 사용
- production stub mail sender 또는 provider config failure
- migration, role grant, credential smoke 또는 readiness 실패
- DB·metrics·관측 port의 public exposure
- TLS, canonical host, CORS, cookie 또는 trusted proxy 불일치
- **backup restore 미검증**
- rollback owner 또는 secret-free evidence 부재

**PRS-R55** 성능 최적화, instance 상향, Redis, multi-node, Multi-AZ/read replica, WAF/CDN 또는 managed
observability 전환은 기본적으로 follow-up이다. 다만 release smoke에서 실제 SLO 실패나 장애로 관측되면
blocker로 승격한다.

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                                                              | 관련 범위                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 2026-06-17 | API·managed PostgreSQL 배포 준비, secret, mail, DB, ingress, readiness, backup과 rollback 안전 기준을 신설했다.                                                                        | production runtime safety |
| 2026-08-06 | Production target 미확정 상태를 `PENDING_TARGET`로 다루고 CI와 CD의 책임을 분리했다.                                                                                                   | release responsibility    |
| 2026-08-11 | 변동 가능한 topology·비용·resource·rehearsal evidence를 architecture와 release handoff로 분리했다.                                                                                     | documentation ownership   |
| 2026-08-12 | Lightsail production의 Secrets Manager origin, OIDC release principal, mounted-file application read source를 확정했다.                                                                | secret delivery           |
| 2026-11-01 | 문서 범위 문장의 옛 제품 이름을 서비스 이름 돔두리로 바꿨다(불변 조건·범위 서술 변경 없음)                                                                                             | service name (#803)       |
| 2026-11-02 | 규칙 id(`PRS-R1`~`PRS-R55`)를 붙이고 단계 배포 적용 범위와 넓힌 `PENDING_TARGET`, `docs/deploy/` 소유 나눔을 반영했다.                                                                 | stage rollout (#699·#700) |
| 2026-11-10 | `PRS-R14`에 release plane 안의 secret reader가 host role이고 release principal은 secret을 읽지 않는다는 문장을 더했다.                                                                 | secret delivery (#886)    |
| 2026-11-11 | `PRS-R32`의 restore drill 경로를 GitHub-hosted runner workflow에서 user host 경유 수동 실행(credential은 host role)으로 바꿨다.                                                        | restore drill (#894)      |
| 2026-11-22 | `PRS-R32`의 RDS security group 문장에 백오피스 host 주소를 더했다(runner가 닿지 않는다는 뜻은 그대로).                                                                                 | backoffice host (#974)    |
| 2026-11-24 | `PRS-R32`의 사람 조회 경로를 백오피스 host 경유로 적고(user host 경유는 관리 permission set의 Deny로 막음) 주절의 user host 경유를 뺐다. `PRS-R14` host role에 백오피스 host를 더했다. | backoffice stage (#82)    |
| 2026-12-17 | `PRS-R21`에 진단에 더하는 값을 오류 이름(code 모양)·HTTP status·정해진 hint처럼 범위가 정해진 field로 한정한다는 문장을 더했다.                                                        | SES 진단 (#820)           |
| 2027-01-02 | 배포와 publish role, 메일 설정을 확인하는 때, 지표 경로, cookie 수명, 복원 뒤 다시 적용을 지금 동작대로 적는다. 환경 값 목록의 범위를 적는다(Owner 확인)                               | #1711                     |
