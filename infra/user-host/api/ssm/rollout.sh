# API container를 바꾸는 함수(무중단 전환·옛 순서 고르기·끊긴 배포 정리). infra/user-host/scripts/ssm-document.mjs가 deploy-api.sh의
# `#__API_ROLLOUT__` 자리에 넣는다. 혼자 실행하지 않는다. 절차와 볼 값은 infra/release/runbooks/api-stage-deploy.md에 있다.
#
# 무중단 전환(order=rolling): 보낼 곳을 지금 API 이름으로 고정 → 새 API를 옆에 띄움 → ingress에서 새 API로 직접 확인 → 작업(sweep·
# dispatcher) 넘기기 → 보낼 곳을 새 이름으로 → host 안 smoke → 기록 갱신 → 35초 뒤 옛 API 정지·삭제. 실패하면 옛 API가 그대로 돈다.
# 옛 순서(order=stop-first): 보낼 곳을 기본값으로 돌린 것이 확인된 뒤 지금 API를 멈추고 새 API를 띄운다(rollout_record).
# 어느 container가 기록의 API인지는 그 container가 mount한 secret release로 가른다(배포마다 새 이름이다).

upstream_file=${base}/mode/api-upstream.conf
order=none
order_note=''
api_list=''
ingress=''
old_id=''
old_name=''
new_id=''
new_name=''

project_ids() {
  docker ps "$1" --no-trunc --filter "label=com.docker.compose.project=${project}" \
    --filter "label=com.docker.compose.service=$2" --filter label=com.docker.compose.oneoff=False 2>>"${log}"
}
# api_list의 줄: id 이름 상태 health secret-release 작업잠금표지 조각. compose run으로 뜬 one-off는 세지 않는다.
read_api_containers() {
  local ids
  api_list=''
  ids=$(project_ids -aq api) || return 1
  [ -n "${ids}" ] || return 0
  # shellcheck disable=SC2086
  api_list=$(docker inspect ${ids} 2>>"${log}" | python3 -c '
import json, sys
for item in json.load(sys.stdin):
    labels, state = item["Config"].get("Labels") or {}, item["State"]
    mounts = [m["Source"] for m in item["Mounts"] if m["Destination"] == "/run/secrets/dormduri-api"]
    files = [f for f in labels.get("com.docker.compose.project.config_files", "").split(",") if "/releases/api/" in f]
    print(item["Id"], item["Name"].lstrip("/"), state["Status"], (state.get("Health") or {}).get("Status", "none"),
          mounts[0].split("/")[-1] if mounts else "none", labels.get("dormduri.api.background-job-lock", "none"), files[0] if files else "none")
' 2>>"${log}")
}
# 기록(current)의 secret release를 mount하고 떠 있는 API의 줄.
recorded_api() {
  printf '%s\n' "${api_list}" | awk -v release="$(record_get "${api_state}/current" secretRelease || printf none)" \
    '$3 == "running" && $5 == release && !found { print; found = 1 }'
}
running_api_count() { printf '%s\n' "${api_list}" | awk '$3 == "running" { n++ } END { print n + 0 }'; }
remove_api() {
  docker stop "$1" >>"${log}" 2>&1 || true
  docker rm -f "$1" >>"${log}" 2>&1
}
remove_api_except() {
  local id rc=0
  read_api_containers || return 1
  for id in $(printf '%s\n' "${api_list}" | awk -v keep="$1" 'NF && $1 != keep { print $1 }'); do
    remove_api "${id}" || rc=1
  done
  return "${rc}"
}

# 떠 있는 ingress가 보낼 곳 파일을 읽는 판인지: 0 읽음, 1 읽지 않음(늘 api로 보냄), 2 알 수 없음.
ingress_reads_route() {
  local conf
  ingress=$(project_ids -q ingress) && [ -n "${ingress}" ] || return 2
  conf=$(docker exec "${ingress}" cat /etc/nginx/snippets/proxy-api.conf 2>>"${log}") && [ -n "${conf}" ] || return 2
  case "${conf}" in *api-upstream*.conf*) return 0 ;; *) return 1 ;; esac
}
write_route() {
  if [ "$1" = api ]; then
    rm -f "${upstream_file}"
    return
  fi
  printf 'set $api_name %s;\n' "$1" >"${base}/mode/.api-upstream.tmp" && chmod 0644 "${base}/mode/.api-upstream.tmp" \
    && mv -f "${base}/mode/.api-upstream.tmp" "${upstream_file}"
}
# 보낼 곳을 바꾸는 방법은 이 함수 하나다. 인자는 container 이름이나 기본값 api. 설정 검사와 reload 뒤 확인 listener가 그 이름을
# 답할 때만 성공이고, 실패하면 파일을 앞의 상태로 되돌려 둔다.
route_api() {
  local rc=0 before=api _
  ingress_reads_route || rc=$?
  if [ "${rc}" = 1 ]; then
    write_route api
    return
  fi
  [ "${rc}" = 0 ] || return 1
  if [ -f "${upstream_file}" ]; then before=$(sed -n 's/^set $api_name \(.*\);$/\1/p' "${upstream_file}"); fi
  if write_route "$1" && docker exec "${ingress}" nginx -t >>"${log}" 2>&1 \
    && docker exec "${ingress}" nginx -s reload >>"${log}" 2>&1; then
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      [ "$(docker exec "${ingress}" curl -s -m 1 http://127.0.0.1:8082/__ingress/api-upstream 2>>"${log}")" != "api-upstream=$1" ] \
        || return 0
      sleep 1
    done
  fi
  write_route "${before:-api}"
  return 1
}
# API가 둘 떠 있지 않으면 파일만 지운다(reload 없음: 떠 있는 ingress는 읽어 둔 이름으로 계속 보낸다). 배포가 끝날 때마다 지난다.
finish_route() {
  [ -e "${upstream_file}" ] || return 0
  read_api_containers || return 0
  [ "$(running_api_count)" = 2 ] || write_route api
}

