# API document harness의 가짜 API container와 ingress(stubs/docker-api와 api-rollout.sh가 source한다).
# container 하나는 /tmp/containers/<번호> 파일(key=value)이고 이름은 dormduri-web-api-<번호>, id는 apic-<번호>다. 번호는 실제 compose처럼
# 남은 것 가운데 가장 큰 번호의 다음이다. ingress가 읽어 둔 보낼 곳은 /tmp/route에 있고, reload 때만 host 파일에서 다시 읽는다.
# 일어난 일은 /tmp/events.log에 한 줄씩 적는다. 요청을 받을 healthy API가 없던 때가 있으면 /tmp/gap을 남긴다.
# 실패를 만드는 값(환경 변수): BAD_UP·BAD_SMOKE(digest), BAD_DIRECT·BAD_HAND_OVER=1, BAD_CONFIG_TEST·BAD_CONFIRM(이번 실행에서 몇 번째
# 보낼 곳 바꾸기인지, 공백으로 나눔), BAD_RM(번호), NO_INGRESS=1, CRASH_AT(배포 script를 죽일 자리).
# host 상태: /tmp/labeled(작업 잠금 표지가 있는 image의 label 글자), /tmp/ingress_old(보낼 곳을 읽지 않는 ingress 판).
box=/tmp/containers
mkdir -p "${box}"
event() { echo "$*" >>/tmp/events.log; }
crash_at() {
  [ "${CRASH_AT:-}" = "$1" ] || return 0
  event "crash:$1"
  kill -9 "$(cat /tmp/deploy.pid)"
  exit 137
}
field() { sed -n "s|^$2=||p" "${box}/$1" 2>/dev/null; }
put() { sed -i "s|^$2=.*|$2=$3|" "${box}/$1"; }
numbers() { ls "${box}" | sort -n; }
served() {
  local route number
  route=$(cat /tmp/route 2>/dev/null || echo api)
  for number in $(numbers); do
    [ "$(field "${number}" oneoff)${route}" = noapi ] || [ "${route}" = "dormduri-web-api-${number}" ] || continue
    [ "$(field "${number}" status)" = running ] && [ "$(field "${number}" health)" = healthy ] || continue
    echo "${number}"
    return
  done
  echo none
}
# 바뀐 뒤 부른다: 요청을 받는 API의 digest를 /tmp/running_api에 둔다.
observe() {
  local number
  number=$(served)
  if [ "${number}" = none ]; then
    rm -f /tmp/running_api
    : >/tmp/gap
  else
    field "${number}" api | tr -d '\n' >/tmp/running_api
  fi
}
has_label() { grep -qF "${1:7:1}" /tmp/labeled 2>/dev/null; }
# 인자: secret release 경로, digest, 조각, 상태, health, one-off 여부.
new_container() {
  local number lock=none
  number=$(($(numbers | tail -n 1) + 1))
  has_label "$2" && lock=1
  printf 'secret=%s\napi=%s\nfragment=%s\nstatus=%s\nhealth=%s\noneoff=%s\nlock=%s\nstarted=%s\n' "$1" "$2" "$3" "$4" "$5" "$6" \
    "${lock}" "$(date +%s%N)" >"${box}/${number}"
  echo "${number}"
}
stop_container() {
  [ "$(field "$1" status)" = running ] || return 0
  event "stop:$1"
  put "$1" status exited
  observe
}
compose_down_api() {
  local number
  for number in $(numbers); do
    [ "$(field "${number}" oneoff)" = no ] || continue
    if [ "$1" = stop ]; then
      stop_container "${number}"
    elif [ "$(field "${number}" status)" != running ]; then
      event "rm:${number}"
      rm "${box}/${number}"
    fi
  done
}
compose_up_api() {
  local wanted=1 number health=healthy count=0 fragment
  case " $* " in *" --no-recreate --scale api=2 "*) wanted=2 ;; esac
  for fragment in ${files}; do case "${fragment}" in */releases/api/*) break ;; esac; done
  case " ${BAD_UP:-} " in *" ${API_IMAGE##*@} "*) health=unhealthy ;; esac
  crash_at up
  for number in $(numbers); do
    [ "$(field "${number}" oneoff)" = no ] || continue
    count=$((count + 1))
    # 멈춘 container가 남아 있으면 실제 compose처럼 그것을 다시 띄운다.
    if [ "$(field "${number}" status)" != running ]; then
      event "restart:${number}"
      put "${number}" status running
    fi
  done
  while [ "${count}" -lt "${wanted}" ]; do
    number=$(new_container "${API_SECRET_RELEASE_DIR}" "${API_IMAGE##*@}" "${fragment}" running "${health}" no)
    event "start:${number}"
    count=$((count + 1))
  done
  observe
  [ "${health}" = healthy ]
}
inspect_containers() {
  local id number separator=''
  printf '['
  for id in "$@"; do
    number=${id#apic-}
    [ -f "${box}/${number}" ] || exit 1
    printf '%s{"Id":"%s","Name":"/dormduri-web-api-%s","State":{"Status":"%s","Health":{"Status":"%s"}},"Config":{"Labels":{"com.docker.compose.project.config_files":"/x/web.yml,%s"%s}},"Mounts":[{"Source":"%s","Destination":"/run/secrets/dormduri-api"}]}' \
      "${separator}" "${id}" "${number}" "$(field "${number}" status)" "$(field "${number}" health)" "$(field "${number}" fragment)" \
      "$([ "$(field "${number}" lock)" = 1 ] && printf ',"dormduri.api.background-job-lock":"1"')" "$(field "${number}" secret)"
    separator=,
  done
  printf ']\n'
}
nth_is_bad() { case " $2 " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
# ingress container 안의 명령: 설정 보기, 설정 검사, reload, 확인 listener, 새 API로 직접 요청.
exec_ingress() {
  local turn target
  [ -z "${NO_INGRESS:-}" ] || exit 1
  turn=$(cat /tmp/route_turn 2>/dev/null || echo 0)
  case "$*" in
    "cat "*)
      if [ -f /tmp/ingress_old ]; then echo 'set $api_upstream http://api:4000;'
      else echo 'include /etc/nginx/snippets/api-upstream.conf;'; fi
      ;;
    "nginx -t")
      turn=$((turn + 1))
      echo "${turn}" >/tmp/route_turn
      crash_at "config-test-${turn}"
      ! nth_is_bad "${turn}" "${BAD_CONFIG_TEST:-}"
      ;;
    "nginx -s reload")
      target=api
      [ ! -f /opt/dormduri/mode/api-upstream.conf ] \
        || target=$(sed -n 's/^set $api_name \(.*\);$/\1/p' /opt/dormduri/mode/api-upstream.conf)
      echo "${target}" >/tmp/route
      event "route:${target#dormduri-web-api-}"
      observe
      ;;
    *"/__ingress/api-upstream")
      nth_is_bad "${turn}" "${BAD_CONFIRM:-}" && exit 28
      printf 'api-upstream=%s' "$(cat /tmp/route)"
      ;;
    *"/api/legal/documents/active-bundle")
      target=${*: -1}
      target=${target#*dormduri-web-api-}
      event "direct:${target%%:*}"
      if [ -n "${BAD_DIRECT:-}" ]; then printf '{"status":"unavailable"}\n503'
      else printf '{"privacyPolicy":{"id":"p"},"termsOfService":{"id":"t"}}\n200'; fi
      ;;
    *) exit 1 ;;
  esac
}
exec_api() {
  local number=${1#apic-}
  [ "$(field "${number}" status)" = running ] || exit 1
  case "$*" in
    *SIGUSR2*)
      event "signal:${number}"
      [ "$(field "${number}" lock)" = 1 ] || event "killed:${number}"
      ;;
    *api_background_job_lock_held*)
      crash_at hand-over
      [ -z "${BAD_HAND_OVER:-}" ] || exit 1
      event "held:${number}"
      ;;
    *) exit 1 ;;
  esac
}
# API container와 ingress를 다루는 docker 호출. 처리했으면 끝내고, 나머지는 돌아간다.
docker_api_containers() {
  local number
  case "$1" in
    ps)
      case " $* " in *service=ingress*)
        [ -n "${NO_INGRESS:-}" ] || echo ingress-1
        exit 0
        ;;
      esac
      for number in $(numbers); do
        case " $* " in *oneoff=False*) [ "$(field "${number}" oneoff)" = no ] || continue ;; esac
        echo "apic-${number}"
      done
      exit 0
      ;;
    inspect)
      inspect_containers "${@:2}"
      exit 0
      ;;
    image)
      [ "$2" = inspect ] || return 0
      number=${3##*@}
      if has_label "${number}"; then printf '[{"Config":{"Labels":{\n"dormduri.api.background-job-lock": "1"\n}}}]\n'
      else echo '[{"Config":{"Labels":null}}]'; fi
      exit 0
      ;;
    kill)
      event "docker-kill:$*"
      exit 0
      ;;
    exec)
      if [ "$2" = ingress-1 ]; then exec_ingress "${@:3}"; else exec_api "${@:2}"; fi
      exit
      ;;
    stop)
      stop_container "${2#apic-}"
      exit 0
      ;;
    rm)
      case "${*: -1}" in apic-*) ;; *) return 0 ;; esac
      number=${*: -1}
      number=${number#apic-}
      crash_at "rm-${number}"
      if [ "${BAD_RM:-}" = "${number}" ]; then exit 1; fi
      event "rm:${number}"
      rm -f "${box}/${number}"
      observe
      exit 0
      ;;
  esac
}
