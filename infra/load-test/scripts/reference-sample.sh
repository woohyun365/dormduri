#!/usr/bin/env bash
# 참조 host의 값을 5초마다 한 묶음씩 낸다(reference-host.sh sample). 해석은 부하 host의 samples.mjs가 한다. 묶음은 '@@sample <초>'로
# 시작하고 구역은 '@@<이름>' 줄로 나뉜다. metric은 이름을 고른 줄만 내고 label에 개인 값이 없다(API metric 계약). '# TYPE' 줄도
# 내서 아직 한 번도 세지 않은 metric과 API가 내지 않는 metric을 가른다. 시간 bucket은 인증과 법적 문서 route만 낸다.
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
    --format '{{.Label "com.docker.compose.service"}} {{.ID}} {{.State}}' |
    while read -r service id state; do
      group=/sys/fs/cgroup/system.slice/docker-$id.scope
      printf '%s %s %s %s %s\n' "$service" "$state" "$(cat "$group/memory.current" 2>/dev/null || echo -)" \
        "$(sed -n 's/^usage_usec //p' "$group/cpu.stat" 2>/dev/null || echo -)" \
        "$(sed -n 's/^oom_kill //p' "$group/memory.events" 2>/dev/null || echo -)"
    done
  printf '@@api\n'
  address=$(docker inspect -f '{{(index .NetworkSettings.Networks "dormduri-api-transit").IPAddress}}' \
    "$(docker ps -q --filter label=com.docker.compose.project=dormduri-web --filter label=com.docker.compose.service=api)" 2>/dev/null)
  curl --silent --max-time 4 --config "$curl_config" "http://$address:4000/internal/metrics" |
    grep -E '^(# TYPE )?(api_(auth|prisma|mail|http)_|(api_)?nodejs_(eventloop_lag_p99|heap_size_used)|(api_)?process_(resident_memory|cpu_seconds_total))' |
    sed -E '/^api_http_request_duration_seconds_bucket[{].*route="\/(auth|api\/legal)\//b; /_bucket[{]/d'
  printf '@@end\n'
  sleep "$interval"
done
