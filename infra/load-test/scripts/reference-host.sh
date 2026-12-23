#!/usr/bin/env bash
# 참조 host에서 root로 도는 명령 모음(infra/load-test/README.md '참조 host'). 부하 host의 prepare-reference.sh와
# preflight.mjs·samples.mjs가 SSH로 부른다. 운영 compose 조각과 덮어쓰기, 회차 secret은 prepare-reference.sh가 먼저 놓는다.
# 이 host에는 AWS 권한이 없다. 값은 출력하지 않는다.
set -euo pipefail

base=/opt/dormduri
root=$base/load-test
bundle=$root/bundle
inputs=$root/inputs
runtime_uid=10001
log=$root/host.log
export LC_ALL=C TZ=UTC

say() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() {
  say "FAILED step=$1" >&2
  exit 1
}
# 긴 출력은 host log에만 둔다. 실패하면 단계 이름만 나온다.
quiet() {
  local step=$1
  shift
  "$@" >>"$log" 2>&1 || fail "$step"
  say "ok $step"
}

production_files() {
  printf '%s\n' -f "$bundle/user-host.compose.yml" -f "$bundle/api.compose.yml" -f "$bundle/compose.images.yml"
}
compose() {
  local files
  mapfile -t files < <(production_files)
  docker compose -p dormduri-web --env-file "$root/compose.env" "${files[@]}" -f "$root/compose.load-test.yml" \
    --profile observability "$@"
}

setup() {
  install -d -m 0755 "$base" "$root" "$base/acme-webroot" "$base/mode"
  install -d -m 0700 "$base/secrets" "$base/secrets/api" "$base/secrets/api/releases" "$base/secrets/observability"
  : >>"$log"
  chmod 0600 "$log"
  export DEBIAN_FRONTEND=noninteractive
  quiet packages-index apt-get update
  quiet packages apt-get install -y --no-install-recommends docker.io docker-compose-v2 nftables python3
  # container를 띄우기 전에 바깥 연결을 막는다.
  quiet egress-rules nft -f "$root/reference-egress.nft"
  quiet docker systemctl enable --now docker
  if ! docker network inspect dormduri-api-transit >/dev/null 2>&1; then
    quiet api-transit docker network create --driver bridge --subnet 10.217.11.0/28 --ip-range 10.217.11.8/29 \
      --gateway 10.217.11.1 --label dormduri.user-host.network=api-transit dormduri-api-transit
  fi
  say "docker-engine $(docker version --format '{{.Server.Version}}')"
}

