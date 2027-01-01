# Web container를 바꾸는 함수(끊지 않는 전환과 옛 순서 고르기). infra/user-host/scripts/ssm-document.mjs가 deploy.sh의
# `#__WEB_ROLLOUT__` 자리에 넣는다. 혼자 실행하지 않는다. 절차와 볼 값은 infra/release/runbooks/web-stage-deploy.md에 있다.
#
# 끊지 않는 전환(order=rolling): 보낼 곳을 지금 Web 이름으로 고정 → 새 Web을 옆에 띄움 → ingress에서 새 Web으로 직접 확인 → 보낼 곳을
# 새 이름으로(ingress 내용이 같으면 reload, 다르면 ingress만 다시 만듦) → host 안 smoke → 기록 갱신 → 35초 뒤 옛 Web 정지·삭제.
# 실패하면 옛 Web이 그대로 돈다.
# 옛 순서(order=stop-first): 떠 있는 ingress나 띄울 ingress가 보낼 곳 파일을 읽지 않거나, 지금 Web이 없거나, memory가 모자랄 때
# web·ingress를 함께 다시 만든다(start_record).
# 어느 container가 기록의 Web인지는 그 container를 띄운 compose 조각 경로로 가른다(release마다 새 경로다).

web_route_file=${mode_dir}/web-upstream.conf
# 두 Web이 함께 뜨는 동안 나눠 쓰는 Web transit 고정 주소. ingress private listener가 이 둘만 받는다.
web_addresses='10.217.10.2 10.217.10.4'
web_order=none
web_list=''
web_ingress=''
old_web_id=''
old_web_name=''
old_web_address=''
new_web_id=''
new_web_name=''

