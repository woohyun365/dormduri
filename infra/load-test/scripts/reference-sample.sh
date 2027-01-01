#!/usr/bin/env bash
# 참조 host의 값을 5초마다 한 묶음씩 낸다(reference-host.sh sample). 해석은 부하 host의 samples.mjs가 한다. 묶음은 '@@sample <초>'로
# 시작하고 구역은 '@@<이름>' 줄로 나뉜다. metric은 이름을 고른 줄만 내고 label에 개인 값이 없다(API metric 계약). '# TYPE' 줄도
# 내서 아직 한 번도 세지 않은 metric과 API가 내지 않는 metric을 가른다. 시간 bucket은 인증과 법적 문서 route, 실시간 연결 재검증만 낸다.
# API가 둘이면 '@@api <container 번호>' 구역이 번호 차례로 둘이다. 작업을 넘긴 옛 API는 404로 답해 구역이 비어 있다.
set -uo pipefail
token_file=$1
interval=${2:-5}
export LC_ALL=C TZ=UTC

curl_config=$(mktemp)
trap 'rm -f "$curl_config"' EXIT
printf 'header = "Authorization: Bearer %s"\n' "$(cat "$token_file")" >"$curl_config"

while :; do
  printf '@@sample %s\n' "$(date +%s.%3N)"
  printf '@@cpu\n%s\n' "$(head -n 1 /proc/stat)"
  printf '@@memory\n%s\n' "$(grep -E '^(MemTotal|MemAvailable|SwapFree):' /proc/meminfo)"
  printf '@@load\n%s\n' "$(cat /proc/loadavg)"
  printf '@@containers\n'
  docker ps -a --no-trunc --filter label=com.docker.compose.project=dormduri-web \
    --filter label=com.docker.compose.oneoff=False --format '{{.Label "com.docker.compose.service"}} {{.ID}} {{.State}} {{.Label "com.docker.compose.container-number"}}' |
    while read -r service id state number; do
      group=/sys/fs/cgroup/system.slice/docker-$id.scope
      printf '%s %s %s %s %s %s\n' "$service" "$state" "$(cat "$group/memory.current" 2>/dev/null || echo -)" \
        "$(sed -n 's/^usage_usec //p' "$group/cpu.stat" 2>/dev/null || echo -)" \
        "$(sed -n 's/^oom_kill //p' "$group/memory.events" 2>/dev/null || echo -)" "${number:-1}"
    done
  # compose run으로 뜬 한 번짜리 container는 API가 아니다.
  docker ps --filter label=com.docker.compose.project=dormduri-web --filter label=com.docker.compose.service=api \
    --filter label=com.docker.compose.oneoff=False --format '{{.Label "com.docker.compose.container-number"}} {{.ID}}' |
    sort -n |
    while read -r number id; do
      printf '@@api %s\n' "$number"
      address=$(docker inspect -f '{{(index .NetworkSettings.Networks "dormduri-api-transit").IPAddress}}' "$id" 2>/dev/null)
      curl --silent --max-time 4 --config "$curl_config" "http://$address:4000/internal/metrics" |
        grep -E '^(# TYPE )?(api_(auth|entry|prisma|mail|http|realtime)_|api_background_job_lock_held|(api_)?nodejs_(eventloop_lag_p99|heap_size_used)|(api_)?process_(resident_memory|cpu_seconds_total))' |
        sed -E '/^api_http_request_duration_seconds_bucket[{].*route="\/(auth|api\/legal)\//b; /^api_realtime_connection_recheck_duration_seconds_bucket[{]/b; /_bucket[{]/d'
    done
  printf '@@end\n'
  sleep "$interval"
done
