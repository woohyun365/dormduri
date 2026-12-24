#!/usr/bin/env bash
# dormduri-api-deploy 본문(API 묶음: api·migrate one-off·관측 다섯·수신 gateway). infra/user-host/scripts/ssm-document.mjs가 이 파일, web 묶음
# document와 같은 ../../ssm/lib.sh, ../compose.yml(API 묶음 조각)로 SSM Command document(dormduri-api-deploy.json)를 만든다.
# secret 설치 도구 둘(secret_bundle.py, secret-mount contract)은 document dormduri-api-host-tools가 host에 깔고 여기서는 sha256만
# 대조한다. 파라미터는 interpolationType ENV_VAR로 SSM_action·SSM_apiDigest·SSM_apiMigrateDigest·
# SSM_observabilityConfigDigest 환경 변수로만 받는다. 임의 명령을 받지 않는다.
# 표준 출력은 SSM 결과로 deploy role에 보이므로 RESULT·단계 줄과 digest만 쓴다. registry 주소·compose 출력은 root 전용
# host log(/opt/dormduri/state/deploy-api.log)에만 남긴다. secret 값은 어디에도 쓰지 않는다(Secrets Manager → pipe → 0400 파일).
# 순서(D-AB12): lock → 끊긴 배포 정리 → image 받기 → secret 꺼내기·설치 → 메일 설정 확인(새 API image one-off) → Auth 단계 판정 → migrate·reference data·grant·
# role smoke·auth mail outbox 확인(one-off) → API 바꾸기(rollout.sh: 새 API를 옆에 띄워 넘기는 무중단 전환, 조건이 안 되면 옛
# API를 먼저 멈추는 옛 순서) → current 갱신 → 옛 API 정지 → 관측(설정 펼침·관측 secret·판 조각으로 관측 container). rollout 전
# 실패면 rollout하지 않는다. 무중단 전환의 실패는 옛 API를 그대로 두고, 옛 순서의 실패는 직전 API 묶음을 다시 띄운다(migration은
# 되돌리지 않음). 직전이 없으면 API를 내린 채 둔다(private listener는 JSON 503). 관측 단계 실패는 API 결과를 바꾸지 않는다(fail-open, RESULT의 observability=failed).
# 종료 코드: 0 성공, 1 실패(rollout 없음·되돌림·API 내림), 2 입력·상태 거부, 75 다른 배포가 실행 중(host lock).
set -euo pipefail
umask 022
export HOME=/root
export AWS_SHARED_CREDENTIALS_FILE=/root/.aws/credentials
export AWS_REGION=ap-northeast-2
export AWS_DEFAULT_REGION=ap-northeast-2
export PATH=/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

base=/opt/dormduri
state=${base}/state
log=${state}/deploy-api.log
project=dormduri-web
document_name=dormduri-api-deploy
document_source=__DOCUMENT_SOURCE_SHA256__
digest_re='^sha256:[a-f0-9]{64}$'

action=${SSM_action:-}
api=${SSM_apiDigest:-}
api_migrate=${SSM_apiMigrateDigest:-}
obs=${SSM_observabilityConfigDigest:-}
case "${action}" in deploy | rollback | maintenance) ;; *)
  echo "RESULT=rejected reason=action"
  exit 2
  ;;
esac
if ! [[ ${api} =~ ${digest_re} && ${api_migrate} =~ ${digest_re} && ${obs} =~ ${digest_re} ]]; then
  echo "RESULT=rejected reason=digest"
  exit 2
fi

# host lock: web document와 같은 lock이라 두 묶음의 배포가 겹치지 않는다.
install -d -m 0700 "${state}"
exec 9>"${state}/lock"
if ! flock -n 9; then
  echo "RESULT=locked action=${action}"
  exit 75
fi

#__USER_HOST_LIB__

rotate_log
say "START action=${action} api=${api} apiMigrate=${api_migrate} observabilityConfig=${obs}"

