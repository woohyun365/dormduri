# SES 발신 credential 갱신 document: 가짜 aws(assume-role)·systemctl과 실제 python3 위에서 설치·갱신 실패·timer 실패·host lock을
# 차례로 실행한다. 판정 줄은 exit, credential 파일(file: 0400·10001·credential_process JSON이면 ok), 디렉터리(dir: 0500·10001이면 ok),
# 갱신 script(script: 0700이면 ok), unit 둘(units), timer 켜기(timer)와 마지막 RESULT 줄이다. 마지막 줄은 가짜 credential 값이 SSM
# 출력·host log에 나오지 않았는지다.
set -u
. /work/common.sh
install -m 0755 /work/stubs/aws /usr/local/bin/aws
install -m 0755 /work/stubs/systemctl /usr/local/bin/systemctl
state=/opt/dormduri/state
dir=/opt/dormduri/secrets/api/ses-credentials
install -d /etc/systemd/system
run() {
  local name=$1 code file dirmode script units timer boot
  shift
  : >/tmp/systemctl.log
  env "$@" bash /work/deploy.sh >/tmp/out 2>/tmp/err
  code=$?
  cat /tmp/out /tmp/err >>/tmp/seen
  file=none
  if [ -f "${dir}/credentials.json" ]; then
    file=bad
    [ "$(stat -c '%u:%g:%a' "${dir}/credentials.json")" = 10001:10001:400 ] && python3 -I -c '
import json, sys
value = json.load(open(sys.argv[1]))
keys = ("Version", "AccessKeyId", "SecretAccessKey", "SessionToken", "Expiration")
sys.exit(0 if sorted(value) == sorted(keys) and value["Version"] == 1 else 1)
' "${dir}/credentials.json" && file=ok
  fi
  dirmode=none
  [ -d "${dir}" ] && dirmode=$(stat -c '%u:%g:%a' "${dir}")
  [ "${dirmode}" = 10001:10001:500 ] && dirmode=ok
  script=none
  [ -f "${state}/api/tools/ses-credentials-refresh.sh" ] && script=$(stat -c '%a' "${state}/api/tools/ses-credentials-refresh.sh")
  [ "${script}" = 700 ] && script=ok
  units=no
  grep -qx "ExecStart=/bin/bash ${state}/api/tools/ses-credentials-refresh.sh" /etc/systemd/system/dormduri-api-ses-credentials.service 2>/dev/null \
    && grep -qx 'OnUnitActiveSec=15min' /etc/systemd/system/dormduri-api-ses-credentials.timer 2>/dev/null && units=yes
  timer=no
  grep -qx 'systemctl enable --now dormduri-api-ses-credentials.timer' /tmp/systemctl.log && timer=yes
  # 부팅 갱신(boot): unit이 Docker보다 먼저 돌게 적혀 있고 켜졌으면 yes다(켜는 것은 부팅 때만, --now 없음).
  boot=no
  grep -qx 'Before=docker.service' /etc/systemd/system/dormduri-api-ses-credentials-boot.service 2>/dev/null \
    && grep -qx 'systemctl enable dormduri-api-ses-credentials-boot.service' /tmp/systemctl.log && boot=yes
  printf 'case=%s exit=%s file=%s dir=%s script=%s units=%s timer=%s boot=%s out=%s\n' "${name}" "${code}" "${file}" "${dirmode}" \
    "${script}" "${units}" "${timer}" "${boot}" "$(result_line /tmp/out)"
}
run assume-failure-first BAD_ASSUME=1
run installed
# 갱신 실패는 지금 credential 파일을 그대로 두고 timer를 다시 켜지 않는다.
printf 'kept\n' >/tmp/kept && cp "${dir}/credentials.json" /tmp/kept-credentials
run assume-failure-keeps-file BAD_ASSUME=1
kept=no
cmp -s "${dir}/credentials.json" /tmp/kept-credentials && kept=yes
printf 'case=failure-keeps-current exit=0 kept=%s out=none\n' "${kept}"
run timer-failure BAD_SYSTEMCTL=1
mkdir -p "${state}"
(
  exec 9>"${state}/lock"
  flock -n 9
  touch /tmp/held
  sleep 4
) &
while [ ! -e /tmp/held ]; do sleep 0.1; done
run locked
wait
cat "${state}/ses-credentials.log" >>/tmp/seen 2>/dev/null
aws_error_case 'aws-error code=AccessDenied operation=AssumeRole exit=254' /tmp/seen
found=no
grep -q fakesecretvalue /tmp/seen && found=yes
printf 'case=ses-credential-values-stay-off-output exit=0 found=%s out=none\n' "${found}"
