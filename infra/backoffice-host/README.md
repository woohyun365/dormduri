# Backoffice host

`infra/backoffice-host`는 백오피스 host에 올리는 묶음과 그 계약 도구를 소유한다. 백오피스 app image(API·Web)의 Dockerfile과 image
입력은 `apps/backoffice-api/docker/`·`apps/backoffice-web/docker/`가, user host 묶음은 [`infra/user-host/`](../user-host/README.md)가
소유한다.

```text
infra/backoffice-host/
├── compose.yml                      # admin ingress·backoffice-web·backoffice-api·one-off 둘(bootstrap-owner·owner-recovery)·Alloy
├── ingress/                         # admin ingress image: Dockerfile, nginx.conf
├── alloy/                           # 백오피스 관측 설정 image: Dockerfile, config.alloy(user host 수신 gateway로 보냄), compose.images.yml(Alloy 판)
├── ssm/                             # lib.sh·deploy.sh·bootstrap-owner.sh·owner-recovery.sh(원본)와 document 생성본 셋
└── scripts/                         # SSM document 생성기·실행 harness, compose·ingress·CD 계약 검사와 그 test
```

## 백오피스 host 묶음

백오피스 host(user host와 따로 둔 Lightsail 2 GB instance)에 올리는 묶음이다(backoffice-foundation D-BF2·D-BF13·D-BF15·D-BF16). 배포
절차·운영자 접속·경보 대응은 [백오피스 단계 배포](../release/runbooks/backoffice-stage-deploy.md)가 소유한다.

- Compose project `dormduri-backoffice`(`compose.yml`): admin ingress(`ingress`, nginx), `backoffice-web`
  (Next.js standalone, `apps/backoffice-web/docker/Dockerfile`), `backoffice-api`(`apps/backoffice-api/docker/Dockerfile`, migration 없음), one-off
  `bootstrap-owner`(profile `bootstrap`)와 `owner-recovery`(profile `owner-recovery`, 둘 다 같은 API image, log driver none), Alloy(profile `observability`, Docker socket·host 경로
  읽기 전용). Alloy 설정과 Alloy image 판은 백오피스 관측 설정 image(`alloy/Dockerfile`, FROM scratch, build context
  `alloy/`: `config.alloy`와 판 조각 `compose.images.yml`)가 싣고, 배포 document의 관측 단계만 펼친 판 조각을 compose 뒤에
  넘기고 profile을 켠다(앱 rollout과 두 one-off는 판 조각 없이 Alloy를 profile 밖에 둔다).
- Host publish는 admin ingress의 `127.0.0.1:4300 → 8080` 한 줄뿐이다. 운영자는 SSM 포트 포워딩으로 `http://localhost:4300`에
  닿는다. Admin ingress는 Host가 정확히 `localhost:4300`일 때만 Web에 넘기고(다른 Host 421), Host를 port까지 그대로, Origin·
  Sec-Fetch-*·Cookie를 받은 그대로 넘기며 forwarding header를 비운다. 접속 log에는 주소·query string을 쓰지 않는다.
- Network는 고정 subnet 넷이다: `backoffice-publish`(10.217.20.0/28, ingress의 publish), `backoffice-front`(10.217.21.0/28,
  internal, ingress↔Web), `backoffice-app`(10.217.22.0/28, internal, Web↔API), `backoffice-egress`(10.217.23.0/28, API·one-off·
  Alloy의 RDS·AWS·user host 수신 경로). User host 대역(10.217.10~12.0/28)·Docker 기본 pool·AWS 기본 VPC와 겹치지 않는다.
- Secret은 Secrets Manager `/dormduri/production/backoffice` 하나를 host role이 꺼내 release마다 파일로 둔다: key 열둘
  (`/opt/dormduri/secrets/backoffice/releases/<release>`, UID 10001 소유 0400, 디렉터리 0500, API container는 그 가운데 열만 파일 단위로
  mount)과 Alloy가 읽는 셋의 사본(metrics token, 수신 주소·token, `.../observability/<release>`, root 소유 0400). contract는 `apps/backoffice-api/docker/secret-mount.contract.json`이다.
- Host 경로: `/opt/dormduri/state`(root 0700, 기록 `current`·`previous`·lock·host log, Alloy가 mount하는 설정 디렉터리 목록
  `observability`), `/opt/dormduri/releases/backoffice/<release>`(compose·기록 사본. `recordFormat=2` 전 release는 옆 `alloy/`에 Alloy 설정),
  `/opt/dormduri/observability/config/<digest>/`(관측 설정 image를 펼친 Alloy 설정과 판 조각). 기록은 `recordFormat=2`부터 관측
  설정 digest 줄을 갖고, 그 줄이 없는 옛 기록도 읽는다(앱 image만 되돌리고 관측 설정은 지금 것).
- Document 셋(`ssm/`, 생성기 `infra/backoffice-host/scripts/ssm-document.mjs`, `--check`로 생성본 대조):
  `dormduri-backoffice-deploy`(입력 `action`과 digest 넷 `backofficeApiDigest`·`backofficeWebDigest`·`backofficeIngressDigest`·
  `backofficeObservabilityConfigDigest`),
  `dormduri-backoffice-bootstrap-owner`(입력 email·표시 이름, Owner만 보낸다)와 `dormduri-backoffice-owner-recovery`(입력
  `action` 둘 가운데 하나와 email, Owner만 보낸다. [앱 밖 owner 명령](../release/runbooks/backoffice-stage-deploy.md#앱-밖-owner-명령)).
  세 document는 같은 host lock을 쓴다. Deploy document는
  Docker Engine 하한(28, iptables backend, loopback 보호를 끄는 설정 없음)을 먼저 보고, rollout 뒤 host 안 smoke(API 안의 DB 접속
  확인과 [조회 비밀 확인](../release/runbooks/backoffice-stage-deploy.md#조회-비밀-확인) 포함)가 실패하면 직전 묶음으로 되돌린다.
- 검사: compose 계약 `infra/backoffice-host/scripts/compose-contract.mjs`(publish 한 줄·hardening·network·secret mount, validate-compose가
  실제 render에 적용), document 실행 harness `ssm-document-runtime.mjs`, admin ingress runtime smoke `ingress-smoke.mjs`, workflow 계약
  `backoffice-cd-contract.test.mjs`.