secrets() {
  local tool=$bundle/secret_bundle.py contract=$bundle/secret-mount.contract.json work
  local releases=$base/secrets/api/releases obs=$base/secrets/observability
  install -d -m 0700 -o "$runtime_uid" -g "$runtime_uid" "$releases"
  [ ! -e "$releases/load-test" ] || fail secrets-exist
  python3 -I "$tool" install "$contract" "$releases" load-test <"$inputs/runtime.json" 2>>"$log" || fail runtime-secret
  python3 -I "$tool" verify "$contract" "$releases/load-test" 2>>"$log" || fail runtime-secret

  # migrate one-off가 파일 단위로 읽는 셋
  install -d -m 0700 "$base/secrets/migrate"
  python3 -I "$tool" extract "$contract" MIGRATION_DATABASE_URL "$base/secrets/migrate/MIGRATION_DATABASE_URL" \
    <"$inputs/migration.json" 2>>"$log" || fail migration-secret
  for key in DATABASE_URL RETENTION_WORKER_DATABASE_URL; do
    install -m 0400 -o "$runtime_uid" -g "$runtime_uid" "$releases/load-test/$key" "$base/secrets/migrate/$key"
  done

  work=$(mktemp -d "$base/secrets/.obs.XXXXXX")
  python3 -I "$tool" observability "$contract" "$work" <"$inputs/observability.json" 2>>"$log" || fail observability-secret
  install -m 0400 -o 65534 -g 65534 "$releases/load-test/METRICS_BEARER_TOKEN" "$work/api-metrics-bearer-token"
  find "$work" -mindepth 1 -maxdepth 1 -type f -exec mv -t "$obs" {} +
  rmdir "$work"

  install -d -m 0500 -o "$runtime_uid" -g "$runtime_uid" "$base/secrets/api/ses-credentials"
  install -m 0400 -o "$runtime_uid" -g "$runtime_uid" "$inputs/ses-credentials.json" \
    "$base/secrets/api/ses-credentials/credentials.json"
  install -d -m 0755 "$root/secrets"
  install -d -m 0500 -o "$runtime_uid" -g "$runtime_uid" "$root/secrets/mail-sink"
  install -m 0400 -o "$runtime_uid" -g "$runtime_uid" -t "$root/secrets/mail-sink" "$inputs"/mail-sink/*

  # ingress(UID 101)만 읽는다.
  install -d -m 0500 -o 101 -g 101 "$base/tls"
  install -m 0400 -o 101 -g 101 -t "$base/tls" "$inputs/tls/fullchain.pem" "$inputs/tls/privkey.pem"
  say 'ok secrets'
}

observability_config() {
  local target=$base/observability/config/load-test container
  [ ! -e "$target" ] || return 0
  install -d -m 0755 "$target"
  container=$(docker create dormduri-load-test/observability-config:run /none) || fail observability-config
  docker cp "$container:/dormduri-observability/." "$target/" >>"$log" 2>&1 || fail observability-config
  docker rm "$container" >/dev/null
  chown -R 0:0 "$target"
  chmod -R u=rwX,go=rX "$target"
  # image 판 조각은 운영처럼 설정 image가 준 것을 쓴다.
  install -m 0644 "$target/compose.images.yml" "$bundle/compose.images.yml"
  say 'ok observability-config'
}

# migrate image 안 psql을 master로 돌린다. SQL은 표준 입력으로만 받는다.
master_psql() {
  docker run --rm -i --network dormduri-api-transit --user 0 --entrypoint sh \
    -v "$inputs/master-url:/run/master-url:ro" dormduri-load-test/api-migrate:run -c '
      . /app/infra/db/psql-tls.sh
      db_psql "$(cat /run/master-url)" -X -q -v ON_ERROR_STOP=1 -f -' >>"$log" 2>&1
}
bootstrap_roles() {
  docker run --rm --network dormduri-api-transit --user 0 --entrypoint sh \
    -v "$inputs/master-url:/run/master-url:ro" dormduri-load-test/api-migrate:run -c '
      BOOTSTRAP_DATABASE_URL=$(cat /run/master-url) exec sh /app/infra/db/bootstrap-roles.sh' >>"$log" 2>&1
}

database() {
  local step
  printf '%s\n' 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements;' 'CREATE EXTENSION IF NOT EXISTS pgaudit;' |
    master_psql || fail database-extensions
  bootstrap_roles || fail database-roles
  master_psql <"$inputs/passwords.sql" || fail database-passwords
  say 'ok database-roles'
  for step in migrate reference grant smoke outbox; do
    quiet "database-$step" compose --profile migrate run --rm --no-deps migrate "$step"
  done
  # 공개 법적 문서 화면과 가입 동의가 읽는 판. 운영은 백오피스 승인으로 들어가고 여기서는 seed를 쓴다.
  docker run --rm --network dormduri-api-transit --user 0 --entrypoint node -w /app \
    -v "$inputs/seed-url:/run/seed-url:ro" -v "$root/seed-legal.mjs:/app/seed-legal.mjs:ro" \
    dormduri-load-test/api:run /app/seed-legal.mjs >>"$log" 2>&1 || fail database-legal
  say 'ok database-legal'
  master_psql <"$inputs/sampler.sql" || fail database-sampler
  say 'ok database-sampler'
}

up() {
  observability_config
  secrets
  quiet mail-sink compose up -d --no-deps --wait --wait-timeout 60 mail-sink
  database
  quiet api compose up -d --no-deps --wait --wait-timeout 180 api
  quiet web compose up -d --wait --wait-timeout 120 web ingress
  quiet observability compose up -d --wait --wait-timeout 180
  # 띄운 뒤에는 넘겨받은 secret 원본이 필요 없다.
  find "$inputs" -type f -delete
  say 'ok up'
}

api_container() { compose ps -q api; }

# API를 다시 만들고 응답할 때까지 기다린다. 첫 인자는 libuv thread 수이고, 없으면 운영과 같은 원래 설정이다. API의 counter와
# 로그인 한도 저장소는 process memory라 0에서 다시 시작한다.
recreate_api() {
  local setting=$root/api-setting.yml
  if [ -n "${1:-}" ]; then
    printf 'services:\n  api:\n    environment:\n      UV_THREADPOOL_SIZE: "%s"\n' "$1" >"$setting"
    quiet api-setting compose -f "$setting" up -d --no-deps --force-recreate --wait --wait-timeout 150 api
  else
    quiet api-setting compose up -d --no-deps --force-recreate --wait --wait-timeout 150 api
  fi
}
restart_api() {
  quiet api-restart compose restart api
  quiet api-restart compose up -d --no-deps --no-recreate --wait --wait-timeout 150 api
}

case "${1:-}" in
  setup) setup ;;
  up) up ;;
  # 덮어쓰기를 뺀 운영 조각의 render. 실행 중 container의 한도와 env를 이것과 대조한다.
  production-config)
    mapfile -t files < <(production_files)
    docker compose -p dormduri-web --env-file "$root/compose.env" "${files[@]}" --profile observability config --format json
    ;;
  containers) docker inspect $(docker ps -q --filter label=com.docker.compose.project=dormduri-web) ;;
  images) docker image inspect dormduri-load-test/{web,ingress,api,api-migrate,observability-config}:run ;;
  counter) nft -j list counter inet dormduri_load_test container_rejected ;;
  authorized-keys) cat /home/ubuntu/.ssh/authorized_keys ;;
  # 메일 설정 확인 CLI. 고정 문구만 낸다.
  mail-config) compose run --rm --no-deps --entrypoint /app/entrypoint.sh api node /app/dist/ses-preflight-cli.js 2>>"$log" | sed -n '/^MAIL_CONFIG /p' ;;
  # API container에서 실제 SES에 연결해 본다. 규칙이 거절해야 한다.
  real-ses)
    docker exec "$(api_container)" node -e '
      const socket = require("node:net").connect(443, "email.ap-northeast-2.amazonaws.com");
      const done = (result) => { console.log(result); socket.destroy(); process.exit(0); };
      socket.setTimeout(5000, () => done("timeout"));
      socket.on("connect", () => done("connected"));
      socket.on("error", (error) => done(error.errors?.[0]?.code ?? error.code));'
    ;;
  recreate-api) recreate_api ;;
  recreate-api-threadpool-8) recreate_api 8 ;;
  restart-api) restart_api ;;
  # API와 같은 container에서 같은 설정으로 뜬 Node의 heap 한도(byte)
  heap-limit) docker exec "$(api_container)" node -p 'v8.getHeapStatistics().heap_size_limit' ;;
  # 5초마다 host·container·API 값을 한 묶음씩 낸다. 읽는 쪽(samples.mjs)이 끊으면 끝난다.
  sample)
    exec bash "$root/reference-sample.sh" "$base/secrets/api/releases/load-test/METRICS_BEARER_TOKEN"
    ;;
  *)
    echo 'usage: reference-host.sh setup|up|production-config|containers|images|counter|authorized-keys|mail-config|real-ses|recreate-api|recreate-api-threadpool-8|restart-api|heap-limit|sample' >&2
    exit 64
    ;;
esac
