# API document의 무중단 전환·옛 순서·끊긴 배포 정리: 가짜 docker(api-containers.sh)에 API container 둘과 ingress가 읽어 둔 보낼 곳을
# 두고, 경우마다 새 host에서 시작한다. 판정 줄의 events는 일어난 차례다: route:<읽은 이름의 번호나 api>, start·restart·stop·rm:<번호>,
# direct:<번호>(ingress에서 직접 확인), signal:<번호>(SIGUSR2), held:<번호>(작업 잠금), smoke:<요청을 받은 번호>, wait(35초).
set -u
. /work/common.sh
. /work/api-containers.sh
install -m 0755 /work/stubs/aws /usr/local/bin/aws
install -m 0755 /work/stubs/docker-api /usr/local/bin/docker
install -m 0755 /work/stubs/python3-shim /usr/local/bin/python3
install -m 0755 /work/stubs/timeout /usr/local/bin/timeout
install -m 0755 /work/stubs/curl-api /usr/local/bin/curl
install -m 0755 /work/stubs/sleep-api /usr/local/bin/sleep
state=/opt/dormduri/state
api_state=${state}/api
secrets=/opt/dormduri/secrets/api
mode=/opt/dormduri/mode
M=$(pair f)
O=$(pair c)
sed 's|/proc/meminfo|/tmp/meminfo|' /work/deploy.sh >/tmp/deploy.sh
grep -q /tmp/meminfo /tmp/deploy.sh || echo 'case=meminfo-hook exit=1 out=missing'

