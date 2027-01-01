# web document의 끊지 않는 전환·옛 순서·끊긴 배포 정리: 가짜 docker(web-containers.sh)에 Web container와 ingress가 읽어 둔 보낼 곳을 두고,
# 경우마다 새 host에서 시작한다. 판정 줄의 events는 일어난 차례다: route:<읽은 이름의 번호나 web>, ingress:<새로 뜬 ingress가 읽은 이름>,
# start·stop·rm:<번호>, replace:<번호>(옛 순서로 다시 만듦), direct:<번호>(ingress에서 직접 확인), wait(35초). gap은 요청을 받을 Web이
# 없던 때(yes)나 둘에 나뉜 때(both)가 있었는지다.
set -u
. /work/common.sh
. /work/web-containers.sh
install -d /opt/dormduri/tls
printf x >/opt/dormduri/tls/fullchain.pem
printf x >/opt/dormduri/tls/privkey.pem
install -m 0755 /work/stubs/aws /usr/local/bin/aws
install -m 0755 /work/stubs/curl /usr/local/bin/curl
install -m 0755 /work/stubs/docker-web-rollout /usr/local/bin/docker
install -m 0755 /work/stubs/sleep-web /usr/local/bin/sleep
state=/opt/dormduri/state
mode=/opt/dormduri/mode
sed 's|/proc/meminfo|/tmp/meminfo|' /work/deploy.sh >/tmp/deploy.sh
grep -q /tmp/meminfo /tmp/deploy.sh || echo 'case=meminfo-hook exit=1 out=missing'

fresh() {
  rm -rf "${state}" "${mode}" "${box}" /opt/dormduri/releases /tmp/route /tmp/ingress /tmp/running_web
  mkdir -p "${box}"
  echo 'MemAvailable: 524288 kB' >/tmp/meminfo
}
numbers_of() {
  local number
  for number in $(numbers); do
    [ "$(field "${number}" status)" != "$1" ] || echo "${number}"
  done | paste -sd+ | sed 's/^$/none/'
}
# 두 기록과 떠 있는 Web이 쓰는 조각이 모두 있는지.
files_kept() {
  local record number
  for record in current previous; do
    [ ! -f "${state}/${record}" ] || [ -s "$(sed -n 's/^fragment=//p' "${state}/${record}")" ] || { echo "no-${record}"; return; }
  done
  for number in $(numbers); do
    [ "$(field "${number}" status)" != running ] || [ -s "$(field "${number}" fragment)" ] || { echo "no-files-of-${number}"; return; }
  done
  echo yes
}
quiet=no
# 인자: 경우 이름, action, Web 글자, ingress 글자, 환경 변수들.
run() {
  local name=$1 action=$2 web=$3 ingress=$4 code before kept=none gap=no route=none order
  shift 4
  : >/tmp/events.log
  rm -f /tmp/route_turn /tmp/gap
  before=$(served)
  [ "${before}" = none ] || cp "${box}/${before}" /tmp/before
  env "$@" SSM_action="${action}" SSM_webDigest="$(pair "${web}")" SSM_ingressDigest="$(pair "${ingress}")" \
    bash -c 'echo $$ >/tmp/deploy.pid; exec bash /tmp/deploy.sh' >/tmp/out 2>/tmp/err
  code=$?
  # 죽인 배포의 남은 child가 host lock을 놓을 때까지 기다린다.
  flock "${state}/lock" true
  [ "${quiet}" = no ] || return 0
  if [ "${before}" != none ]; then
    kept=no
    cmp -s /tmp/before "${box}/${before}" && kept=yes
  fi
  [ ! -f /tmp/gap ] || gap=$(sort -u /tmp/gap | paste -sd+)
  if [ -f "${mode}/web-upstream.conf" ]; then
    route=$(sed -n 's/^set $web_name dormduri-web-web-\([0-9]*\);$/\1/p' "${mode}/web-upstream.conf")
  fi
  order=$(sed -n 's/.* ROLLOUT order=\([a-z-]*\) orderReason=\([a-z-]*\)$/\1:\2/p' /tmp/out | tail -n 1)
  printf 'case=%s exit=%s current=%s previous=%s running=%s exited=%s served=%s ingress=%s file=%s kept=%s gap=%s files=%s order=%s events=%s out=%s\n' \
    "${name}" "${code}" "$(label web "${state}/current")" "$(label web "${state}/previous")" "$(numbers_of running)" \
    "$(numbers_of exited)" "$(served)" "$(cut -c8 /tmp/ingress 2>/dev/null || echo none)" "${route:-broken}" "${kept}" "${gap}" \
    "$(files_kept)" "${order:-none}" "$(paste -sd, /tmp/events.log | sed 's/^$/none/')" "$(result_line /tmp/out)"
}
quietly() {
  quiet=yes
  run setup "$@"
  quiet=no
}
# 묶음 1(옛 순서)에서 묶음 2로 끊지 않는 전환을 한 번 한 host: container 2가 돌고 ingress가 그 이름을 읽어 두었다.
switched_host() {
  fresh
  quietly deploy 1 a
  quietly deploy 2 a
}