web_project_ids() {
  docker ps "$1" --no-trunc --filter "label=com.docker.compose.project=${project}" \
    --filter "label=com.docker.compose.service=$2" --filter label=com.docker.compose.oneoff=False 2>>"${log}"
}
# web_list의 줄: id 이름 상태 health 주소 조각.
read_web_containers() {
  local ids
  web_list=''
  ids=$(web_project_ids -aq web) || return 1
  [ -n "${ids}" ] || return 0
  # shellcheck disable=SC2086
  web_list=$(docker inspect ${ids} 2>>"${log}" | python3 -c '
import json, sys
for item in json.load(sys.stdin):
    labels, state = item["Config"].get("Labels") or {}, item["State"]
    files = [f for f in labels.get("com.docker.compose.project.config_files", "").split(",") if "/releases/web/" in f]
    addresses = [n.get("IPAddress") for n in item["NetworkSettings"]["Networks"].values() if n.get("IPAddress")]
    print(item["Id"], item["Name"].lstrip("/"), state["Status"], (state.get("Health") or {}).get("Status", "none"),
          addresses[0] if addresses else "none", files[0] if files else "none")
' 2>>"${log}")
}
# 기록 $1의 조각으로 떠 있는 Web의 줄.
recorded_web() {
  printf '%s\n' "${web_list}" | awk -v fragment="$(record_get "$1" fragment || printf missing)" \
    '$3 == "running" && $6 == fragment && !found { print; found = 1 }'
}
# $1만 남기고 지운다. 둘째 인자는 멈출 때 기다릴 초(없으면 조각의 유예).
remove_web_except() {
  local id rc=0
  read_web_containers || return 1
  for id in $(printf '%s\n' "${web_list}" | awk -v keep="$1" 'NF && $1 != keep { print $1 }'); do
    docker stop ${2:+-t "$2"} "${id}" >>"${log}" 2>&1 || true
    docker rm -f "${id}" >>"${log}" 2>&1 || rc=1
  done
  return "${rc}"
}
# 옛 순서 앞에서 부른다. Web이 둘이면(끊긴 배포, 되돌리기 실패) 지금 Web만 남긴다: compose는 여분을 지우는 일과 고정 주소로 다시 만드는
# 일을 함께 하므로 여분이 그 주소를 쥔 채 겹칠 수 있다.
drop_spare_web() {
  read_web_containers && [ "$(printf '%s\n' "${web_list}" | awk 'NF { n++ } END { print n + 0 }')" -gt 1 ] || return 0
  remove_web_except "${old_web_id}" 1 || true
}

# ingress 설정이 보낼 곳 파일을 읽는 판인지. 표준 입력으로 그 snippet을 받는다.
reads_web_route() { grep '^include /run/dormduri-mode/web-upstream' >/dev/null; }
# 보낼 곳 파일. 기본값 web(compose service 이름)이면 지운다.
write_web_route() {
  if [ "$1" = web ]; then
    rm -f "${web_route_file}"
    return
  fi
  printf 'set $web_name %s;\n' "$1" >"${mode_dir}/.web-upstream.tmp" && chmod 0644 "${mode_dir}/.web-upstream.tmp" \
    && mv -f "${mode_dir}/.web-upstream.tmp" "${web_route_file}"
}
reload_ingress() {
  docker exec "${web_ingress}" nginx -t >>"${log}" 2>&1 && docker exec "${web_ingress}" nginx -s reload >>"${log}" 2>&1
}
# 떠 있는 ingress가 그 이름으로 보내는지 확인 listener의 답으로 본다.
confirm_web_route() {
  local _
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    [ "$(docker exec "${web_ingress}" curl -s -m 1 http://127.0.0.1:8083/__ingress/web-upstream 2>>"${log}")" != "web-upstream=$1" ] \
      || return 0
    sleep 1
  done
  return 1
}
pin_web() { write_web_route "$1" && reload_ingress && confirm_web_route "$1"; }

# image가 담은 것의 hash: 실행 설정과 모든 파일·디렉터리의 내용·권한. build 시각은 들어가지 않아, 같은 내용을 다시 build한 image는 같은 값이다
# (digest는 build마다 다르다).
image_content() {
  local config files
  config=$(docker image inspect "$1" 2>>"${log}" \
    | python3 -c 'import json, sys; print(json.dumps(json.load(sys.stdin)[0]["Config"], sort_keys=True))' 2>>"${log}") || return 1
  files=$(docker run --rm --network none --read-only --cap-drop ALL --user 0 --entrypoint find "$1" / -xdev \
    ! -path /etc/hosts ! -path /etc/hostname ! -path /etc/resolv.conf \
    -exec stat -c '%a %u:%g %N' {} + -type f -exec sha256sum {} + 2>>"${log}") && [ -n "${files}" ] || return 1
  printf '%s\n%s\n' "${config}" "${files}" | LC_ALL=C sort | sha256sum
}
running_ingress_ref() {
  local id
  id=$(web_project_ids -q ingress) && [ -n "${id}" ] || return 0
  docker inspect "${id}" 2>>"${log}" | python3 -c 'import json, sys; print(json.load(sys.stdin)[0]["Config"]["Image"])' 2>>"${log}" || true
}
# 떠 있는 ingress와 띄울 ingress의 내용이 같으면 떠 있는 것의 참조를 쓴다. 그러면 compose가 ingress를 다시 만들지 않는다(service 정의가
# 바뀌었으면 compose가 스스로 다시 만든다).
keep_same_ingress() {
  local running content
  running=$(running_ingress_ref)
  [ -n "${running}" ] && [ "${running}" != "${INGRESS_IMAGE}" ] || return 0
  content=$(image_content "${running}") || return 0
  if [ "${content}" = "$(image_content "${INGRESS_IMAGE}")" ]; then INGRESS_IMAGE=${running}; fi
}

# 옛 순서를 쓸 까닭. 없으면 끊지 않는 전환이다. 인자: 띄울 기록, 지금 기록. 판은 대상 자신에서 읽는다(container와 image 안 설정).
choose_web_order() {
  local reason='' health route=/etc/nginx/snippets/web-upstream.conf
  web_order=stop-first
  old_web_id=''
  read_web_containers || reason=containers-unknown
  read -r old_web_id old_web_name _ health old_web_address _ <<END
$(recorded_web "$2")
END
  web_ingress=$(web_project_ids -q ingress) || web_ingress=''
  if [ -n "${reason}" ]; then :
  elif [ -z "${old_web_id}" ]; then reason=no-recorded-web
  # 점검 mode에 들어가다 끊겨 flag와 도는 Web이 함께 남았다. 옛 순서의 start_record가 flag를 지운다.
  elif [ -e "${mode_dir}/maintenance" ]; then reason=maintenance
  elif [ "${health}" != healthy ]; then reason=current-not-healthy
  elif [ -z "${web_ingress}" ] || ! docker exec "${web_ingress}" cat "${route}" 2>>"${log}" | reads_web_route; then
    reason=ingress-without-route
  elif ! docker run --rm --network none --entrypoint cat "$(ref ingress "$(record_get "$1" ingress)")" "${route}" 2>>"${log}" \
    | reads_web_route; then
    reason=new-ingress-without-route
  elif [ "$(awk '/^MemAvailable:/ { kb = $2 } END { print kb + 0 }' /proc/meminfo)" -lt 524288 ]; then reason=low-memory
  else web_order=rolling; fi
  say "ROLLOUT order=${web_order} orderReason=${reason:-none}"
}

web_step() {
  local name=$1
  shift
  if "$@"; then
    say "ROLLOUT step=${name} ok"
  else
    say "ROLLOUT step=${name} failed"
    return 1
  fi
}
# 지금 Web이 쓰지 않는 주소로 새 Web을 옆에 띄운다. 지금 Web은 건드리지 않는다.
start_web_beside() {
  local address
  for address in ${web_addresses}; do [ "${address}" = "${old_web_address}" ] || break; done
  export WEB_TRANSIT_ADDRESS=${address}
  run_compose up -d --no-deps --no-recreate --scale web=2 --wait --wait-timeout 120 web || return 1
  read_web_containers || return 1
  read -r new_web_id new_web_name _ <<END
$(recorded_web "$1")
END
  [ -n "${new_web_id}" ] && [ "${new_web_id}" != "${old_web_id}" ]
}
# ingress container에서 새 Web으로 직접 본다. 둘째 인자 `legal-source`는 문서 출처 표지까지 본다(새 Web이 API에 닿는지 함께 드러난다).
direct_web_page() {
  local body
  body=$(docker exec "${web_ingress}" curl -s -f -m 10 -H "Host: ${host}" -H 'X-Forwarded-Proto: https' \
    "http://${new_web_name}:3000$1" 2>>"${log}") || return 1
  [ "${2:-}" = legal-source ] || return 0
  case "${body}" in *'data-dormduri-legal-source="published"'*) ;; *) return 1 ;; esac
}
direct_web_smoke() {
  local _
  for _ in 1 2 3 4 5; do
    if direct_web_page / && direct_web_page /privacy "${1:-}" && direct_web_page /terms "${1:-}"; then return 0; fi
    sleep 2
  done
  return 1
}
# 보낼 곳을 바꾼다. ingress를 다시 만들 때는 이름을 먼저 적어 새 ingress가 처음부터 그 이름으로 보낸다.
switch_web() {
  local before=${web_ingress}
  keep_same_ingress
  write_web_route "$1" || return 1
  run_compose up -d $(orphan_flag) --no-deps --wait --wait-timeout 60 ingress || return 1
  web_ingress=$(web_project_ids -q ingress) && [ -n "${web_ingress}" ] || return 1
  if [ "${web_ingress}" = "${before}" ]; then reload_ingress || return 1; fi
  confirm_web_route "$1"
}
switch_web_back() { use_web_record "$1" && switch_web "${old_web_name}" && smoke_serving; }
web_host_smoke() {
  smoke_serving || return 1
  [ "${1:-}" != legal-source ] || smoke_legal_source
}