fresh() {
  rm -rf "${state}" "${secrets}" /opt/dormduri/releases /opt/dormduri/observability "${mode}" "${box}" /tmp/route /tmp/ingress_old
  install -d -m 0700 "${state}"
  install -d /opt/dormduri/releases/web/web-recorded "${box}"
  printf 'services: {}\n' >/opt/dormduri/releases/web/web-recorded/compose.yml
  printf 'recordFormat=2\nrelease=web-recorded\nweb=%s\ningress=%s\nfragment=%s\n' "$(pair a)" "$(pair b)" \
    /opt/dormduri/releases/web/web-recorded/compose.yml >"${state}/current"
  bash /work/host-tools.sh >/dev/null 2>&1
  install -d -m 0500 -o 10001 -g 10001 "${secrets}/ses-credentials"
  printf '{"Version":1}\n' >"${secrets}/ses-credentials/credentials.json"
  chown 10001:10001 "${secrets}/ses-credentials/credentials.json"
  chmod 0400 "${secrets}/ses-credentials/credentials.json"
  echo 123456789 >/tmp/labeled
  echo 'MemAvailable: 1000000 kB' >/tmp/meminfo
}
joined() { paste -sd, | sed 's/^$/none/'; }
running_numbers() {
  local number
  for number in $(numbers); do
    [ "$(field "${number}" status)${1:-}" = running ] || [ "$(field "${number}" status)" = "${1:-running}" ] || continue
    echo "${number}"
  done | paste -sd+
}
# 두 기록과 떠 있는 API가 쓰는 조각·secret release가 모두 있고, current link가 기록과 같은지.
files_kept() {
  local record number path
  for record in current previous; do
    [ -f "${api_state}/${record}" ] || continue
    path=$(sed -n 's/^fragment=//p' "${api_state}/${record}")
    [ -s "${path}" ] || { echo "no-${record}-fragment"; return; }
  done
  if [ -f "${api_state}/current" ]; then
    path=$(sed -n 's/^secretRelease=//p' "${api_state}/current")
    [ -d "${secrets}/releases/${path}" ] || { echo no-current-secret; return; }
    [ "$(readlink "${secrets}/current")" = "releases/${path}" ] || { echo link; return; }
  fi
  for number in $(numbers); do
    [ "$(field "${number}" status)$(field "${number}" oneoff)" = runningno ] || continue
    [ -s "$(field "${number}" fragment)" ] && [ -d "$(field "${number}" secret)" ] || { echo "no-files-of-${number}"; return; }
  done
  echo yes
}
quiet=no
run() {
  local name=$1 code before kept=none gap=no route=none order
  shift
  : >/tmp/services.log
  : >/tmp/steps.log
  : >/tmp/events.log
  rm -f /tmp/route_turn /tmp/gap
  before=$(served)
  [ "${before}" = none ] || cp "${box}/${before}" /tmp/before
  env "$@" bash -c 'echo $$ >/tmp/deploy.pid; exec bash /tmp/deploy.sh' >/tmp/out 2>/tmp/err
  code=$?
  # 죽인 배포의 남은 child가 host lock을 놓을 때까지 기다린다.
  flock "${state}/lock" true
  cat /tmp/events.log >>/tmp/events.all
  [ "${quiet}" = no ] || return 0
  if [ "${before}" != none ]; then
    kept=no
    cmp -s /tmp/before "${box}/${before}" && kept=yes
  fi
  [ ! -f /tmp/gap ] || gap=yes
  if [ -f "${mode}/api-upstream.conf" ]; then
    route=$(sed -n 's/^set $api_name dormduri-web-api-\([0-9]*\);$/\1/p' "${mode}/api-upstream.conf")
  fi
  order=$(sed -n 's/.* ROLLOUT order=\([a-z-]*\) orderReason=\([a-z-]*\)$/\1:\2/p' /tmp/out | tail -n 1)
  printf 'case=%s exit=%s current=%s previous=%s running=%s exited=%s served=%s file=%s kept=%s gap=%s files=%s secrets=%s apidirs=%s steps=%s order=%s events=%s out=%s\n' \
    "${name}" "${code}" "$(label api "${api_state}/current")" "$(label api "${api_state}/previous")" "$(running_numbers | sed 's/^$/none/')" \
    "$(running_numbers exited | sed 's/^$/none/')" "$(served)" "${route:-broken}" "${kept}" "${gap}" "$(files_kept)" \
    "$(find "${secrets}/releases" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l)" \
    "$(find /opt/dormduri/releases/api -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l)" \
    "$([ -s /tmp/steps.log ] && echo ran || echo none)" "${order:-none}" "$(joined </tmp/events.log)" "$(result_line /tmp/out)"
}
deploy() { run "$1" SSM_action=deploy SSM_apiDigest="$(pair "$2")" SSM_apiMigrateDigest="${M}" SSM_observabilityConfigDigest="${O}" "${@:3}"; }
rollback() { run "$1" SSM_action=rollback SSM_apiDigest="$(pair "$2")" SSM_apiMigrateDigest="${M}" SSM_observabilityConfigDigest="${O}" "${@:3}"; }
maintenance() { run "$1" SSM_action=maintenance SSM_apiDigest="$(pair "$2")" SSM_apiMigrateDigest="${M}" SSM_observabilityConfigDigest="${O}" "${@:3}"; }
quietly() {
  quiet=yes
  "$@"
  quiet=no
}
# 묶음 1(옛 순서)에서 묶음 2로 무중단 전환을 한 번 한 host: container 2가 돌고 ingress가 그 이름을 읽어 두었다.
switched_host() {
  fresh
  quietly deploy setup 1
  quietly deploy setup 2
}

fresh
deploy first-deploy 1
deploy rolling-deploy 2
rollback rolling-rollback 1
fresh
quietly deploy setup 1
rm -rf "${mode}"
deploy first-switch-on-earlier-host 2
rollback rollback-to-earlier-host-bundle 1
switched_host
deploy same-bundle-again 2
switched_host
maintenance maintenance 2
deploy deploy-after-maintenance 3