fresh
run first-deploy deploy 1 a
run rolling-deploy deploy 2 a
run same-ingress-rebuilt deploy 3 b
run changed-ingress deploy 4 c
run rolling-rollback rollback 3 b
switched_host
run same-pair-again deploy 2 a
run maintenance maintenance 2 a
run deploy-after-maintenance deploy 3 a
# 점검 mode에 들어가다 끊겨 점검 flag와 도는 Web이 함께 남은 host: 배포가 점검 mode도 끝낸다.
for action in deploy rollback; do
  switched_host
  : >"${mode}/maintenance"
  case "${action}" in deploy) web=3 ;; rollback) web=1 ;; esac
  run "${action}-under-maintenance-flag" "${action}" "${web}" a
done

# 자리마다의 실패: 옛 Web이 그대로 요청을 받는다.
for turn in CONFIG_TEST CONFIRM; do
  slug=$(printf '%s' "${turn}" | tr 'A-Z_' 'a-z-')
  switched_host
  run "pin-${slug}-fails" deploy 3 a "BAD_${turn}=1"
  run "switch-${slug}-fails" deploy 3 a "BAD_${turn}=2"
  switched_host
  run "switch-back-${slug}-fails" deploy 3 a "BAD_SMOKE=$(pair 3)" "BAD_${turn}=3"
done
switched_host
run start-fails deploy 3 a "BAD_UP=$(pair 3)"
run direct-smoke-fails deploy 3 a BAD_DIRECT=1
run legal-source-missing deploy 3 a "NO_LEGAL_SOURCE=$(pair 3) $(pair 2)"
run host-smoke-fails deploy 3 a "BAD_SMOKE=$(pair 3)"
run new-ingress-fails deploy 3 c BAD_INGRESS=c
run rollback-start-fails rollback 1 a "BAD_UP=$(pair 1)"
run rollback-without-legal-source rollback 1 a "NO_LEGAL_SOURCE=$(pair 1)"
switched_host
run old-web-left deploy 3 a BAD_RM=2
run deploy-after-old-web-left deploy 4 a

# 옛 순서.
switched_host
put 2 health unhealthy
run current-not-healthy deploy 3 a
switched_host
echo 'MemAvailable: 524287 kB' >/tmp/meminfo
run low-memory deploy 3 a
run stop-first-start-fails deploy 4 a "BAD_UP=$(pair 4)"
run stop-first-both-fail deploy 4 a "BAD_UP=$(pair 4) $(pair 3)"
# 보낼 곳을 읽지 않는 옛 ingress 판에서 첫 전환, 그 판으로 되돌리기.
fresh
quietly deploy 1 0
run ingress-without-route deploy 2 a
run new-ingress-without-route rollback 1 0

# 끊긴 배포 넷과 저마다 그 뒤의 deploy·rollback·maintenance·옛 순서 배포.
interrupted() {
  switched_host
  case "$1" in
    before-switch) quietly deploy 3 a CRASH_AT=config-test-2 ;;
    after-switch) quietly deploy 3 a CRASH_AT=confirm-2 ;;
    after-record) quietly deploy 3 a CRASH_AT=wait ;;
    old-stopped) quietly deploy 3 a CRASH_AT=rm-2 ;;
  esac
}
for point in before-switch after-switch after-record old-stopped; do
  previous=1
  current=2
  case "${point}" in after-record | old-stopped) previous=2 current=3 ;; esac
  interrupted "${point}"
  run "${point}-then-deploy" deploy 4 a
  interrupted "${point}"
  run "${point}-then-rollback" rollback "${previous}" a
  interrupted "${point}"
  run "${point}-then-maintenance" maintenance "${current}" a
  interrupted "${point}"
  echo 'MemAvailable: 1 kB' >/tmp/meminfo
  run "${point}-then-stop-first" deploy 4 a
done
