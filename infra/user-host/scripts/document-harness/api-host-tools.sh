# host 도구 document: 설치한 두 파일이 원본과 바이트까지 같고 root 전용(0600)인지(files), digest가 어긋난 설치가 지금 파일을 그대로 두고
# 임시 파일을 남기지 않는지, 다른 배포가 잡은 host lock에서 멈추는지 본다.
set -u
. /work/common.sh
state=/opt/dormduri/state
tools=${state}/api/tools
# BAD_SUM이면 digest 확인이 어긋난 것처럼 실패하는 sha256sum.
cat >/usr/local/bin/sha256sum <<'SH'
#!/bin/bash
[ -z "${BAD_SUM:-}" ] || exit 1
exec /usr/bin/sha256sum "$@"
SH
chmod 0755 /usr/local/bin/sha256sum
run() {
  local name=$1 code files
  shift
  env "$@" bash /work/deploy.sh >/tmp/out 2>/tmp/err
  code=$?
  files=none
  if [ -n "$(ls -A "${tools}" 2>/dev/null)" ]; then
    files=bad
    cmp -s /work/secret_bundle.py "${tools}/secret_bundle.py" && cmp -s /work/contract.json "${tools}/secret-mount.contract.json" \
      && [ "$(ls -A "${tools}" | wc -l)" = 2 ] \
      && [ "$(stat -c '%u:%a' "${tools}/secret_bundle.py" "${tools}/secret-mount.contract.json" | sort -u)" = 0:600 ] && files=ok
  fi
  printf 'case=%s exit=%s files=%s out=%s\n' "${name}" "${code}" "${files}" "$(result_line /tmp/out)"
}
run digest-mismatch-first BAD_SUM=1
run installed
run digest-mismatch-keeps-files BAD_SUM=1
printf 'old\n' >"${tools}/secret_bundle.py"
run replaces-other-version
(
  exec 9>"${state}/lock"
  flock -n 9
  touch /tmp/held
  sleep 4
) &
while [ ! -e /tmp/held ]; do sleep 0.1; done
run locked
wait
