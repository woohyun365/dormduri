#!/usr/bin/env bash
# dormduri-api-host-tools 본문(API 배포가 쓰는 secret 설치 도구 설치). Owner가 자기 관리 권한으로 SSM Run Command를 보낸다(CD
# role은 이 document를 보낼 수 없다, infra/aws/scripts/policy-templates.mjs). infra/user-host/scripts/ssm-document.mjs가 이 파일과
# ../ssm/secret_bundle.py, apps/api/docker/secret-mount.contract.json으로 dormduri-api-host-tools.json을 만든다. 파라미터는 없다.
# 두 파일을 root 전용 경로에 원본 바이트 그대로 쓴다. API 배포 document는 두 파일의 sha256을 자기 판과 대조하고, 다르면 secret을
# 꺼내기 전에 reason=host-tools로 멈춘다. 두 파일 가운데 하나라도 바꾼 판이 merge되면 API 배포 전에 다시 보낸다.
# 표준 출력에는 RESULT 줄만 쓴다. 종료 코드: 0 성공, 1 실패, 75 다른 배포가 실행 중(host lock).
set -euo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

state=/opt/dormduri/state
log=${state}/host-tools.log
tools=${state}/api/tools
document_source=__DOCUMENT_SOURCE_SHA256__

say() {
  local line
  line="$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
  printf '%s\n' "${line}"
  printf '%s\n' "${line}" >>"${log}"
}

# host lock: 배포 document와 같은 lock이라 배포 중에는 바꾸지 않는다.
install -d -m 0700 "${state}" "${state}/api" "${tools}"
exec 9>"${state}/lock"
if ! flock -n 9; then
  echo "RESULT=locked action=install"
  exit 75
fi
say "START action=install documentSource=${document_source}"

cat >"${tools}/secret_bundle.py.tmp" <<'PY'
#__SECRET_BUNDLE_PY__
PY
cat >"${tools}/secret-mount.contract.json.tmp" <<'JSON'
#__SECRET_CONTRACT_JSON__
JSON
if ! sha256sum --check --status 2>/dev/null <<SUMS; then
__SECRET_BUNDLE_SHA256__  ${tools}/secret_bundle.py.tmp
__SECRET_CONTRACT_SHA256__  ${tools}/secret-mount.contract.json.tmp
SUMS
  rm -f "${tools}/secret_bundle.py.tmp" "${tools}/secret-mount.contract.json.tmp"
  say "RESULT=failed action=install reason=digest"
  exit 1
fi
mv -f "${tools}/secret_bundle.py.tmp" "${tools}/secret_bundle.py"
mv -f "${tools}/secret-mount.contract.json.tmp" "${tools}/secret-mount.contract.json"
say "RESULT=succeeded action=install"