secrets_root=${base}/secrets/api
secret_releases=${secrets_root}/releases
runtime_secret=/dormduri/production/api/runtime
migration_secret=/dormduri/production/api/migration
obs_secret=/dormduri/production/observability
runtime_uid=10001
tools=${api_state}/tools
obs_root=${base}/observability/config
obs_secrets=${base}/secrets/observability
obs_services='prometheus loki alloy alertmanager grafana obs-gateway'
install -d -m 0700 "${api_state}" "${tools}" "${base}/secrets" "${obs_secrets}"
install -d -m 0700 "${secrets_root}" "${secret_releases}"
install -d -m 0755 "${obs_root}" "${base}/mode"
# migrate·관측 임시 디렉터리는 단계가 지운다. 실행이 강제로 끊기면(SSM timeout의 kill 등) 남을 수 있으므로, host lock을 잡은
# 지금 남아 있는 것은 모두 지난 실행의 것이라 먼저 지운다.
rm -rf "${base}/secrets"/migrate.* "${base}/secrets"/.obs.* "${obs_root}"/.incoming.*

# web 묶음 `current`가 옛 형식(형식 표지 없음)이면 그 ingress는 private listener를 API로 보내지 않는다. deploy·rollback은
# secret을 꺼내기 전에 멈추고 maintenance만 받는다. 복구는 새 형식 web 재배포 뒤 다시 실행이다. web 묶음이 점검 mode면
# Web container가 내려가 있어 host 안 smoke가 늘 실패하므로(API만 쓸데없이 재시작된다) 같은 자리에서 멈춘다.
web_record=${web_state}/current
case "${action}" in
  deploy | rollback)
    record_is_current_format "${web_record}" || fail web-record-legacy 2
    [ ! -e "${base}/mode/maintenance" ] || fail web-maintenance 2
    # host에 깔린 secret 설치 도구가 이 document와 같은 판인지 본다. 다르면 secret을 꺼내기 전에 멈춘다.
    sha256sum --check --status 2>/dev/null <<SUMS || fail host-tools 2
__SECRET_BUNDLE_SHA256__  ${tools}/secret_bundle.py
__SECRET_CONTRACT_SHA256__  ${tools}/secret-mount.contract.json
SUMS
    ;;
esac

registry_init
ensure_api_transit
if record_is_current_format "${web_record}"; then
  use_web_record "${web_record}" || fail web-record 2
else
  # maintenance만 여기까지 온다. 옛 형식 web 기록의 조각은 넘기지 않고 API 조각만으로 api를 내린다.
  web_fragment=''
fi

# 이름에 PID를 붙여 같은 초에 같은 digest로 다시 실행해도 secret release 이름이 겹치지 않게 한다.
new_release=api-$(date -u +%Y%m%dT%H%M%SZ)-${api:7:12}-$$
new_dir=${releases}/api/${new_release}
install -d -m 0755 "${new_dir}"
cat >"${new_dir}/compose.yml.tmp" <<'COMPOSE'
#__COMPOSE_YML__
COMPOSE
mv "${new_dir}/compose.yml.tmp" "${new_dir}/compose.yml"

# Secrets Manager 값은 pipe로만 python3에 넘긴다. 조회 실패와 묶음 형식 실패를 구분하려고 조회 실패만 표시 파일을 둔다.
secret_json() {
  quiet_aws aws secretsmanager get-secret-value --secret-id "$1" --query SecretString --output text || {
    : >"${api_state}/.fetch-failed"
    return 1
  }
}
secret_py() { python3 -I "${tools}/secret_bundle.py" "$@" 2>>"${log}"; }

remove_secret_release() {
  if [ -n "$1" ]; then rm -rf "${secret_releases:?}/$1"; fi
}

