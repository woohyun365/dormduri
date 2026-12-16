# 합성 계정 document: 입력 거부·host lock·API 기록 없음과 가짜 docker 위의 one-off 결과(성공·거부·앱 입력 거부·실패)를
# 차례로 실행한다. 판정 줄은 exit, compose 호출 여부(docker), one-off 인자(args), CLI 성공 줄(event)과 마지막 RESULT 줄이고,
# 마지막 줄은 메일 주소·hash가 SSM 출력·host log에 나오지 않았는지다.
set -u
. /work/common.sh
install -m 0755 /work/stubs/aws /usr/local/bin/aws
install -m 0755 /work/stubs/docker-synthetic /usr/local/bin/docker
state=/opt/dormduri/state
api_state=${state}/api
EMAIL=success+harnesslabel0123456789ab@simulator.amazonses.com
SALT=$(printf '%22s' '' | tr ' ' s)
DIGEST=$(printf '%43s' '' | tr ' ' h)
HASH="\$argon2id\$v=19\$m=19456,t=2,p=1\$${SALT}\$${DIGEST}"
run() {
  local name=$1 code docker args event
  shift
  : >/tmp/docker.log
  : >/tmp/synthetic-args.log
  env "$@" bash /work/deploy.sh >/tmp/out 2>/tmp/err
  code=$?
  cat /tmp/out /tmp/err >>/tmp/seen
  docker=no
  grep -q '^docker compose ' /tmp/docker.log && docker=yes
  args=none
  if [ -s /tmp/synthetic-args.log ]; then
    case "$(cat /tmp/synthetic-args.log)" in
      "create --slot cron --email ${EMAIL} --hash ${HASH}") args=create-cron ;;
      "reset-password --email ${EMAIL} --hash ${HASH}") args=reset ;;
      *) args=other ;;
    esac
  fi
  event=no
  grep -q '^{"event":"synthetic_account_' /tmp/out && event=yes
  printf 'case=%s exit=%s docker=%s args=%s event=%s out=%s\n' "${name}" "${code}" "${docker}" "${args}" "${event}" \
    "$(result_line /tmp/out)"
}
ok() { run "$1" SSM_action="$2" SSM_slot="$3" SSM_email="${EMAIL}" SSM_passwordHash="${HASH}" "${@:4}"; }
ok action bogus cron
ok create-without-slot create none
ok reset-with-slot reset-password cron
run email SSM_action=create SSM_slot=cron SSM_email=success+short@simulator.amazonses.com SSM_passwordHash="${HASH}"
run hash-parameters SSM_action=create SSM_slot=cron SSM_email="${EMAIL}" SSM_passwordHash="${HASH/m=19456/m=65536}"
run hash-newline SSM_action=create SSM_slot=cron SSM_email="${EMAIL}" SSM_passwordHash="${HASH}"$'\nx'
mkdir -p "${state}"
(
  exec 9>"${state}/lock"
  flock -n 9
  touch /tmp/held
  sleep 4
) &
while [ ! -e /tmp/held ]; do sleep 0.1; done
ok locked create cron
wait
ok no-current create cron
install -d -m 0700 "${api_state}"
printf 'recordFormat=2\napi=%s\napi-migrate=%s\nobservability-config=%s\nfragment=%s\nsecretRelease=api-recorded\n' \
  "$(pair 1)" "$(pair f)" "$(pair c)" /opt/dormduri/releases/api/api-recorded/compose.yml >"${api_state}/current"
ok api-record create cron
install -d /opt/dormduri/releases/api/api-recorded
printf 'services: {}\n' >/opt/dormduri/releases/api/api-recorded/compose.yml
ok created create cron
ok reset reset-password none
ok refused create cron SYNTHETIC_EXIT=2
ok app-input create cron SYNTHETIC_EXIT=64
ok one-off create cron SYNTHETIC_EXIT=1
# 누설: 메일 주소와 hash는 one-off 인자로만 가고 SSM 출력(표준 출력·오류)과 host log에는 없어야 한다.
leak_email=no
leak_hash=no
grep -qF "${EMAIL}" /tmp/seen "${state}"/*.log 2>/dev/null && leak_email=yes
grep -qF "${DIGEST}" /tmp/seen "${state}"/*.log 2>/dev/null && leak_hash=yes
printf 'case=synthetic-leak exit=0 email=%s hash=%s out=none\n' "${leak_email}" "${leak_hash}"