# 인자: 띄울 기록, `legal-source` 또는 빈 값, 지금 기록. 0 성공, 1 옛 Web이 그대로 도는 실패, 2 옛 Web으로 돌아간 것을 확인하지 못한 실패.
roll_web() {
  if ! web_step pin-current pin_web "${old_web_name}"; then
    write_web_route web
    return 1
  fi
  # 앞 배포가 중간에 끊겨 남은 Web을 지운다(요청은 기록의 Web으로만 간다).
  remove_web_except "${old_web_id}" || return 1
  use_web_record "$1" || return 1
  if web_step start start_web_beside "$1" && web_step direct-smoke direct_web_smoke "$2"; then
    if web_step switch switch_web "${new_web_name}" && web_step host-smoke web_host_smoke "$2"; then return 0; fi
    web_step switch-back switch_web_back "$3" || return 2
  fi
  web_step remove-new remove_web_except "${old_web_id}" || true
  finish_web_route
  return 1
}
# 인자는 roll_web과 같다. 2는 옛 순서의 실패(옛 Web이 이미 없음)이기도 하다.
replace_web() {
  choose_web_order "$1" "$3"
  if [ "${web_order}" = rolling ]; then
    roll_web "$@"
    return
  fi
  start_record "$1" "$2" || return 2
}
# 기록을 새 Web으로 바꾼 뒤 부른다. 옛 Web이 받은 요청이 끝날 때까지 35초 기다리고 멈춘다(Web은 API 호출 하나를 8초 넘게 기다리지 않고,
# 종료 신호 뒤에도 조각의 유예 15초 동안 받은 요청을 끝낸다). 실패는 경고이고 다음 배포의 roll_web이 정리한다.
retire_old_web() {
  [ "${web_order}" = rolling ] || return 0
  sleep 35
  web_step retire-old remove_web_except "${new_web_id}" || return 0
  finish_web_route
}
# Web이 둘 떠 있지 않으면 파일만 지운다(reload 없음: 떠 있는 ingress는 읽어 둔 이름으로 계속 보낸다).
finish_web_route() {
  read_web_containers || return 0
  [ "$(printf '%s\n' "${web_list}" | awk '$3 == "running" { n++ } END { print n + 0 }')" = 2 ] || write_web_route web
}
