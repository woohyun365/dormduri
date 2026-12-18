#!/usr/bin/env bash
# dormduri-api-ses-credentials 본문(API SES 발신 credential 갱신 설치). Owner가 자기 관리 권한으로 SSM Run Command를 보낸다(CD
# role은 이 document를 보낼 수 없다, infra/aws/scripts/policy-templates.mjs). infra/user-host/scripts/ssm-document.mjs가 이 파일과
# ses-credentials-refresh.sh로 dormduri-api-ses-credentials.json을 만든다. 파라미터는 없다.
# 갱신 script를 root 전용 경로에 쓰고 systemd service·timer(부팅 1분 뒤, 그 뒤 15분마다)를 설치한 다음 한 번 바로 갱신하고 timer를
# 켠다. host가 꺼진 동안 credential(1시간)이 끝나면 첫 timer 전에 API가 집은 메일이 실패하므로, 부팅 때는 boot service가 Docker보다
# 먼저 갱신한다(SSM agent가 host role credential을 되살릴 때까지 5초마다, 최대 2분). 실패해도 Docker는 그 뒤 시작한다(순서만 정함).
# 갱신이 실패하면(발신 전용 role이나 host role의 assume 권한이 없음 등) timer를 켜지 않고 끝내며 지금 credential 파일은 그대로 둔다.
# API 배포 document는 이 디렉터리를 API container에 mount하고 rollout 전 메일 설정 확인이 credential을 읽으므로, 처음 한 번은 API 배포
# 전에 보낸다. 갱신 script·unit을 바꾼 판이 merge되면 다시 보낸다.
# 표준 출력에는 RESULT 줄만 쓰고 aws 오류는 root 전용 host log(/opt/dormduri/state/ses-credentials.log)에만 쓴다.
# 종료 코드: 0 성공, 1 실패, 75 다른 배포가 실행 중(host lock).
set -euo pipefail
umask 022
export HOME=/root
export PATH=/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

state=/opt/dormduri/state
log=${state}/ses-credentials.log
tools=${state}/api/tools
refresh=${tools}/ses-credentials-refresh.sh
unit=dormduri-api-ses-credentials
units=/etc/systemd/system
document_source=__DOCUMENT_SOURCE_SHA256__

say() {
  local line
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
  printf '%s\n' "${line}"
  printf '%s\n' "${line}" >>"${log}"
}

# host lock: 배포 document와 같은 lock이라 배포 중에는 돌지 않는다. timer의 갱신은 lock을 잡지 않는다(원자적 교체).
install -d -m 0700 "${state}" "${state}/api" "${tools}"
exec 9>"${state}/lock"
if ! flock -n 9; then
  echo "RESULT=locked action=install"
  exit 75
fi
say "START action=install documentSource=${document_source}"

cat >"${refresh}.tmp" <<'SH'
#__SES_CREDENTIALS_REFRESH_SH__
SH
chmod 0700 "${refresh}.tmp"
mv -f "${refresh}.tmp" "${refresh}"
cat >"${units}/${unit}.service" <<UNIT
[Unit]
Description=dormduri API SES sending credential refresh
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/bash ${refresh}
UNIT
cat >"${units}/${unit}.timer" <<'UNIT'
[Unit]
Description=dormduri API SES sending credential refresh every 15 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=15min
RandomizedDelaySec=30s

[Install]
WantedBy=timers.target
UNIT
cat >"${units}/${unit}-boot.service" <<UNIT
[Unit]
Description=dormduri API SES sending credential refresh before Docker starts
Wants=network-online.target
After=network-online.target
Before=docker.service

[Service]
Type=oneshot
TimeoutStartSec=120
ExecStart=/bin/bash -c 'until /bin/bash ${refresh}; do sleep 5; done'

[Install]
WantedBy=multi-user.target
UNIT

if ! bash "${refresh}" >>"${log}" 2>&1; then
  say "RESULT=failed action=install reason=refresh"
  exit 1
fi
if ! { systemctl daemon-reload && systemctl enable "${unit}-boot.service" && systemctl enable --now "${unit}.timer"; } >>"${log}" 2>&1; then
  say "RESULT=failed action=install reason=timer"
  exit 1
fi
say "RESULT=succeeded action=install"