# 자리마다의 실패(①~⑥): 옛 container가 그대로 돌고, 보낼 곳이 확인되지 않으면 둘 다 남는다.
for turn in CONFIG_TEST CONFIRM; do
  slug=$(printf '%s' "${turn}" | tr 'A-Z_' 'a-z-')
  switched_host
  deploy "pin-${slug}-fails" 3 "BAD_${turn}=1"
  deploy "switch-${slug}-fails" 3 "BAD_${turn}=2"
  switched_host
  deploy "switch-back-${slug}-fails" 3 "BAD_SMOKE=$(pair 3)" "BAD_${turn}=3"
  deploy "settle-${slug}-fails" 4 "BAD_${turn}=1"
  deploy "deploy-after-unconfirmed-${slug}" 4
done
switched_host
deploy ingress-down 3 NO_INGRESS=1
deploy start-fails 3 "BAD_UP=$(pair 3)"
deploy direct-smoke-fails 3 BAD_DIRECT=1
deploy hand-over-fails 3 BAD_HAND_OVER=1
deploy host-smoke-fails 3 "BAD_SMOKE=$(pair 3)"
rollback rollback-start-fails 1 "BAD_UP=$(pair 1)"
rollback rollback-after-failed-rollback 1
switched_host
deploy old-api-left 3 BAD_RM=2
deploy deploy-after-old-api-left 4

# 옛 순서: 기본값으로 돌린 것이 확인된 뒤에만 지금 API를 멈춘다.
switched_host
echo 12 >/tmp/labeled
deploy new-without-job-lock 3
echo 12456789 >/tmp/labeled
deploy current-without-job-lock 4
switched_host
put 2 health unhealthy
deploy current-not-healthy 3
switched_host
echo 'MemAvailable: 786431 kB' >/tmp/meminfo
deploy low-memory 3
echo 'MemAvailable: 786432 kB' >/tmp/meminfo
rollback rollback-after-stop-first 2
switched_host
echo api >/tmp/route
: >/tmp/ingress_old
deploy ingress-without-route 3
switched_host
echo 12 >/tmp/labeled
deploy stop-first-config-test-fails 3 BAD_CONFIG_TEST=1
deploy stop-first-confirm-fails 3 BAD_CONFIRM=1
deploy stop-first-start-fails 3 "BAD_UP=$(pair 3)"
deploy stop-first-both-fail 3 "BAD_UP=$(pair 3) $(pair 2)"
switched_host
maintenance maintenance-config-test-fails 2 BAD_CONFIG_TEST=1
switched_host
maintenance maintenance-confirm-fails 2 BAD_CONFIRM=1

# 끊긴 배포 넷과 저마다 그 뒤의 rollback·deploy·maintenance.
interrupted() {
  switched_host
  case "$1" in
    before-reload) quietly deploy setup 3 CRASH_AT=config-test-2 ;;
    after-record) quietly deploy setup 3 CRASH_AT=wait ;;
    old-stopped) quietly deploy setup 3 CRASH_AT=rm-2 ;;
    in-rollback) quietly rollback setup 1 CRASH_AT=smoke ;;
  esac
}
for point in before-reload after-record old-stopped in-rollback; do
  previous=1
  current=2
  case "${point}" in after-record | old-stopped) previous=2 current=3 ;; esac
  interrupted "${point}"
  rollback "${point}-then-rollback" "${previous}"
  interrupted "${point}"
  deploy "${point}-then-deploy" 4
  interrupted "${point}"
  maintenance "${point}-then-maintenance" "${current}"
done
interrupted before-reload
: >/tmp/ingress_old
echo api >/tmp/route
deploy interrupted-ingress-without-route 4
# 기록과 같은 API가 없으면 container를 고르지 않고 옛 순서로 간다.
interrupted before-reload
rm "${box}/2"
deploy interrupted-without-recorded-api 4

# compose run으로 뜬 one-off는 세지도 지우지도 않는다.
switched_host
quietly new_container "$(field 2 secret)" "$(pair 2)" "$(field 2 fragment)" running none yes >/dev/null
deploy one-off-left 3

killed=no
grep -qE '^(killed|docker-kill)' /tmp/events.all 2>/dev/null && killed=yes
printf 'case=no-kill exit=0 killed=%s out=none\n' "${killed}"
