# web document harness의 가짜 Web container와 ingress(stubs/docker-web-rollout과 web-rollout.sh가 source한다).
# container 하나는 /tmp/containers/<번호> 파일(key=value)이고 이름은 dormduri-web-web-<번호>, id는 webc-<번호>다. 번호는 실제 compose처럼
# 남은 것 가운데 가장 큰 번호의 다음이다. 떠 있는 ingress는 /tmp/ingress(digest 한 줄, 없으면 안 뜸)이고, 읽어 둔 보낼 곳은 /tmp/route에
# 있다. reload나 새로 만들 때만 host 파일에서 다시 읽는다. 일어난 일은 /tmp/events.log에 한 줄씩 적는다.
# 요청을 받을 healthy Web이 없거나(yes) 둘에 나뉜(both) 때가 있으면 /tmp/gap에 남긴다.
# image: Web digest는 그대로 내용이다. ingress는 글자 a·b가 같은 내용(다시 build한 것), c는 바뀐 내용, 0은 보낼 곳을 읽지 않는 옛 판이다.
# 실패를 만드는 값(환경 변수): BAD_UP·BAD_SMOKE·NO_LEGAL_SOURCE(Web digest), BAD_INGRESS(ingress 글자), BAD_DIRECT=1,
# BAD_CONFIG_TEST·BAD_CONFIRM(이번 실행에서 몇 번째 보낼 곳 바꾸기인지, 공백으로 나눔), BAD_RM(번호), CRASH_AT(배포 script를 죽일 자리).
box=/tmp/containers
mode_file=/opt/dormduri/mode/web-upstream.conf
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
listed() { case " $2 " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
# 요청을 받는 Web의 번호. service 이름 `web`으로 보내는데 둘이 떠 있으면 어느 쪽인지 정해지지 않으므로 both다.
served() {
  local route number found=none
  [ -f /tmp/ingress ] || { echo none; return; }
  route=$(cat /tmp/route 2>/dev/null || echo web)
  for number in $(numbers); do
    [ "${route}" = web ] || [ "${route}" = "dormduri-web-web-${number}" ] || continue
    [ "$(field "${number}" status)$(field "${number}" health)" = runninghealthy ] || continue
    if [ "${found}" = none ]; then found=${number}; else found=both; fi
  done
  echo "${found}"
}
# 바뀐 뒤 부른다: 요청을 받는 Web의 digest를 /tmp/running_web에 둔다(stubs/curl이 읽는다).
observe() {
  local number
  number=$(served)
  case "${number}" in
    none | both)
      rm -f /tmp/running_web
      if [ "${number}" = none ]; then echo yes; else echo both; fi >>/tmp/gap
      ;;
    *) field "${number}" web | tr -d '\n' >/tmp/running_web ;;
  esac
}
load_route() {
  local target=web
  [ ! -f "${mode_file}" ] || target=$(sed -n 's/^set $web_name \(.*\);$/\1/p' "${mode_file}")
  # 옛 판은 파일을 읽지 않는다.
  case "$(cat /tmp/ingress)" in sha256:0*) target=web ;; esac
  echo "${target}" >/tmp/route
  event "$1:${target#dormduri-web-web-}"
  observe
}
drop_container() {
  event "rm:$1"
  rm -f "${box}/$1"
  observe
}
stop_web() {
  [ "$(field "$1" status)" = running ] || return 0
  event "stop:$1"
  put "$1" status exited
  observe
}
# compose가 새로 띄우는 Web. 떠 있는 container가 쓰는 고정 주소를 달라고 하면 실제 Docker처럼 실패한다.
start_web() {
  local number other address=${WEB_TRANSIT_ADDRESS:-10.217.10.2} health=healthy fragment
  for other in $(numbers); do
    if [ "$(field "${other}" status)$(field "${other}" address)" = "running${address}" ]; then
      event address-in-use
      exit 1
    fi
  done
  for fragment in ${files}; do case "${fragment}" in */releases/web/*) break ;; esac; done
  listed "${WEB_IMAGE##*@}" "${BAD_UP:-}" && health=unhealthy
  number=$(($(numbers | tail -n 1) + 1))
  printf 'web=%s\nfragment=%s\nstatus=running\nhealth=%s\naddress=%s\nstarted=%s\n' "${WEB_IMAGE##*@}" "${fragment}" "${health}" \
    "${address}" "$(date +%s%N)" >"${box}/${number}"
  event "start:${number}"
  observe
  [ "${health}" = healthy ]
}
# ingress를 같은 image면 그대로 두고 아니면 다시 만든다. 둘째 인자 force면 늘 다시 만든다.
start_ingress() {
  local wanted=${INGRESS_IMAGE##*@}
  if [ "${1:-}" != force ] && [ "$(cat /tmp/ingress 2>/dev/null)" = "${wanted}" ]; then return 0; fi
  if listed "${wanted:7:1}" "${BAD_INGRESS:-}"; then
    rm -f /tmp/ingress
    event ingress-failed
    observe
    return 1
  fi
  echo "${wanted}" >/tmp/ingress
  load_route ingress
}
ingress_route_snippet() {
  case "$1" in sha256:0*) echo 'set $web_upstream http://web:3000;' ;;
    *) printf 'set $web_name web;\ninclude /run/dormduri-mode/web-upstream*.conf;\n' ;;
  esac
}
# ingress image의 내용(a와 b는 같다).
ingress_content() { printf '%s' "${1##*@}" | cut -c8 | tr b a; }
inspect_containers() {
  local id number separator=''
  if [ "$1" = ingress-1 ]; then
    printf '[{"Config":{"Image":"000000000000.dkr.ecr.ap-northeast-2.amazonaws.com/dormduri/ingress@%s"}}]\n' "$(cat /tmp/ingress)"
    return
  fi
  printf '['
  for id in "$@"; do
    number=${id#webc-}
    [ -f "${box}/${number}" ] || exit 1
    printf '%s{"Id":"%s","Name":"/dormduri-web-web-%s","State":{"Status":"%s","Health":{"Status":"%s"}},"Config":{"Labels":{"com.docker.compose.project.config_files":"%s,/opt/dormduri/releases/api/x/compose.yml"}},"NetworkSettings":{"Networks":{"web-transit":{"IPAddress":"%s"}}}}' \
      "${separator}" "${id}" "${number}" "$(field "${number}" status)" "$(field "${number}" health)" "$(field "${number}" fragment)" \
      "$([ "$(field "${number}" status)" = running ] && field "${number}" address)"
    separator=,
  done
  printf ']\n'
}
# ingress container 안의 명령: 설정 보기, 설정 검사, reload, 확인 listener, 새 Web으로 직접 요청.
exec_ingress() {
  local turn number url=${*: -1}
  [ -f /tmp/ingress ] || exit 1
  turn=$(cat /tmp/route_turn 2>/dev/null || echo 0)
  case "$*" in
    "cat "*) ingress_route_snippet "$(cat /tmp/ingress)" ;;
    "nginx -t")
      turn=$((turn + 1))
      echo "${turn}" >/tmp/route_turn
      crash_at "config-test-${turn}"
      ! listed "${turn}" "${BAD_CONFIG_TEST:-}"
      ;;
    "nginx -s reload") load_route route ;;
    *"/__ingress/web-upstream")
      crash_at "confirm-${turn}"
      listed "${turn}" "${BAD_CONFIRM:-}" && exit 28
      printf 'web-upstream=%s' "$(cat /tmp/route)"
      ;;
    *" http://dormduri-web-web-"*)
      number=${url#http://dormduri-web-web-}
      number=${number%%:*}
      [ "${url##*:3000}" != / ] || event "direct:${number}"
      [ "$(field "${number}" status)${BAD_DIRECT:-}" = running ] || exit 22
      listed "$(field "${number}" web)" "${NO_LEGAL_SOURCE:-}" || echo '<div hidden data-dormduri-legal-source="published"></div>'
      ;;
    *) exit 1 ;;
  esac
}
compose_up_web() {
  local number
  case " $* " in
    *" --scale web=2 "*) start_web ;;
    *" --force-recreate "*)
      # 실제 compose는 여분 container를 지우는 것과 남길 것을 다시 만드는 것을 함께 한다. 여분이 그 고정 주소를 쥐고 있으면 실패한다.
      number=$(numbers | head -n 1)
      if [ -n "${number}" ]; then
        event "replace:${number}"
        rm -f "${box}/${number}"
      fi
      rm -f /tmp/ingress
      observe
      start_web || return 1
      start_ingress force
      ;;
    *) start_ingress ;;
  esac
}
# Web container와 ingress를 다루는 docker 호출. 처리했으면 끝내고, 나머지는 돌아간다.
docker_web_containers() {
  local number
  case "$1" in
    ps)
      case " $* " in *service=ingress*)
        [ ! -f /tmp/ingress ] || echo ingress-1
        exit 0
        ;;
      esac
      for number in $(numbers); do echo "webc-${number}"; done
      exit 0
      ;;
    inspect)
      inspect_containers "${@:2}"
      exit 0
      ;;
    image)
      [ "$2" = inspect ] || return 0
      printf '[{"Id":"%s","Created":"%s","Config":{"Env":["CONTENT=%s"]}}]\n' "${3##*@}" "$(date +%s%N)" "$(ingress_content "$3")"
      exit 0
      ;;
    run)
      case "$*" in
        *"--entrypoint cat "*) ingress_route_snippet "$(printf '%s' "$*" | sed 's/.*@\(sha256:[0-9a-f]*\).*/\1/')" ;;
        *"--entrypoint find "*) printf '644 0:0 /x\n%s  /x\n' "$(ingress_content "$(printf '%s' "$*" | sed 's/.*@\(sha256:[0-9a-f]*\).*/\1/')")" ;;
        *) exit 1 ;;
      esac
      exit 0
      ;;
    exec)
      [ "$2" = ingress-1 ] || exit 1
      exec_ingress "${@:3}"
      exit
      ;;
    stop)
      number=${*: -1}
      stop_web "${number#webc-}"
      exit 0
      ;;
    rm)
      number=${*: -1}
      number=${number#webc-}
      crash_at "rm-${number}"
      [ "${BAD_RM:-}" != "${number}" ] || exit 1
      drop_container "${number}"
      exit 0
      ;;
  esac
}