# runtime 묶음을 release 디렉터리에 설치하고 이름·mode·크기·symlink·소유를 검사한다.
install_runtime_secret() {
  local release=$1 dir=${secret_releases}/$1
  rm -f "${api_state}/.fetch-failed"
  if ! secret_json "${runtime_secret}" | secret_py install "${tools}/secret-mount.contract.json" "${secret_releases}" "${release}"; then
    if [ -e "${api_state}/.fetch-failed" ]; then abort secret-fetch; fi
    abort secret-invalid
  fi
  if ! secret_py verify "${tools}/secret-mount.contract.json" "${dir}" \
    || [ "$(stat -c '%u:%g:%a' "${dir}")" != "${runtime_uid}:${runtime_uid}:500" ] \
    || find "${dir}" -mindepth 1 ! \( -type f -user "${runtime_uid}" -group "${runtime_uid}" -perm 0400 \) | grep -q .; then
    abort secret-invalid
  fi
}

# release 기록(새 조각 + 이번 secret release)을 쓴다.
write_api_record() {
  printf 'recordFormat=2\nrelease=%s\napi=%s\napi-migrate=%s\nobservability-config=%s\nfragment=%s\nsecretRelease=%s\ndocument=%s\ndocumentSource=%s\n' \
    "$2" "${api}" "${api_migrate}" "${obs}" "$3" "$4" "${document_name}" "${document_source}" >"$1"
}

# migrate one-off: migration 묶음과 이번 runtime 묶음의 DB URL 셋을 root 전용 임시 디렉터리에 0400·10001 소유로 쓰고, 단계가
# 끝나면 성공·실패와 관계없이 지운다. one-off에는 파일 단위로만 mount한다.
migrate_dir=''
cleanup_migrate() {
  if [ -n "${migrate_dir}" ]; then rm -rf "${migrate_dir}"; fi
  migrate_dir=''
}
finish_run() {
  cleanup_migrate
  finish_route
}
cleanup_hook=finish_run
# rollout 전 실패: 이번 secret release·migrate 임시 파일·release 디렉터리를 지우고 끝낸다(지금 API는 그대로 돈다).
abort() {
  cleanup_migrate
  remove_secret_release "${new_release}"
  rm -rf "${new_dir}"
  fail "$1"
}
run_migrate() {
  local step key rc
  migrate_dir=$(mktemp -d "${base}/secrets/migrate.XXXXXX")
  rm -f "${api_state}/.fetch-failed"
  secret_json "${migration_secret}" \
    | secret_py extract "${tools}/secret-mount.contract.json" MIGRATION_DATABASE_URL "${migrate_dir}/MIGRATION_DATABASE_URL" \
    || abort migration-secret
  for key in DATABASE_URL RETENTION_WORKER_DATABASE_URL; do
    install -m 0400 -o "${runtime_uid}" -g "${runtime_uid}" "${secret_releases}/${new_release}/${key}" "${migrate_dir}/${key}" \
      || abort migration-secret
  done
  export MIGRATE_SECRET_DIR=${migrate_dir}
  migrate_started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  say "MIGRATE started=${migrate_started}"
  for step in migrate reference grant smoke outbox; do
    # reference 단계 전 묶음의 migrate image에는 SQL과 entrypoint reference가 없다: exit 42면 건너뛴다(옛 묶음 deploy 호환).
    if [ "${step}" = reference ]; then
      rc=0
      run_compose --profile migrate run --rm --no-deps --entrypoint sh migrate -c \
        'test -f /app/reference-seed/reference-seed.sql || exit 42' || rc=$?
      if [ "${rc}" = 42 ]; then
        say "MIGRATE step=reference skipped image-without-reference-data"
        continue
      fi
      [ "${rc}" = 0 ] || abort reference
    fi
    run_compose --profile migrate run --rm --no-deps migrate "${step}" || abort "${step}"
    say "MIGRATE step=${step} ok"
  done
  cleanup_migrate
}

