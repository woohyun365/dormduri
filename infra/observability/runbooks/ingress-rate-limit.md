# Ingress 렌더 경로 요청 한도 runbook

## 범위

User host ingress는 Web이 화면을 그리는 렌더 경로(Landing·법적 문서·가입·로그인·계정·설정·내 정보·알림함·공지·신고 기록·차단 관리·고객센터 화면과 이미지
최적화)에 방문자 주소마다 요청 한도를 건다. 한도를 넘은 요청은 Web에 가지 않고 429 '잠시 기다려 주세요' 화면으로 끝난다.
경로·값·응답의 원본은
[user host README의 렌더 경로 요청 한도](../../user-host/README.md#렌더-경로-요청-한도)와 그 절이 가리키는 ingress 설정이다. 이
runbook은 경보를 받은 뒤 정상 방문자가 막히는지 가르고 값을 고치거나 script 속도를 맞추는 절차를 적는다.

## 경보

`IngressRenderRateLimited`(warning, `loki/rules/ingress-alerts.yml`)는 접속 log의 렌더 경로 429가 5분 창마다 하나 이상인 상태가
10분 동안 이어지면 울린다. 한도는 Web 렌더와 API 읽기를 지키려고 거는 것이므로 bot·script 하나가 걸린 것만으로는 장애가
아니다. 정상 방문자가 막히는지가 판단 기준이다.

## 확인 순서

1. Grafana Explore에서 datasource `Loki`로 렌더 경로 429를 경로별로 센다.

   ```logql
   sum by (path) (count_over_time({service="ingress"} | regexp `"[A-Z]+ (?P<path>\S+) [^"]*" (?P<status>\d{3}) ` | status="429" [10m]))
   ```

2. 429를 받은 client 주소 앞자리(접속 log가 가린 IPv4 /24·IPv6 /48 값) 수와 user agent를 본다. 주소 원본은 log에 없다.

   ```logql
   sum by (client) (count_over_time({service="ingress"} | regexp `^(?P<client>\S+) - \[[^\]]*\] "[A-Z]+ \S+ [^"]*" (?P<status>\d{3}) ` | status="429" [10m]))
   ```

3. 판단한다.
   - 앞자리 하나·user agent 하나가 대부분이고 그 앞자리의 200 행이 적으면 bot·crawler·script 하나가 걸린 것이다. 값은 그대로
     둔다. Owner 개발 script라면 아래 'script 속도 맞추기'를 따른다.
   - 여러 앞자리가 함께 걸리거나, 한 앞자리라도 여러 user agent가 정상 화면 이동 속도로 걸리면(기숙사·캠퍼스 NAT처럼 같은 주소
     뒤 여러 사람) 정상 방문자가 막히는 것이다. 아래 '값 고치기'로 간다.
4. 판단과 수를 incident 기록에 남긴다. 주소 원본·user agent 전문·요청 id는 PR·이슈·노트에 옮기지 않는다.

## 값 고치기

- 값을 고치는 PR이 먼저다. 우회 header·주소를 더하지 않는다(새면 공격에도 열림).
- 초당 수는 `infra/user-host/ingress/conf.d/dormduri.conf`의 `limit_req_zone`, burst와 동시 요청 수는
  `infra/user-host/ingress/snippets/limit-rendered.conf`다. `infra/user-host/scripts/ingress-config.test.mjs`가 값을 고정하므로
  함께 고치고, user host README 절의 값도 고친다. Ingress image smoke는 설정 값을 읽어 burst 판정 범위를 정한다.
- 배포는 `web-cd`가 ingress image를 올린다. 값이 더 나빠지면 그 배포의 직전 쌍으로 되돌린다
  ([release rollback](../../release/runbooks/release-rollback.md)).

## Script 속도 맞추기

개발·운영 script가 공개 주소의 렌더 경로를 부를 때는 한 주소에서 초당 10 요청 아래로 보내고, 429를 받으면 `Retry-After` 초만큼
기다린 뒤 다시 보낸다. 한도 위를 재야 하는 부하 측정은 그 측정 계획이 ingress 한도를 정한다.