# current·previous 기록과 떠 있는 API가 쓰는 조각, current와 그 직전 성공 secret release·떠 있는 API의 것만 남긴다(D-AB7, contract
# minimumRetainedReleases 2). 인자는 더 남길 release 디렉터리.
prune_api_files() {
  local current keep dir
  read_api_containers || return 0
  current=$(record_get "${api_state}/current" secretRelease) && [ -n "${current}" ] || return 0
  # shellcheck disable=SC2012
  keep=" ${current} $(ls -1t "${secret_releases}" | awk -v current="${current}" 'seen { print; exit } $0 == current { seen = 1 }') \
$(printf '%s\n' "${api_list}" | awk '$3 == "running" { printf "%s ", $5 }') "
  for dir in "${secret_releases}"/*; do
    [ -d "${dir}" ] || continue
    case "${keep}" in *" $(basename "${dir}") "*) ;; *) remove_secret_release "$(basename "${dir}")" ;; esac
  done
  keep=" ${1:-} $(dirname "$(record_get "${api_state}/current" fragment || true)") \
$(dirname "$(record_get "${api_state}/previous" fragment || true)") \
$(printf '%s\n' "${api_list}" | awk '$3 == "running" { sub(/\/[^\/]*$/, "", $7); printf "%s ", $7 }') "
  for dir in "${releases}/api"/*; do
    [ -d "${dir}" ] || continue
    case "${keep}" in *" ${dir} "*) ;; *) rm -rf "${dir}" ;; esac
  done
}

# 끊긴 배포가 남긴 것을 host 상태 기록에 맞춘다(migrate 전). 보낼 곳이 기록의 API로 확인된 뒤에만 다른 container를 지운다.
# 기록과 같은 API가 없으면 container를 그대로 두고 옛 순서로 간다.
settle_api() {
  local keep keep_name release
  read_api_containers || abort ingress-route
  read -r keep keep_name _ <<EOF
$(recorded_api)
EOF
  if [ -n "${keep}" ]; then
    if [ "$(printf '%s\n' "${api_list}" | grep -c .)" -gt 1 ]; then
      route_api "${keep_name}" || abort ingress-route
      if remove_api_except "${keep}"; then say "SETTLE kept=${keep_name}"; else say "SETTLE kept=${keep_name} warning=api-left"; fi
    fi
    release=$(record_get "${api_state}/current" secretRelease)
    [ ! -d "${secret_releases}/${release}" ] || activate_secret "${release}"
  fi
  prune_api_files "$1"
  finish_route
}

# 옛 순서를 쓸 까닭. 없으면 무중단 전환이다. 판은 대상 자신에서 읽는다(API는 image label, ingress는 container 안 설정).
choose_order() {
  local reason='' name health lock rc=0
  order=stop-first
  read_api_containers || reason=containers-unknown
  read -r old_id name _ health _ lock _ <<EOF
$(recorded_api)
EOF
  ingress_reads_route || rc=$?
  if [ -n "${reason}" ]; then :
  elif [ -z "${old_id}" ]; then reason=no-recorded-api
  elif [ "${health}" != healthy ]; then reason=current-not-healthy
  elif [ "${lock}" != 1 ]; then reason=current-without-job-lock
  elif ! docker image inspect "$(ref api "${api}")" 2>>"${log}" | grep '"dormduri.api.background-job-lock": "1"' >/dev/null; then
    reason=new-without-job-lock
  elif [ "${rc}" = 1 ]; then reason=ingress-without-route
  elif [ "$(awk '/^MemAvailable:/ { kb = $2 } END { print kb + 0 }' /proc/meminfo)" -lt 786432 ]; then reason=low-memory
  else order=rolling; fi
  order_note="order=${order} orderReason=${reason:-none}"
  old_name=${name}
  say "ROLLOUT ${order_note}"
}

rollout_step() {
  local name=$1
  shift
  if "$@"; then
    say "ROLLOUT step=${name} ok"
  else
    say "ROLLOUT step=${name} failed"
    return 1
  fi
}
# 새 container는 이번 secret release를 mount한 것이다. 없으면(멈춘 옛 container를 다시 띄움 등) 실패다.
start_beside() {
  run_compose up -d --no-deps --no-recreate --scale api=2 --wait --wait-timeout 180 api || return 1
  read_api_containers || return 1
  read -r new_id new_name <<EOF
$(printf '%s\n' "${api_list}" | awk -v release="$1" '$5 == release { print $1, $2 }')
EOF
  [ -n "${new_id}" ]
}
# host 안 smoke와 같은 응답을 ingress container에서 새 API로 직접 본다.
direct_smoke() {
  local _
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if docker exec "${ingress}" curl -s -m 5 -w '\n%{http_code}' "http://${new_name}:4000/api/legal/documents/active-bundle" \
      2>>"${log}" | python3 -c '
import json, sys
text, _, code = sys.stdin.read().rpartition("\n")
body = json.loads(text)
full = code == "200" and body.get("privacyPolicy") and body.get("termsOfService")
sys.exit(0 if full or (code == "500" and body.get("code") == "LEGAL_ACTIVE_DOCUMENT_BUNDLE_INCOMPLETE") else 1)
' 2>>"${log}"; then return 0; fi
    sleep 2
  done
  return 1
}
# 옛 API가 도는 작업을 끝내고 작업 잠금을 풀게 한 뒤(SIGUSR2, container 안에서 보낸다. docker kill로 보내면 재시작 정책이 풀린다)
# 새 API가 쥔 것을 그 API의 metric으로 본다. token은 container 안에서만 읽는다.
hand_over_jobs() {
  docker exec "${old_id}" node -e 'process.kill(1, "SIGUSR2")' >>"${log}" 2>&1 || return 1
  docker exec "${new_id}" node -e '
const headers = { authorization: "Bearer " + require("node:fs").readFileSync("/run/secrets/dormduri-api/METRICS_BEARER_TOKEN", "utf8").trim() };
const held = async () => {
  const response = await fetch("http://127.0.0.1:4000/internal/metrics", { headers, signal: AbortSignal.timeout(5000) });
  return response.status === 200 && /^api_background_job_lock_held(?:[{][^}]*[}])? 1$/m.test(await response.text());
};
(async () => {
  for (const end = Date.now() + 150000; Date.now() < end; ) {
    if (await held().catch(() => false)) process.exit(0);
    await new Promise((done) => setTimeout(done, 2000));
  }
  process.exit(1);
})();
' >>"${log}" 2>&1
}
# 0 성공, 1 옛 API로 요청이 가는 것이 확인된 실패, 2 아무것도 바꾸지 않은 실패, 3 보낼 곳을 확인하지 못해 둘 다 남긴 실패.
roll_api() {
  use_api_record "$1" || return 2
  rollout_step pin-current route_api "${old_name}" || return 2
  if rollout_step start start_beside "$(record_get "$1" secretRelease)" && rollout_step direct-smoke direct_smoke \
    && rollout_step hand-over hand_over_jobs; then
    if rollout_step switch route_api "${new_name}" && rollout_step host-smoke host_smoke; then return 0; fi
    rollout_step switch-back route_api "${old_name}" || return 3
  fi
  rollout_step remove-new remove_api_except "${old_id}" || true
  return 1
}
# 기록 하나의 API로 바꾼다. 위의 값에 더해 4는 옛 순서의 실패(옛 API가 이미 없음)다.
replace_api() {
  choose_order
  if [ "${order}" = rolling ]; then
    roll_api "$1"
    return
  fi
  rollout_step default-route route_api api || return 2
  rollout_record "$1" || return 4
}
# 기록을 새 API로 바꾼 뒤 부른다. private listener의 요청 상한 30초를 덮고 옛 API를 멈춘다. 실패는 결과 줄의 경고이고 다음 실행의
# settle_api가 정리한다.
retire_old_api() {
  [ "${order}" = rolling ] || return 0
  sleep 35
  rollout_step retire-old remove_api "${old_id}" || order_note="${order_note} warning=old-api-left"
  finish_route
}