# 메일 설정 확인: 새 API image·이번 env·secret release·SES credential mount(compose의 api service 그대로)로 rollout 전에 SES를
# 읽기 전용으로 본다(apps/api/src/ses-preflight-cli.ts: credential·계정 발송·구성 세트·발신 domain, SES 호출마다 시간 상한). 확인
# 줄은 고정 값(오류 이름·HTTP 상태·hint)뿐이라 host log와 SSM 출력에 그대로 쓴다. 확인 CLI는 전체 60초 상한 안에서 끝난다(넘으면
# mail-config로 멈춘다). SES credential 디렉터리가 없으면(갱신 document를 아직 보내지 않음) mount가 실패해 멈추고, 확인
# CLI가 없는 옛 image도 멈춘다(옛 묶음은 rollback으로만 되돌리고 rollback은 이 확인을 돌지 않는다).
mail_preflight() {
  local rc=0 from line
  from=$(wc -l <"${log}")
  run_compose run --rm --no-deps --entrypoint /app/entrypoint.sh api node /app/dist/ses-preflight-cli.js || rc=$?
  tail -n +"$((from + 1))" "${log}" | sed -n '/^MAIL_CONFIG /p' >"${api_state}/.mail"
  while IFS= read -r line; do say "${line}"; done <"${api_state}/.mail"
  rm -f "${api_state}/.mail"
  return "${rc}"
}

# outbox 단계에 Auth 단계를 넘긴다(auth_stage_now). 응답이 없으면 멈춘다. 닫힌 시각은 web document가 적은 전환 시각이고, 기록이
# 없으면(그 기록을 쓰지 않던 web document로 닫은 뒤) Web 기록(current)이 마지막으로 바뀐 시각이다.
auth_stage() {
  export AUTH_MAIL_OUTBOX_STAGE AUTH_MAIL_OUTBOX_CLOSED_SINCE=''
  AUTH_MAIL_OUTBOX_STAGE=$(auth_stage_now)
  case "${AUTH_MAIL_OUTBOX_STAGE}" in
    open) ;;
    closed) AUTH_MAIL_OUTBOX_CLOSED_SINCE=$(auth_closed_time || utc_mtime "${web_record}") || return 1 ;;
    *) return 1 ;;
  esac
  say "AUTH_STAGE stage=${AUTH_MAIL_OUTBOX_STAGE} closedSince=${AUTH_MAIL_OUTBOX_CLOSED_SINCE:-none}"
}

# host 안 smoke: private listener를 거쳐 API의 공개 열람 응답이 오는지(문서 묶음 200, 또는 DB에 아직 활성 문서가 없을 때
# API가 query 뒤에 내는 500 `LEGAL_ACTIVE_DOCUMENT_BUNDLE_INCOMPLETE` envelope)와 metrics가 Web에 닫혀 있는지 본다.
# private listener는 Web container 주소만 받으므로 요청은 Web container 안의 node fetch로 보낸다. ingress resolver는 API 주소를
# 10초 cache하므로(새 container 직후 503일 수 있다) 2초 간격으로 30초까지 다시 본다.
host_smoke() {
  run_compose exec -T web node -e '
const get = async (path) => {
  const response = await fetch("http://ingress:8081" + path, { signal: AbortSignal.timeout(5000) });
  return { status: response.status, type: response.headers.get("content-type") || "", body: await response.text() };
};
const check = async () => {
  const legal = await get("/api/legal/documents/active-bundle");
  let body;
  try { body = JSON.parse(legal.body); } catch { return false; }
  const legalOk = legal.type.startsWith("application/json") && (
    (legal.status === 200 && Boolean(body.privacyPolicy) && Boolean(body.termsOfService)) ||
    (legal.status === 500 && body.code === "LEGAL_ACTIVE_DOCUMENT_BUNDLE_INCOMPLETE"));
  const metrics = await get("/internal/metrics");
  return legalOk && metrics.status === 404 && !metrics.body.includes("# HELP");
};
(async () => {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    if (await check().catch(() => false)) process.exit(0);
    await new Promise((done) => setTimeout(done, 2000));
  }
  process.exit(1);
})();
'
}

# 옛 순서로 기록 하나의 API를 띄운다: 옛 API container를 멈추고 지운 뒤 새 container를 시작한다. readiness는 healthcheck(`/health/ready`) 대기이고, 그 뒤 host 안 smoke를 본다.
rollout_record() {
  use_api_record "$1" || return 1
  run_compose stop api || true
  run_compose rm -f api || true
  run_compose up -d --no-deps --wait --wait-timeout 180 api || return 1
  host_smoke
}
stop_api() {
  run_compose stop api || true
  run_compose rm -f api || true
}

#__API_ROLLOUT__

# 관측(D-AB14, fail-open). 설정 image(FROM scratch, 설정 파일과 관측 image 판 조각)를 `docker create`·`docker cp`로 digest 경로에
# 펼치고(Owner 2026-11-11), 관측 secret을 그 파일을 읽는 container UID 소유 0400 파일로 쓰고(D-AB7: Slack webhook·Grafana 비밀번호는
# 관측 묶음, Prometheus scrape token은 이번 runtime release의 METRICS_BEARER_TOKEN), 판 조각을 API 조각 뒤에 넘겨(`--profile
# observability`) upstream 관측 image를 받은 뒤 관측 container를 다시 만든다. 판 조각이 없는 설정(판을 document가 담던 때의 설정
# image)으로 되돌리거나 다시 배포하면 관측 container는 지금 것 그대로 두고 관측 secret만 다시 쓴다(observability=kept, 저장소 구조
# 계획 Owner S5-Q8). 이미 펼친 digest 경로는 다시 쓰지 않는다. 실패하면 RESULT 줄의 observability=failed로만 남고 실패 단계는 host
# log에 쓴다.
# 관측 단계는 `current` 갱신 뒤 같은 SSM step(document timeoutSeconds 900) 안에서 돈다. step이 끊기면 RESULT 줄 없이 TimedOut이
# 되어 CD가 외부 smoke·단계 기록을 건너뛰므로, network를 쓰는 호출은 shell 시작부터 obs_deadline초 안에 끝나게 timeout으로 감싸고
# 남은 시간이 30초 미만이면 건너뛴다. 그 뒤 60초는 기록 정리와 RESULT 줄 몫이다.
obs_deadline=840
obs_note() { printf '%s observability %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"${log}"; }
obs_budget() {
  obs_left=$((obs_deadline - SECONDS))
  [ "${obs_left}" -ge 30 ] && return 0
  obs_note "$1 skipped: step time budget"
  return 1
}
obs_within() {
  obs_budget "$1" || return 1
  shift
  timeout -k 10 "${obs_left}" "$@"
}
obs_compose() {
  obs_budget "$1" || return 1
  shift
  compose_limit=${obs_left} run_compose "$@"
}
fill_obs_config() {
  local dir=${obs_root}/${1#sha256:} tmp cid status=0 file
  [ -d "${dir}" ] && return 0
  if ! obs_within config-pull docker pull -q "$(ref observability-config "$1")" >>"${log}" 2>&1; then
    obs_note "config pull failed"
    return 1
  fi
  tmp=$(mktemp -d "${obs_root}/.incoming.XXXXXX") || return 1
  cid=$(docker create "$(ref observability-config "$1")" /none 2>>"${log}") || status=1
  if [ "${status}" = 0 ]; then
    docker cp "${cid}:/dormduri-observability/." "${tmp}/" >>"${log}" 2>&1 || status=1
    docker rm -f "${cid}" >>"${log}" 2>&1 || true
  fi
  for file in alloy/config.alloy alloy/pipeline.alloy loki/loki.yml prometheus/prometheus.production.yml \
    alertmanager/alertmanager.production.yml grafana/provisioning/datasources/datasources.yml gateway/nginx.conf; do
    [ -f "${tmp}/${file}" ] || status=1
  done
  if [ "${status}" != 0 ] || find "${tmp}" ! -type f ! -type d | grep -q .; then
    obs_note "config refused: copy failed, a required file is missing or a non-regular file"
    rm -rf "${tmp}"
    return 1
  fi
  chown -R 0:0 "${tmp}" && chmod -R u=rwX,go=rX "${tmp}" && mv -T "${tmp}" "${dir}"
}
# 파일 다섯(관측 secret 넷과 수신 gateway 접근 include)을 하나씩 바꾼다. 중간에 실패하면 새 값과 옛 값이 섞일 수 있으나 container는
# 다시 만들지 않고, 다음 배포가 다섯을 다시 쓴다.
write_obs_secrets() {
  local tmp name status=0
  tmp=$(mktemp -d "${base}/secrets/.obs.XXXXXX") || return 1
  quiet_aws obs_within secret-fetch aws secretsmanager get-secret-value --secret-id "${obs_secret}" --query SecretString \
    --output text | secret_py observability "${tools}/secret-mount.contract.json" "${tmp}" \
    && install -m 0400 -o 65534 -g 65534 "${secret_releases}/$1/METRICS_BEARER_TOKEN" "${tmp}/api-metrics-bearer-token" \
    || status=1
  for name in slack-webhook-url slack-operations-webhook-url grafana-admin-password api-metrics-bearer-token gateway-access.conf; do
    [ "${status}" = 0 ] && mv -f "${tmp}/${name}" "${obs_secrets}/${name}" || status=1
  done
  rm -rf "${tmp}"
  [ "${status}" = 0 ] || obs_note "secret write failed"
  return "${status}"
}
# api state의 observability 파일은 관측 container가 쓰고 있을 수 있는 설정 digest를 줄마다 적고, 정리는 그 경로를 지우지 않는다.
# `up --force-recreate --wait`는 container를 먼저 다시 만든 뒤 healthy를 기다리므로, up 전에 지금 digest들과 새 digest를 함께 적고
# 성공했을 때만 새 digest 하나로 줄인다.
observability_up() {
  local digest before pins
  digest=$(record_get "${api_state}/current" observability-config)
  before=$(cat "${api_state}/observability" 2>/dev/null || true)
  obs_status=failed
  fill_obs_config "${digest}" || return 0
  write_obs_secrets "$1" || return 0
  pins=${obs_root}/${digest#sha256:}/compose.images.yml
  if [ ! -f "${pins}" ]; then
    obs_note "config has no image pin fragment: kept the running observability containers"
    obs_status=kept
    return 0
  fi
  # shellcheck disable=SC2086
  if ! obs_compose image-pull -f "${pins}" --profile observability pull -q --policy missing ${obs_services}; then
    obs_note "image pull failed"
    return 0
  fi
  if ! printf '%s\n%s\n' "${before}" "${digest}" | grep -v '^$' | sort -u >"${api_state}/observability" 2>>"${log}"; then
    obs_note "state write failed"
    return 0
  fi
  # shellcheck disable=SC2086
  if ! obs_compose up -f "${pins}" --profile observability up -d --no-deps --force-recreate --pull never --wait \
    --wait-timeout 120 ${obs_services}; then
    obs_note "up failed"
    return 0
  fi
  printf '%s\n' "${digest}" >"${api_state}/observability" 2>>"${log}" || obs_note "state write failed"
  obs_status=ok
}

activate_secret() {
  ln -sfn "releases/$1" "${secrets_root}/.current.tmp"
  mv -T "${secrets_root}/.current.tmp" "${secrets_root}/current"
}

# 남길 secret release와 조각은 prune_api_files가 정한다. rollback은 남은 secret release를 쓰지 않고 지금 값을 다시 꺼낸다. image는
# current·previous가 가리키는 것만 둔다.
finish_records() {
  local keep=' ' record digest name dir
  prune_api_files
  for record in "${api_state}/current" "${api_state}/previous"; do
    for name in api api-migrate observability-config; do
      digest=$(record_get "${record}" "${name}" || true)
      [ -n "${digest}" ] && keep="${keep} $(ref "${name}" "${digest}")"
    done
  done
  if [ -f "${api_state}/observability" ]; then
    while IFS= read -r digest; do
      [ -n "${digest}" ] && keep="${keep} $(ref observability-config "${digest}")"
    done <"${api_state}/observability"
  fi
  prune_repository_images 'api api-migrate observability-config' "${keep}"
  # 관측 설정 경로도 current·previous 기록과 관측 container가 쓰고 있을 수 있는 digest만 남긴다.
  for dir in "${obs_root}"/*; do
    [ -d "${dir}" ] || continue
    case "${keep}" in *"/observability-config@sha256:$(basename "${dir}")"*) ;; *) rm -rf "${dir}" ;; esac
  done
}

# 옛 API가 그대로 도는 실패(replace_api 1~3)를 끝낸다. 3은 다음 실행의 settle_api가 이어받게 둘 다 남긴다.
rolling_failed() {
  case "${rolled}" in
    1)
      prune_api_files
      fail "$1 ${order_note}"
      ;;
    2) abort "ingress-route ${order_note}" ;;
    *) fail "ingress-route ${order_note}" ;;
  esac
}

pull_bundle() {
  registry_login || return 1
  docker pull -q "$(ref api "${api}")" >>"${log}" 2>&1 || return 1
  docker pull -q "$(ref api-migrate "${api_migrate}")" >>"${log}" 2>&1
}

case "${action}" in
  deploy)
    settle_api "${new_dir}"
    pull_bundle || abort pull
    install_runtime_secret "${new_release}"
    write_api_record "${new_dir}/record" "${new_release}" "${new_dir}/compose.yml" "${new_release}"
    use_api_record "${new_dir}/record" || abort api-record
    mail_preflight || abort mail-config
    auth_stage || abort auth-stage
    run_migrate
    had_current=0
    if [ -f "${api_state}/current" ]; then
      had_current=1
      cp "${api_state}/current" "${api_state}/.current-before"
    fi
    rolled=0
    replace_api "${new_dir}/record" || rolled=$?
    if [ "${rolled}" = 0 ]; then
      # 세 digest 가운데 하나라도 다르면 다른 묶음이다(관측 설정만 바뀐 배포 포함, 단계 기록의 직전 묶음 계산과 같다).
      if [ "${had_current}" = 1 ] && { [ "$(record_get "${api_state}/.current-before" api)" != "${api}" ] \
        || [ "$(record_get "${api_state}/.current-before" api-migrate)" != "${api_migrate}" ] \
        || [ "$(record_get "${api_state}/.current-before" observability-config)" != "${obs}" ]; }; then
        record_put "${api_state}/previous" "${api_state}/.current-before"
      fi
      record_put "${api_state}/current" "${new_dir}/record"
      rm -f "${api_state}/.current-before"
      activate_secret "${new_release}"
      retire_old_api
      observability_up "${new_release}"
      finish_records
      say "RESULT=succeeded action=deploy api=${api} apiMigrate=${api_migrate} observabilityConfig=${obs} observability=${obs_status} migrateStarted=${migrate_started} ${order_note}"
      exit 0
    fi
    if [ "${rolled}" != 4 ]; then
      rm -f "${api_state}/.current-before"
      rolling_failed rolled-back-to-current
    fi
    # 옛 순서에서 새 API가 readiness·host 안 smoke를 통과하지 못했다. migration은 되돌리지 않는다. 새 container를 멈춘 뒤에만 그
    # release의 secret·조각을 지운다(조각이 없으면 compose가 멈추지 못한다).
    if [ "${had_current}" = 1 ] && rollout_record "${api_state}/.current-before"; then
      remove_secret_release "${new_release}"
      rm -f "${api_state}/.current-before"
      rm -rf "${new_dir}"
      fail "rolled-back-to-current ${order_note}"
    fi
    stop_api
    remove_secret_release "${new_release}"
    rm -f "${api_state}/.current-before"
    rm -rf "${new_dir}"
    fail "entered-maintenance ${order_note}"
    ;;
  rollback)
    # 입력 묶음이 host의 previous와 같을 때만 되돌린다. migrate 단계는 다시 돌지 않는다. secret은 지금 값을 다시 꺼내 새
    # release로 설치한다(DB 비밀번호 교체 뒤에도 지금 credential로 뜬다). 조각은 previous 기록의 것을 쓴다.
    rm -rf "${new_dir}"
    [ -f "${api_state}/previous" ] || fail no-previous 2
    [ "$(record_get "${api_state}/previous" api)" = "${api}" ] \
      && [ "$(record_get "${api_state}/previous" api-migrate)" = "${api_migrate}" ] \
      && [ "$(record_get "${api_state}/previous" observability-config)" = "${obs}" ] || fail previous-mismatch 2
    [ -f "${api_state}/current" ] || fail no-current 2
    # 가입 허용 목록 판정(API compose의 AUTH_SIGNUP_MODE)이 있는 묶음에서 그 key가 없는 묶음으로는 되돌리지 않는다. 판정 없는
    # API가 Auth를 연 ingress 뒤에서 돌면 허용 목록 밖 학교 주소도 가입하므로, 아무것도 바꾸지 않고 멈춘다(CD의 외부 smoke 실패
    # 되돌림은 이 거부에서 API를 내린다).
    if grep -qs 'AUTH_SIGNUP_MODE:' "$(record_get "${api_state}/current" fragment)" \
      && ! grep -qs 'AUTH_SIGNUP_MODE:' "$(record_get "${api_state}/previous" fragment)"; then
      fail signup-gate-missing 2
    fi
    settle_api ''
    pull_bundle || abort pull
    install_runtime_secret "${new_release}"
    rollback_record=${api_state}/.rollback-record
    write_api_record "${rollback_record}" "$(record_get "${api_state}/previous" release)" \
      "$(record_get "${api_state}/previous" fragment)" "${new_release}"
    rolled=0
    replace_api "${rollback_record}" || rolled=$?
    if [ "${rolled}" = 0 ]; then
      record_put "${api_state}/current" "${rollback_record}"
      rm -f "${rollback_record}" "${api_state}/previous"
      activate_secret "${new_release}"
      retire_old_api
      observability_up "${new_release}"
      finish_records
      say "RESULT=succeeded action=rollback api=${api} apiMigrate=${api_migrate} observabilityConfig=${obs} observability=${obs_status} ${order_note}"
      exit 0
    fi
    rm -f "${rollback_record}"
    [ "${rolled}" = 4 ] || rolling_failed rollback-failed-kept-current
    if rollout_record "${api_state}/current"; then
      remove_secret_release "${new_release}"
      fail "rollback-failed-kept-current ${order_note}"
    fi
    stop_api
    remove_secret_release "${new_release}"
    fail "entered-maintenance ${order_note}"
    ;;
  maintenance)
    # API를 내린다. private listener는 JSON 503을 내고 web 묶음과 관측은 건드리지 않는다.
    if [ -f "${api_state}/current" ]; then
      use_api_record "${api_state}/current" || fail api-record 2
    else
      write_api_record "${new_dir}/record" "${new_release}" "${new_dir}/compose.yml" none
      use_api_record "${new_dir}/record" || fail api-record 2
    fi
    route_api api || say "WARN ingress-route"
    stop_api
    rm -rf "${new_dir}"
    say "RESULT=succeeded action=maintenance api=${api}"
    exit 0
    ;;
esac
